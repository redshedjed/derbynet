// How readings are worded, and how bad they are.

import type { PiView, Unit } from '../shared/types.ts';

export type Level = 'ok' | 'warning' | 'critical' | 'unknown';

export const LEVEL_TEXT: Record<Level, string> = {
  ok: 'Healthy', warning: 'Needs attention', critical: 'Problem', unknown: 'Connecting',
};

/** Restarting or shut down from here, and not overdue. */
export const goingDown = (p: PiView) => p.planned !== null && !p.problems.some(x => x.key.endsWith(':offline'));

export const statusText = (p: PiView) =>
  !goingDown(p) ? LEVEL_TEXT[levelOf(p)] : p.planned === 'restart' ? 'Restarting' : p.planned === 'wifi' ? 'Joining Wi-Fi' : p.link === 'online' ? 'Shutting down' : 'Shut down';

const ROLE_NAMES: Record<string, string> = {
  server: 'Server', standby: 'Standby', timer: 'Timer', kiosk: 'Kiosk', video: 'Video hub',
};
export const roleName = (r: string) => ROLE_NAMES[r] ?? r;

export function ago(from: number, now: number): string {
  const s = Math.max(0, Math.round((now - from) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return s + ' s ago';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return Math.floor(s / 86400) + ' d ago';
}

export function uptime(s: number): string {
  if (s < 3600) return Math.floor(s / 60) + ' min';
  if (s < 86400) return Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min';
  return Math.floor(s / 86400) + ' d ' + Math.floor(s % 86400 / 3600) + ' h';
}

/** Kilobytes as gigabytes: 3.7 GB, 18 GB. */
export function gb(kb: number): string {
  const g = kb / 1048576;
  return g.toFixed(g < 9.95 ? 1 : 0) + ' GB';
}

export const clock = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export const shortModel = (m: string) =>
  m.replace(/^Raspberry /, '').replace(/ Model /, ' ').replace(/ Rev .*/, '') || 'Unknown model';

// vcgencmd get_throttled: bit 0 is low voltage now, bit 16 since it started
export const power = (throttled: number | null) =>
  throttled === null ? null : throttled & 1 ? 'low' : throttled & 0x10000 ? 'dipped' : 'ok';

export function unitState(u: Unit): string {
  const names: Record<string, string> = { active: 'Running', activating: 'Starting', inactive: 'Stopped', failed: 'Failed' };
  return (names[u.state] ?? (u.state || 'Unknown'))
    + (u.restarts > 0 ? ' · ' + u.restarts + ' restart' + (u.restarts === 1 ? '' : 's') : '');
}

export const worst = (problems: { severity: string }[]): Level =>
  problems.some(p => p.severity === 'critical') ? 'critical' : problems.length > 0 ? 'warning' : 'ok';

export function levelOf(p: PiView): Level {
  if (goingDown(p) || (p.link !== 'online' && p.problems.length === 0)) return 'unknown';
  return worst(p.problems);
}

// Which problems, by the end of their key, are about which role
const ROLE_PROBLEMS: Record<string, RegExp> = {
  kiosk: /:(kiosk|no-desktop)$/, timer: /:no-timer$/, standby: /:sync(-warn|-password)?$/, video: /:video$/,
};

export function roleLevel(p: PiView, role: string): Level {
  if (p.link !== 'online' || !p.snapshot) return 'unknown';
  const units = p.snapshot.units.filter(u => u.role === role).map(u => u.unit);
  return worst(p.problems.filter(x => ROLE_PROBLEMS[role]?.test(x.key)
    || units.some(u => x.key.endsWith(':unit:' + u) || x.key.endsWith(':restarts:' + u))));
}
