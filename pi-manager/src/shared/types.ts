// What passes between the main process and the window.

export const ROLES = ['server', 'standby', 'timer', 'kiosk', 'video'] as const;

export interface Unit { role: string; unit: string; state: string; restarts: number }

/** One reading of a Pi. */
export interface Snapshot {
  at: number;                 // this laptop's clock, ms
  hostname: string;
  model: string;
  serial: string;
  os: string;
  uptimeSec: number;
  tempC: number | null;
  throttled: number | null;   // vcgencmd get_throttled's bits
  cpuTotal: number; cpuIdle: number;   // running totals since it started
  load1: number;
  cores: number;
  memTotalKb: number;
  memAvailableKb: number;
  diskUsedPct: number | null;
  diskUsedKb: number; diskFreeKb: number;
  lan: string[];
  wifi: string[];
  wifiSsid: string;
  wifiDbm: number | null;
  installed: boolean;         // DerbyNet has been set up on this Pi
  version: string;            // its commit, or ''
  revision: string;
  roles: string[];
  units: Unit[];
  /** From "derbynet-pi status --json"; null from a Pi whose DerbyNet is too old for it. */
  derbynet: null | {
    now: number;
    unknownRoles: string;
    conflict: string;
    appliedRoles: string;
    pinnedServer: string;
    syncPasswordSet: boolean;
    desktop: boolean;
    kioskRunning: boolean;
    usingServers: string | null;   // URLs its kiosk and timer use now; null if it can't say
    dataAsOf: number | null;
    syncedFrom: string;
    syncFailed: boolean;
    videoError: string;
    defaultPasswords: string | null;   // a server's roles that still have their published passwords
    serialPorts: string;
  };
}

export type Link = 'connecting' | 'online' | 'offline' | 'login-failed' | 'identity-changed';

export type Severity = 'warning' | 'critical';

export interface Problem {
  key: string;                // stays the same for as long as the problem lasts
  piId: string | null;        // null: about the Pis as a group
  severity: Severity;
  title: string;
  detail: string;
}

export interface Alarm extends Problem {
  since: number;
  cleared: number | null;
  /** When it was last notified about: once per issue, however often it comes and goes. */
  announced: number;
  acknowledged: boolean;
}

export interface PiView {
  id: string;
  name: string;
  /** Given a name here, rather than going by its host name */
  renamed: boolean;
  host: string;
  ownLogin: boolean;
  username: string;
  link: Link;
  linkDetail: string;
  /** It was restarted, shut down or sent to another Wi-Fi network from here, so being offline is expected. */
  planned: 'restart' | 'shutdown' | 'wifi' | null;
  lastSeen: number | null;
  maxTempC: number | null;    // highest since the app started
  cpuPct: number | null;
  snapshot: Snapshot | null;
  problems: Problem[];
}

export interface Limits {
  tempWarn: number; tempCrit: number;
  offlineSec: number;
  syncWarnSec: number; syncCritSec: number;
  diskWarn: number; diskCrit: number;
  memWarn: number; memCrit: number;
  wifiWarnDbm: number;
}

export interface Settings { limits: Limits; sound: boolean; notifications: boolean; screens: boolean }

export interface AppState {
  pis: PiView[];
  alarms: Alarm[];            // active ones first, then recent history
  settings: Settings;
  defaults: { username: string; hasPassword: boolean };
}

export interface Login { username: string; password: string }

/** login: undefined to use the default. A blank password keeps the saved one. */
export interface PiForm { host: string; label: string; login?: Login }

export interface TestResult {
  ok: boolean;
  error: string;
  sudoOk: boolean;
  hostname: string; model: string; serial: string; roles: string[];
  hostKey: string;
}

export interface Found { host: string; name: string; source: 'announced' | 'ssh'; roles: string; known: boolean }

export type Result = { ok: true } | { ok: false; error: string };

/** quiet: shown by the Pi's own status, not as a tab. */
export type Started = { ok: true; id: string; quiet?: boolean } | { ok: false; error: string };

export type Action =
  | { kind: 'doctor' | 'restart-browser' | 'apply' | 'reboot' | 'shutdown' }
  | { kind: 'logs' | 'restart-unit'; unit: string }
  | { kind: 'roles'; roles: string[]; syncPassword: string; reboot: boolean }       // '' keeps the password
  | { kind: 'promote'; shutDown: string | null; takeTimer: boolean; force: boolean };  // shutDown: the old server's id

/** password: '' for a network without one. country: for a Pi that has none set, whose Wi-Fi stays off until it does. */
export interface Wifi { ssid: string; password: string; hidden: boolean; country: string }

export interface JobView {
  id: string;
  title: string;
  status: 'running' | 'done' | 'failed';
  output: string;
  startedAt: number;
  canStop: boolean;
  quiet: boolean;
}

/** A picture of a Pi's screen, as a data: URL. */
export interface Shot { image: string; at: number }
export type Still = { ok: true; image: string } | { ok: false; error: string };

/** What an update would bring a Pi. */
export interface UpdateCheck {
  piId: string;
  error: string;
  branch: string;
  behind: number;             // commits to come
  matters: boolean;           // whether any of them change what's installed on a Pi
  installed: boolean;         // whether what's running is what's been downloaded
}

export interface Api {
  start(piId: string, action: Action): Promise<Started>;
  startUpdate(piIds: string[], branch: string, reboot: boolean): Promise<Started>;
  /** On every Pi that's online. restart: the server's services, for it to take effect there. */
  setSyncPassword(password: string, restart: boolean): Promise<Started>;
  checkUpdates(piIds: string[], branch: string): Promise<UpdateCheck[]>;
  joinWifi(piIds: string[], wifi: Wifi): Promise<Started>;
  shutDownAll(): Promise<Started>;
  stopJob(id: string): Promise<void>;
  dismissJob(id: string): Promise<void>;
  onJobs(cb: (jobs: JobView[]) => void): void;
  /** editConfig: opens derbynet.conf in an editor, rather than a shell. */
  openTerminal(piId: string, cols: number, rows: number, editConfig: boolean): Promise<Started>;
  terminalInput(id: string, data: string): void;
  terminalResize(id: string, cols: number, rows: number): void;
  closeTerminal(id: string): void;
  /** data: null when it has closed. Returns a function to stop listening. */
  onTerminal(cb: (id: string, data: string | null) => void): () => void;
  getScreens(): Promise<Record<string, Shot>>;
  onScreens(cb: (shots: Record<string, Shot>) => void): void;
  /** One larger picture, now. */
  still(piId: string): Promise<Still>;
  /** A live VNC session. */
  openScreen(piId: string): Promise<Started>;
  screenInput(id: string, data: Uint8Array): void;
  closeScreen(id: string): void;
  /** data: null when it has closed. Returns a function to stop listening. */
  onScreenData(cb: (id: string, data: Uint8Array | null) => void): () => void;
  getState(): Promise<AppState>;
  onState(cb: (s: AppState) => void): void;
  test(form: PiForm, piId?: string): Promise<TestResult>;
  addPi(form: PiForm, test: TestResult): Promise<Result>;
  editPi(id: string, form: PiForm): Promise<Result>;
  /** '' goes back to its host name */
  renamePi(id: string, label: string): Promise<Result>;
  removePi(id: string): Promise<Result>;
  trustIdentity(id: string): Promise<Result>;
  setDefaults(login: Login): Promise<Result>;
  setSettings(s: Settings): Promise<Result>;
  discover(): Promise<Found[]>;
  acknowledge(key: string | null): Promise<Result>;   // null: all of them
}

export const DEFAULT_SETTINGS: Settings = {
  limits: {
    tempWarn: 70, tempCrit: 80, offlineSec: 30, syncWarnSec: 60, syncCritSec: 180,
    diskWarn: 80, diskCrit: 95, memWarn: 85, memCrit: 95, wifiWarnDbm: -75,
  },
  sound: true,
  screens: true,
  notifications: true,
};
