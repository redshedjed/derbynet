// Decides what's wrong, from the latest readings.  No I/O, so it can be tested.

import type { Limits, Link, Problem, Severity, Snapshot } from '../shared/types.ts';

export interface PiStatus {
  id: string;
  name: string;
  link: Link;
  linkDetail: string;
  downSince: number | null;    // when it stopped answering, ms
  everAnswered: boolean;
  /** Restarted or shut down from here; until: when a restart is overdue. */
  planned: { kind: 'restart' | 'shutdown' | 'wifi'; until: number } | null;
  snapshot: Snapshot | null;
  /** Restart counts seen in the last few minutes, oldest first, by unit. */
  restarts: Map<string, { at: number; count: number }[]>;
}

// vcgencmd get_throttled
const LOW_VOLTAGE = 0x1, THROTTLED = 0x4, LOW_VOLTAGE_HAPPENED = 0x10000;

const TEMP_MARGIN = 3;         // cooler than the limit by this much before an alarm clears
const RESTARTS_WARN = 3;

const UNIT_NAMES: Record<string, string> = {
  'nginx': 'Web server',
  'rsync': 'Standby copying service',
  'derbynet-export.timer': 'Standby copying schedule',
  'derbynet-sync.timer': 'Standby copying schedule',
  'derbynet-alias.service': 'derbynet.local name',
  'derbynet-timer.service': 'Race timer program',
  'derbynet-go2rtc.service': 'Video hub',
  'derbynet-video-sync.timer': 'Camera list updates',
};

export function unitName(unit: string): string {
  return UNIT_NAMES[unit] ?? (/^php.*fpm/.test(unit) ? 'PHP (DerbyNet pages)' : unit);
}

export function duration(sec: number): string {
  if (sec < 90) return Math.round(sec) + ' seconds';
  if (sec < 5400) return Math.round(sec / 60) + ' minutes';
  if (sec < 48 * 3600) return Math.round(sec / 3600) + ' hours';
  return Math.round(sec / 86400) + ' days';
}

/** Adds to `restarts`, forgetting counts over 10 minutes old. */
export function noteRestarts(p: PiStatus, snap: Snapshot): void {
  for (const u of snap.units) {
    let seen = p.restarts.get(u.unit) ?? [];
    // (A lower count means the Pi rebooted)
    if (seen.length > 0 && u.restarts < seen[seen.length - 1]!.count) seen = [];
    seen = seen.filter(s => s.at > snap.at - 600_000);
    if (seen.length === 0 || seen[seen.length - 1]!.count !== u.restarts || seen.length === 1) {
      seen.push({ at: snap.at, count: u.restarts });
    } else {
      seen[seen.length - 1]!.at = snap.at;
    }
    p.restarts.set(u.unit, seen);
  }
}

const expectedOffline = (p: PiStatus, now: number) =>
  p.planned !== null && (p.planned.kind === 'shutdown' || now < p.planned.until);

export function piProblems(p: PiStatus, limits: Limits, active: ReadonlySet<string>, now: number): Problem[] {
  const out: Problem[] = [];
  const add = (what: string, severity: Severity, title: string, detail: string) =>
    out.push({ key: p.id + ':' + what, piId: p.id, severity, title, detail });

  if (p.link === 'login-failed') {
    add('login', 'critical', 'Login refused', p.linkDetail);
    return out;
  }
  if (p.link === 'identity-changed') {
    add('identity', 'critical', 'Not the Pi it was', p.linkDetail);
    return out;
  }
  if (p.link !== 'online') {
    if (expectedOffline(p, now)) return out;
    const down = p.downSince === null ? 0 : (now - p.downSince) / 1000;
    if (down >= limits.offlineSec) {
      add('offline', 'critical', 'Offline', (p.everAnswered ? 'Not answering for ' + duration(down) + '.' : 'Hasn\'t answered yet.')
          + ' Check its power and network. ' + p.linkDetail);
    } else if (p.downSince !== null && p.everAnswered) {
      add('missed', 'warning', 'Missed a check', 'Trying to reconnect. ' + p.linkDetail);
    }
    return out;   // the last reading is out of date
  }
  const s = p.snapshot;
  if (!s) return out;

  if (s.tempC !== null) {
    const over = (limit: number, key: string) => s.tempC! >= limit - (active.has(p.id + ':' + key) ? TEMP_MARGIN : 0);
    const t = s.tempC.toFixed(0) + '°C';
    if (over(limits.tempCrit, 'hot')) add('hot', 'critical', 'Too hot: ' + t, 'Improve its airflow, or move it out of the sun or a closed box.');
    else if (over(limits.tempWarn, 'warm')) add('warm', 'warning', 'Running warm: ' + t, 'It slows itself down from about 80°C.');
  }
  const bits = s.throttled ?? 0;
  if (bits & LOW_VOLTAGE) {
    add('power', 'critical', 'Low voltage', 'Its power supply or cable can\'t keep up. Use the official supply, and unplug USB devices it doesn\'t need.');
  } else if (bits & LOW_VOLTAGE_HAPPENED) {
    add('power-past', 'warning', 'Low voltage since it started', 'The voltage is fine now, but dropped at some point since the Pi last started. Check its power supply and cable.');
  }
  if ((bits & THROTTLED) && !(bits & LOW_VOLTAGE)) {
    add('throttled', 'critical', 'Slowed down', 'The Pi is running slowly to protect itself, usually from heat.');
  }
  if (s.diskUsedPct !== null) {
    const d = s.diskUsedPct + '% of the SD card is used.';
    if (s.diskUsedPct >= limits.diskCrit) add('disk', 'critical', 'SD card almost full', d);
    else if (s.diskUsedPct >= limits.diskWarn) add('disk-warn', 'warning', 'SD card filling up', d);
  }
  if (s.memTotalKb > 0) {
    const used = Math.round(100 * (1 - s.memAvailableKb / s.memTotalKb));
    if (used >= limits.memCrit) add('memory', 'critical', 'Out of memory', used + '% of its memory is in use.');
    else if (used >= limits.memWarn) add('memory-warn', 'warning', 'Memory running low', used + '% of its memory is in use.');
  }
  if (s.wifiDbm !== null && s.wifi.length > 0 && s.lan.length === 0 && s.wifiDbm <= limits.wifiWarnDbm) {
    add('wifi', 'warning', 'Weak Wi-Fi', s.wifiDbm + ' dBm. Move it or the router closer, or use an Ethernet cable.');
  }

  if (!s.installed) {
    add('not-installed', 'warning', 'DerbyNet isn\'t installed', 'This Pi can be watched, but has no DerbyNet roles.');
    return out;
  }
  if (s.roles.length === 0) add('no-roles', 'warning', 'No roles', 'ROLES in its derbynet.conf is empty.');

  const seen = new Set<string>();
  for (const u of s.units) {
    if (seen.has(u.unit)) continue;   // nginx serves several roles
    seen.add(u.unit);
    const history = p.restarts.get(u.unit) ?? [];
    const restarted = history.length > 0 ? u.restarts - history[0]!.count : 0;
    const name = unitName(u.unit);
    if (u.state === 'failed' || u.state === 'inactive' || u.state === 'unknown' || u.state === '') {
      add('unit:' + u.unit, 'critical', name + ' stopped', 'The ' + u.role + ' role needs ' + u.unit + ', which is ' + (u.state || 'missing') + '.');
    } else if (restarted >= RESTARTS_WARN) {
      add('restarts:' + u.unit, 'warning', name + ' keeps restarting', u.unit + ' restarted ' + restarted + ' times in the last 10 minutes.');
    }
  }

  const d = s.derbynet;
  if (!d) return out;   // an older DerbyNet, which reports less; the window says so
  const has = (r: string) => s.roles.includes(r);
  if (d.unknownRoles) add('unknown-roles', 'warning', 'Unknown role', 'ROLES includes "' + d.unknownRoles + '", which isn\'t a role.');
  if (d.conflict) add('conflict', 'warning', 'Roles conflict', d.conflict);
  if (d.appliedRoles !== s.roles.join(' ')) {
    add('pending', 'warning', 'Role change not applied', 'Running as "' + (d.appliedRoles || 'nothing') + '", but set to "' + s.roles.join(' ') + '". Apply it, or restart the Pi.');
  }
  if (has('kiosk')) {
    if (!d.desktop) add('no-desktop', 'critical', 'Can\'t be a kiosk', 'The kiosk role needs Pi OS with desktop; this is the Lite version.');
    // (The browser waits for the server, so this is normal just after a restart)
    else if (!d.kioskRunning && s.uptimeSec > 120) add('kiosk', 'critical', 'Kiosk screen not running', 'Its browser isn\'t running. It may not have found the server, or the desktop isn\'t logged in.');
  }
  if (has('timer') && !d.serialPorts) {
    add('no-timer', 'warning', 'Race timer not plugged in', 'No USB serial adapter found. Check the timer\'s cable.');
  }
  if (has('standby')) {
    if (!d.syncPasswordSet) {
      add('sync-password', 'critical', 'Standby can\'t copy', 'SYNC_PASSWORD isn\'t set in its derbynet.conf.');
    } else {
      const age = d.dataAsOf === null ? null : d.now - d.dataAsOf;
      if (age === null) add('sync', 'critical', 'Standby has no copy', 'It hasn\'t copied anything from the server yet.');
      // (One failed try is normal now and then, e.g. a moment when the server
      // didn't answer; the next one, 20 seconds later, catches up.)
      else if (age > limits.syncCritSec) {
        add('sync', 'critical', 'Standby copy out of date', 'Its last good copy is ' + duration(age) + ' old' + (d.syncFailed ? ', and the latest try failed.' : '.'));
      } else if (age > limits.syncWarnSec) {
        add('sync-warn', 'warning', 'Standby copy is late', 'Its last copy is ' + duration(age) + ' old' + (d.syncFailed ? ', and the latest try failed.' : '.'));
      }
    }
  }
  if (d.videoError) add('video', 'warning', 'Camera list problem', d.videoError);
  return out;
}

/** Problems that only show when the Pis are looked at together. */
export function groupProblems(pis: PiStatus[], limits: Limits, now: number): Problem[] {
  const out: Problem[] = [];
  const add = (what: string, severity: Severity, title: string, detail: string) =>
    out.push({ key: 'group:' + what, piId: null, severity, title, detail });
  if (pis.length === 0) return out;

  const online = pis.filter(p => p.link === 'online' && p.snapshot);
  const settled = (p: PiStatus) => p.link !== 'connecting'
    && !(p.planned && p.planned.kind !== 'shutdown' && expectedOffline(p, now))
    && (p.link !== 'offline' || (p.downSince !== null && now - p.downSince >= limits.offlineSec * 1000));
  if (online.length === 0) {
    if (pis.length > 1 && pis.every(p => p.link === 'offline' && settled(p) && !expectedOffline(p, now))) {
      add('all-offline', 'critical', 'Can\'t reach any Pi', 'Check that this laptop is on the same network as the Pis, and that the router is on.');
    }
    return out;
  }
  const withRole = (r: string) => online.filter(p => p.snapshot!.roles.includes(r));
  const names = (list: PiStatus[]) => list.map(p => p.name).join(' and ');

  const servers = withRole('server'), timers = withRole('timer');
  if (servers.length > 1) add('two-servers', 'critical', 'Two servers', names(servers) + ' are both running as the server. Race results could be split between them.');
  if (servers.length === 0 && pis.every(settled) && online.some(p => p.snapshot!.installed)) {
    const spare = withRole('standby');
    add('no-server', 'critical', 'No server', 'None of the Pis that are answering is the server.'
        + (spare.length > 0 ? ' ' + names(spare) + ' can take over as a standby.' : ''));
  }
  // Without it, the server has copying turned off.  (If the standby has none either, that's already an alarm.)
  const standbys = withRole('standby');
  for (const s of standbys.length > 0 && standbys.every(p => p.snapshot!.derbynet?.syncPasswordSet !== false) ? servers : []) {
    if (s.snapshot!.derbynet?.syncPasswordSet === false) {
      out.push({ key: s.id + ':sync-password', piId: s.id, severity: 'critical', title: 'Server has no sync password',
        detail: 'The standby can\'t copy from it, so it has no up-to-date results if this server fails.' });
    }
  }
  if (timers.length > 1) add('two-timers', 'critical', 'Two timer Pis', names(timers) + ' both have the timer role. The server accepts only one, so they can disrupt each other.');

  // setup.sh adds "-modified" if the Pi's checkout had local changes; the commit is what matters here
  const versions = new Set(online.map(p => p.snapshot!.version.replace(/-modified$/, '')).filter(Boolean));
  if (versions.size > 1) {
    add('versions', 'warning', 'Different DerbyNet versions', online.filter(p => p.snapshot!.version)
      .map(p => p.name + ' has ' + p.snapshot!.version.slice(0, 8)).join(', ') + '.');
  }
  return out;
}
