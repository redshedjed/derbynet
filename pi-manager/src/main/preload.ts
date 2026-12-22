// The only things the window can ask of the main process.
import { contextBridge, ipcRenderer } from 'electron';
import type { Api } from '../shared/types.ts';

const ask = (name: string) => (...args: unknown[]) => ipcRenderer.invoke(name, ...args);

const api = {
  ...Object.fromEntries(['getState', 'test', 'addPi', 'editPi', 'renamePi', 'removePi', 'trustIdentity',
    'setDefaults', 'setSettings', 'discover', 'acknowledge',
    'start', 'startUpdate', 'setSyncPassword', 'joinWifi', 'stopJob', 'dismissJob', 'openTerminal',
    'checkUpdates', 'shutDownAll', 'getScreens', 'still', 'openScreen'].map(n => [n, ask(n)])),
  ...Object.fromEntries(['terminalInput', 'terminalResize', 'closeTerminal', 'screenInput', 'closeScreen'].map(n =>
    [n, (...args: unknown[]) => ipcRenderer.send(n, ...args)])),
  onJobs(cb: (j: unknown) => void) { ipcRenderer.on('jobs', (_e, j) => cb(j)); },
  onTerminal(cb: (id: string, data: string | null) => void) {
    const listener = (_e: unknown, id: string, data: string | null) => cb(id, data);
    ipcRenderer.on('terminal', listener);
    return () => { ipcRenderer.off('terminal', listener); };
  },
  onScreens(cb: (s: unknown) => void) { ipcRenderer.on('screens', (_e, s) => cb(s)); },
  onScreenData(cb: (id: string, data: Uint8Array | null) => void) {
    const listener = (_e: unknown, id: string, data: Uint8Array | null) => cb(id, data);
    ipcRenderer.on('screenData', listener);
    return () => { ipcRenderer.off('screenData', listener); };
  },
  onState(cb: (s: unknown) => void) { ipcRenderer.on('state', (_e, s) => cb(s)); },
} as unknown as Api;

contextBridge.exposeInMainWorld('api', api);
