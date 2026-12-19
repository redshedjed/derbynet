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
  load1: number;
  cores: number;
  memTotalKb: number;
  memAvailableKb: number;
  diskUsedPct: number | null;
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
    dataAsOf: number | null;
    syncedFrom: string;
    syncFailed: boolean;
    videoError: string;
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
  acknowledged: boolean;
}

export interface PiView {
  id: string;
  name: string;
  host: string;
  ownLogin: boolean;
  username: string;
  link: Link;
  linkDetail: string;
  lastSeen: number | null;
  maxTempC: number | null;    // highest since the app started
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

export interface Settings { limits: Limits; sound: boolean; notifications: boolean }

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

export interface Api {
  getState(): Promise<AppState>;
  onState(cb: (s: AppState) => void): void;
  test(form: PiForm, piId?: string): Promise<TestResult>;
  addPi(form: PiForm, test: TestResult): Promise<Result>;
  editPi(id: string, form: PiForm): Promise<Result>;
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
  notifications: true,
};
