// What to point out before a change to a Pi's roles.  Advice only: apart from
// what can't work at all, it's the user's choice.

import type { PiView } from './types.ts';

const withRole = (pis: PiView[], role: string, not: string) =>
  pis.filter(p => p.id !== not && p.planned !== 'shutdown' && p.snapshot?.roles.includes(role));
const names = (pis: PiView[]) => pis.map(p => p.name).join(' and ');

export function roleAdvice(pi: PiView, roles: string[], pis: PiView[], settingPassword: boolean): string[] {
  const out: string[] = [], had = pi.snapshot?.roles ?? [], d = pi.snapshot?.derbynet;
  const adding = (r: string) => roles.includes(r) && !had.includes(r);
  const servers = withRole(pis, 'server', pi.id), timers = withRole(pis, 'timer', pi.id);

  if (adding('server') && had.includes('standby')) {
    out.push('To have this standby take over, use Actions > Make this the server instead. It copies the latest data first, and checks that the old server is off.');
  }
  if (roles.includes('server') && servers.length > 0) {
    out.push(names(servers) + (servers.length > 1 ? ' are servers too.' : ' is the server too.') + ' Two servers would split the race results.');
  }
  if (had.includes('server') && !roles.includes('server') && servers.length === 0) {
    out.push('There will be no server until another Pi takes over.');
  }
  if (roles.includes('timer') && timers.length > 0) {
    out.push(names(timers) + ' has the timer role too. The server accepts only one timer, so they would disrupt each other.');
  }
  if (roles.includes('standby') && d && !d.syncPasswordSet && !settingPassword) {
    out.push('A standby can\'t copy anything without the sync password. Use the same one as on the server.');
  }
  if (roles.length === 0) out.push('With no roles, this Pi won\'t do anything for DerbyNet.');
  return out;
}

/** The Pi that a standby would take over from: a running server if there is one. */
export function currentServer(pi: PiView, pis: PiView[]): PiView | undefined {
  const servers = withRole(pis, 'server', pi.id);
  return servers.find(p => p.link === 'online') ?? servers[0];
}
