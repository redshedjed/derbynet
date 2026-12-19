// The only things the window can ask of the main process.
import { contextBridge, ipcRenderer } from 'electron';
import type { Api } from '../shared/types.ts';

const ask = (name: string) => (...args: unknown[]) => ipcRenderer.invoke(name, ...args);

const api = {
  ...Object.fromEntries(['getState', 'test', 'addPi', 'editPi', 'removePi', 'trustIdentity',
    'setDefaults', 'setSettings', 'discover', 'acknowledge'].map(n => [n, ask(n)])),
  onState(cb: (s: unknown) => void) { ipcRenderer.on('state', (_e, s) => cb(s)); },
} as unknown as Api;

contextBridge.exposeInMainWorld('api', api);
