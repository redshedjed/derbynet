import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Alarm, Api, AppState, Result, Settings } from '../shared/types.ts';
import { discover } from './discovery.ts';
import { Jobs } from './jobs.ts';
import { Monitor } from './monitor.ts';
import { Screens } from './screens.ts';
import { Store } from './store.ts';
import { Terminals } from './terminals.ts';

// For tests: a separate place for settings, no window on the screen, and no sound
const testDir = process.env.PI_MANAGER_DATA;
if (testDir) {
  mkdirSync(testDir, { recursive: true });
  app.setPath('userData', testDir);
}

let window: BrowserWindow | null = null;
let monitor: Monitor;

function notify(fresh: Alarm[], settings: Settings): void {
  const critical = fresh.filter(a => a.severity === 'critical');
  if (!settings.notifications || critical.length === 0 || testDir || !Notification.isSupported()) return;
  const name = (a: Alarm) => monitor.state().pis.find(p => p.id === a.piId)?.name ?? 'Pis';
  const n = new Notification({
    title: critical.length === 1 ? name(critical[0]!) + ': ' + critical[0]!.title : critical.length + ' new problems',
    body: critical.length === 1 ? critical[0]!.detail : critical.map(a => name(a) + ': ' + a.title).join('\n'),
    silent: true,              // the window makes the sound
  });
  n.on('click', () => { window?.show(); window?.focus(); });
  n.show();
}

function validSettings(s: Settings): Result {
  const l = s.limits;
  if (Object.values(l).some(v => typeof v !== 'number' || !Number.isFinite(v))) return { ok: false, error: 'Every limit needs a number.' };
  if (l.tempWarn >= l.tempCrit || l.diskWarn >= l.diskCrit || l.memWarn >= l.memCrit || l.syncWarnSec >= l.syncCritSec) {
    return { ok: false, error: 'Each warning limit must be below its critical limit.' };
  }
  if (l.offlineSec < 10) return { ok: false, error: 'Allow at least 10 seconds before a Pi counts as offline.' };
  return { ok: true };
}

function start(): void {
  if (!safeStorage.isEncryptionAvailable()) {
    dialog.showErrorBox('DerbyNet Pi Manager', 'Windows can\'t encrypt passwords for this login, so they can\'t be saved safely.');
    app.quit();
    return;
  }
  const store = new Store(path.join(app.getPath('userData'), 'pi-manager.json'), {
    encrypt: s => safeStorage.encryptString(s).toString('base64'),
    decrypt: s => safeStorage.decryptString(Buffer.from(s, 'base64')),
  });

  Menu.setApplicationMenu(null);
  window = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600,
    show: !testDir, backgroundColor: '#0e1218', title: 'DerbyNet Pi Manager',
    icon: path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false,   // alarms must sound when it's minimized
      offscreen: testDir !== undefined,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  if (testDir) window.webContents.setAudioMuted(true);
  // It needs none of what web pages can ask for: camera, location...
  window.webContents.session.setPermissionRequestHandler((_w, _p, answer) => answer(false));
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', e => e.preventDefault());
  window.on('closed', () => { window = null; });
  if (process.platform === 'win32') {
    // The portable .exe runs from a copy in a temporary folder that's deleted
    // when it closes.  Point the taskbar (and a taskbar pin) at the .exe
    // itself, or its icon goes blank.  The icon comes from a copy of icon.ico
    // kept with the settings: Windows can't read one inside the app's archive,
    // and gives the portable .exe's own icon a generic look.
    const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
    let iconPath = exe;
    try {
      const ico = path.join(app.getPath('userData'), 'icon.ico');
      const bytes = readFileSync(path.join(__dirname, 'icon.ico'));
      if (!existsSync(ico) || !readFileSync(ico).equals(bytes)) writeFileSync(ico, bytes);
      iconPath = ico;
    } catch { /* keep the .exe's */ }
    window.setAppDetails({
      appId: 'org.derbynet.pi-manager', appIconPath: iconPath, appIconIndex: 0,
      relaunchCommand: '"' + exe + '"', relaunchDisplayName: 'DerbyNet Pi Manager',
    });
  }

  const send = (state: AppState) => {
    if (window && !window.isDestroyed()) window.webContents.send('state', state);
  };
  monitor = new Monitor(store, (state, fresh) => {
    send(state);
    notify(fresh, state.settings);
  });

  const toWindow = (channel: string, ...args: unknown[]) => {
    if (window && !window.isDestroyed()) window.webContents.send(channel, ...args);
  };
  const jobs = new Jobs(monitor, list => toWindow('jobs', list));
  const terminals = new Terminals(monitor, (id, data) => toWindow('terminal', id, data));
  const screens = new Screens(monitor,
    () => store.data.settings.screens && window !== null && !window.isDestroyed() && (testDir !== undefined || (window.isVisible() && !window.isMinimized())),
    shots => toWindow('screens', shots), (id, data) => toWindow('screenData', id, data));
  window.on('close', e => {
    if (jobs.running() && !testDir && dialog.showMessageBoxSync(window!, {
      type: 'warning', message: 'Something is still being done to a Pi.',
      detail: 'Closing now could leave it half-finished.', buttons: ['Keep open', 'Close anyway'], defaultId: 0, cancelId: 0,
    }) === 0) e.preventDefault();
  });
  ipcMain.on('terminalInput', (_e, id: string, data: string) => terminals.input(id, data));
  ipcMain.on('terminalResize', (_e, id: string, cols: number, rows: number) => terminals.resize(id, cols, rows));
  ipcMain.on('closeTerminal', (_e, id: string) => terminals.close(id));
  ipcMain.on('screenInput', (_e, id: string, data: Uint8Array) => screens.input(id, data));
  ipcMain.on('closeScreen', (_e, id: string) => screens.close(id));
  app.on('before-quit', () => { terminals.closeAll(); screens.closeAll(); });

  const handlers: Omit<Api, 'onState' | 'onJobs' | 'onTerminal' | 'terminalInput' | 'terminalResize' | 'closeTerminal'
      | 'onScreens' | 'onScreenData' | 'screenInput' | 'closeScreen'> = {
    start: async (id, action) => jobs.start(id, action),
    startUpdate: async (ids, branch, reboot) => jobs.startUpdate(ids, branch, reboot),
    setSyncPassword: async (password, restart) => jobs.setSyncPassword(password, restart),
    checkUpdates: (ids, branch) => jobs.checkUpdates(ids, branch),
    joinWifi: async (ids, wifi) => jobs.joinWifi(ids, wifi),
    shutDownAll: async () => jobs.shutDownAll(),
    getScreens: async () => screens.all(),
    still: id => screens.still(id),
    openScreen: id => screens.open(id),
    stopJob: async id => jobs.stop(id),
    dismissJob: async id => jobs.dismiss(id),
    openTerminal: (id, cols, rows, editConfig) => terminals.start(id, cols, rows, editConfig),
    getState: async () => monitor.state(),
    test: (form, id) => monitor.test(form, id),
    addPi: async (form, test) => monitor.addPi(form, test),
    editPi: async (id, form) => monitor.editPi(id, form),
    removePi: async id => monitor.removePi(id),
    trustIdentity: id => monitor.trustIdentity(id),
    setDefaults: async login => monitor.setDefaults(login),
    setSettings: async s => {
      const result = validSettings(s);
      if (result.ok) {
        store.data.settings = s;
        store.save();
        monitor.publish();
      }
      return result;
    },
    discover: () => discover(monitor.knownAddresses()),
    acknowledge: async key => monitor.acknowledge(key),
  };
  for (const [name, fn] of Object.entries(handlers)) {
    ipcMain.handle(name, (_e, ...args) => (fn as (...a: unknown[]) => unknown)(...args));
  }
  void window.loadFile(path.join(__dirname, 'index.html'));
}

// One copy at a time: two would each hold connections and sound alarms
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.setAppUserModelId('org.derbynet.pi-manager');
  void app.whenReady().then(start);
  app.on('window-all-closed', () => { monitor?.stop(); app.quit(); });
}
