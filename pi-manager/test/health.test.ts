// Run with: npm test
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AlarmBook, RESOLVED_MS } from '../src/main/alarms.ts';
import dns from 'dns-packet';
import { preference, readAnswer, searchable } from '../src/main/discovery.ts';
import { groupProblems, noteRestarts, piProblems, type PiStatus } from '../src/main/health.ts';
import { cpuUse } from '../src/main/monitor.ts';
import { parseProbe } from '../src/main/probe.ts';
import { Store } from '../src/main/store.ts';
import { preRaceCheck } from '../src/shared/check.ts';
import { DEFAULT_SETTINGS, type AppState, type Snapshot } from '../src/shared/types.ts';

const limits = DEFAULT_SETTINGS.limits, NOW = 1_800_000_000_000;

const derbynet = {
  now: NOW / 1000, unknownRoles: '', conflict: '', appliedRoles: 'server', pinnedServer: '', syncPasswordSet: true,
  desktop: true, kioskRunning: true, usingServers: '', dataAsOf: NOW / 1000 - 10, syncedFrom: '', syncFailed: false, videoError: '', serialPorts: 'usb-FTDI', defaultPasswords: null,
};
const healthy: Snapshot = {
  at: NOW, hostname: 'a', model: 'Raspberry Pi 5', serial: '1', os: '', uptimeSec: 9999, tempC: 50, throttled: 0, load1: 0, cores: 4, cpuTotal: 0, cpuIdle: 0, diskUsedKb: 9e6, diskFreeKb: 2e7,
  memTotalKb: 4e6, memAvailableKb: 3e6, diskUsedPct: 30, lan: ['10.0.0.1'], wifi: [], wifiSsid: '', wifiDbm: null,
  installed: true, version: 'abc', revision: '1', roles: ['server'], units: [{ role: 'server', unit: 'nginx', state: 'active', restarts: 0 }], derbynet,
};
function pi(id: string, snap: Partial<Snapshot> = {}, rest: Partial<PiStatus> = {}): PiStatus {
  const roles = snap.roles ?? healthy.roles;
  return {
    id, name: id, link: 'online', linkDetail: '', downSince: null, everAnswered: true, planned: null, restarts: new Map(),
    snapshot: { ...healthy, derbynet: { ...derbynet, appliedRoles: roles.join(' ') }, ...snap }, ...rest,
  };
}
const keys = (p: PiStatus, active: string[] = [], now = NOW) =>
  piProblems(p, limits, new Set(active), now).map(x => x.key.slice(p.id.length + 1) + '/' + x.severity);
const groupKeys = (...pis: PiStatus[]) => groupProblems(pis, limits, NOW).map(x => x.key.slice(6));

test('a healthy Pi has no problems', () => assert.deepEqual(keys(pi('a')), []));

test('CPU load is what was used between two readings', () => {
  const at = (cpuTotal: number, cpuIdle: number, uptimeSec = 100): Snapshot => ({ ...healthy, cpuTotal, cpuIdle, uptimeSec });
  assert.equal(cpuUse(null, at(1000, 900)), null);
  assert.equal(cpuUse(at(1000, 900), at(1400, 1200, 110)), 25);
  assert.equal(cpuUse(at(9000, 900), at(1400, 1200, 5)), null);   // restarted in between
});

test('the pre-race check', () => {
  const state = (...pis: PiStatus[]): AppState => ({
    pis: pis.map(p => ({ ...p, problems: piProblems(p, limits, new Set(), NOW) })), alarms: [], settings: DEFAULT_SETTINGS, defaults: {},
  }) as unknown as AppState;
  const results = (s: AppState) => preRaceCheck(s, NOW).filter(i => i.result !== 'pass').map(i => i.result + ': ' + i.title);
  const server = pi('s', { roles: ['server'] }), timer = pi('t', { roles: ['timer'] }), standby = pi('b', { roles: ['standby'] });
  assert.deepEqual(results(state(server, timer, standby)), []);
  assert.deepEqual(results(state(server, timer)), ['warn: No standby']);
  assert.deepEqual(results(state(timer, standby)), ['fail: No server']);
  assert.deepEqual(results(state(server, standby, pi('t', { roles: ['timer'] }, { link: 'offline' }))), ['fail: Not every Pi is online', 'warn: No Pi has the timer role']);
  const open = pi('s', { roles: ['server'], derbynet: { ...derbynet, syncPasswordSet: false, defaultPasswords: 'RaceCrew' } });
  assert.deepEqual(results(state(open, timer, standby)), ['fail: The standby can\'t copy', 'warn: DerbyNet still has its original passwords']);
});

test('temperature, with a margin before it clears', () => {
  assert.deepEqual(keys(pi('a', { tempC: 69.9 })), []);
  assert.deepEqual(keys(pi('a', { tempC: 70 })), ['warm/warning']);
  assert.deepEqual(keys(pi('a', { tempC: 80 })), ['hot/critical']);
  assert.deepEqual(keys(pi('a', { tempC: 68 }), ['a:warm']), ['warm/warning']);
  assert.deepEqual(keys(pi('a', { tempC: 66 }), ['a:warm']), []);
});

test('power', () => {
  assert.deepEqual(keys(pi('a', { throttled: 0x50005 })), ['power/critical']);
  assert.deepEqual(keys(pi('a', { throttled: 0x50000 })), ['power-past/warning']);
  assert.deepEqual(keys(pi('a', { throttled: 0x4 })), ['throttled/critical']);
});

test('offline only after the limit, and then nothing from the old reading', () => {
  const off = pi('a', { tempC: 99 }, { link: 'offline', downSince: NOW });
  assert.deepEqual(keys(off, [], NOW + 10_000), ['missed/warning']);
  assert.deepEqual(keys(off, [], NOW + 30_000), ['offline/critical']);
});

test('a planned restart or shutdown raises nothing, until it is overdue', () => {
  const off = (kind: 'restart' | 'shutdown') => pi('a', {}, { link: 'offline', downSince: NOW, planned: { kind, until: NOW + 180_000 } });
  assert.deepEqual(keys(off('restart'), [], NOW + 100_000), []);
  assert.deepEqual(keys(off('restart'), [], NOW + 200_000), ['offline/critical']);
  assert.deepEqual(keys(off('shutdown'), [], NOW + 900_000), []);
  const other = pi('b', { roles: ['kiosk'] });
  assert.deepEqual(groupProblems([other, off('restart')], limits, NOW + 100_000), []);
  assert.equal(groupProblems([other, off('shutdown')], limits, NOW + 100_000)[0]!.key, 'group:no-server', 'a server that was shut down is still missed');
});

test('services', () => {
  assert.deepEqual(keys(pi('a', { units: [{ role: 'server', unit: 'nginx', state: 'failed', restarts: 0 }] })), ['unit:nginx/critical']);
  const p = pi('a');
  for (let i = 0; i <= 3; ++i) {
    p.snapshot = { ...p.snapshot!, at: NOW + i * 60_000, units: [{ role: 'server', unit: 'nginx', state: 'active', restarts: 7 + i }] };
    noteRestarts(p, p.snapshot);
    assert.deepEqual(keys(p), i < 3 ? [] : ['restarts:nginx/warning']);
  }
  // Steady again: the alarm clears once those are over 10 minutes old
  for (let i = 4; i < 20; ++i) {
    p.snapshot = { ...p.snapshot!, at: NOW + i * 60_000 };
    noteRestarts(p, p.snapshot);
  }
  assert.deepEqual(keys(p), []);
});

test('roles', () => {
  const standby = (d: Partial<typeof derbynet>) => keys(pi('a', { roles: ['standby'], derbynet: { ...derbynet, appliedRoles: 'standby', ...d } }));
  assert.deepEqual(standby({}), []);
  assert.deepEqual(standby({ dataAsOf: derbynet.now - 90 }), ['sync-warn/warning']);
  assert.deepEqual(standby({ dataAsOf: derbynet.now - 90, syncFailed: true }), ['sync-warn/warning']);
  assert.deepEqual(standby({ dataAsOf: derbynet.now - 30, syncFailed: true }), []);
  assert.deepEqual(standby({ dataAsOf: derbynet.now - 200, syncFailed: true }), ['sync/critical']);
  assert.deepEqual(standby({ dataAsOf: derbynet.now - 200 }), ['sync/critical']);
  assert.deepEqual(standby({ syncPasswordSet: false }), ['sync-password/critical']);
  assert.deepEqual(keys(pi('a', { roles: ['timer'], derbynet: { ...derbynet, appliedRoles: 'timer', serialPorts: '' } })), ['no-timer/warning']);
  assert.deepEqual(keys(pi('a', { roles: ['kiosk'], derbynet: { ...derbynet, appliedRoles: 'kiosk', kioskRunning: false } })), ['kiosk/critical']);
  assert.deepEqual(keys(pi('a', { roles: ['kiosk'] , derbynet: { ...derbynet, appliedRoles: 'server' } })), ['pending/warning']);
  assert.deepEqual(keys(pi('a', { derbynet: null })), [], 'an older version is no problem');
});

test('the Pis as a group', () => {
  const off = (id: string, ms: number) => pi(id, {}, { link: 'offline', downSince: NOW - ms });
  assert.deepEqual(groupKeys(pi('a'), pi('b', { roles: ['kiosk'] })), []);
  assert.deepEqual(groupKeys(pi('a'), pi('b')), ['two-servers']);
  assert.deepEqual(groupKeys(pi('a', { roles: ['server', 'timer'] }), pi('b', { roles: ['timer'] })), ['two-timers']);
  assert.deepEqual(groupKeys(pi('a', { roles: ['standby'] }), off('b', 5000)), [], 'the server may only have blinked');
  assert.deepEqual(groupKeys(pi('a', { roles: ['standby'] }), off('b', 60_000)), ['no-server']);
  assert.deepEqual(groupKeys(off('a', 60_000), off('b', 60_000)), ['all-offline']);
  assert.deepEqual(groupKeys(pi('a'), pi('b', { roles: ['kiosk'], version: 'def' })), ['versions']);
  assert.deepEqual(groupKeys(pi('a'), pi('b', { roles: ['kiosk'], version: 'abc-modified' })), [], 'the same commit');
});

test('alarms keep their start and acknowledgement, then go into the history', () => {
  const book = new AlarmBook(), p = { key: 'k', piId: 'a', severity: 'critical' as const, title: 't', detail: 'd' };
  assert.equal(book.update([p], 1).length, 1);
  book.acknowledge('k');
  assert.equal(book.update([{ ...p, detail: 'e' }], 2).length, 0);
  assert.deepEqual(book.list().map(a => [a.since, a.acknowledged, a.detail, a.cleared]), [[1, true, 'e', null]]);
  book.update([], 3);
  assert.deepEqual(book.list().map(a => a.cleared), [3]);
  book.update([], 3 + RESOLVED_MS);
  assert.equal(book.update([p], 4 + RESOLVED_MS)[0]!.acknowledged, false, 'it rings again if it comes back once resolved');
});

test('one announcement per issue until it is resolved', () => {
  const book = new AlarmBook();
  const low = { key: 'a:power', piId: 'a', severity: 'critical' as const, title: 'Low voltage', detail: '' };
  const dipped = { ...low, key: 'a:power-past', severity: 'warning' as const };
  const off = { ...low, key: 'a:offline' };
  assert.equal(book.update([dipped], 0).length, 1);
  assert.equal(book.update([low], 5000).length, 1, 'worse than it was');
  book.acknowledge(null);
  let t = 5000;
  for (let i = 0; i < 100; ++i) assert.equal(book.update([i % 2 ? low : dipped], t += 5000).length, 0, 'flickering');
  assert.equal(book.list()[0]!.acknowledged, true);
  assert.equal(book.list().length, 2, 'the history doesn\'t fill up with it');

  // Offline for a long time: its low voltage wasn't resolved, only out of sight
  assert.equal(book.update([off], t += 5000, new Set(['a'])).length, 1);
  assert.equal(book.update([off], t += 10 * RESOLVED_MS, new Set(['a'])).length, 0);
  assert.equal(book.update([low], t += 5000).length, 0);
  // A connection that comes and goes
  assert.equal(book.update([low, off], t += 5000, new Set(['a'])).length, 0);

  book.update([], t += 5000);
  assert.equal(book.update([], t += RESOLVED_MS).length, 0);
  assert.equal(book.update([low], t += 5000).length, 1, 'resolved, then a new one');
});

test('a reading that was cut short is refused', () => {
  assert.throws(() => parseProbe('probe=1\nhostname=x\n', 0), /incomplete/);
  assert.throws(() => parseProbe('probe=1\njson={"a":\nend=1', 0), /could not be read/);
  assert.equal(parseProbe('Welcome!\nprobe=1\nthrottled=0x50005\ntempmilli=61234\nend=1\n', 0).throttled, 0x50005);
});

test('the search covers ordinary networks and skips virtual ones', () => {
  const a = (address: string, cidr: string) => ({ address, cidr, family: 'IPv4', internal: false, netmask: '', mac: '' }) as os.NetworkInterfaceInfo;
  const hosts = searchable({ 'Wi-Fi': [a('192.168.1.7', '192.168.1.7/24')], 'vEthernet (WSL)': [a('172.20.0.1', '172.20.0.1/24')], 'Big': [a('10.1.2.3', '10.1.2.3/8')] });
  assert.equal(hosts.length, 253);
  assert.ok(hosts.includes('192.168.1.1') && hosts.includes('192.168.1.254') && !hosts.includes('192.168.1.7'));
});

test('a Pi\'s answer gives its name and roles, and other answers are ignored', () => {
  const service = '_derbynet-pi._tcp.local', name = 'P1161-DN-001.' + service;
  const answer = (ttl: number, type = service) => dns.encode({ type: 'response', answers: [{ type: 'PTR', name: type, ttl, data: name }],
    additionals: [{ type: 'TXT', name, ttl, data: ['roles=server kiosk'] }] });
  assert.deepEqual(readAnswer(answer(10)), [{ name: 'P1161-DN-001', roles: 'server kiosk' }]);
  assert.deepEqual(readAnswer(answer(0)), [], 'saying goodbye');
  assert.deepEqual(readAnswer(answer(10, '_ipp._tcp.local')), []);
  assert.deepEqual(['fe80::1%12', '169.254.3.4', '10.0.0.5'].sort((x, y) => preference(x) - preference(y)), ['10.0.0.5', '169.254.3.4', 'fe80::1%12']);
});

test('logins: the default, an override, and nothing readable in the file', () => {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'pim-')), 's.json');
  const crypt = { encrypt: (s: string) => Buffer.from(s).reverse().toString('hex'), decrypt: (s: string) => Buffer.from(s, 'hex').reverse().toString() };
  const store = new Store(file, crypt);
  store.data.defaults = store.seal({ username: 'pi', password: 'shared-pw' }, null);
  const base = { host: 'h', label: '', hostKey: '', serial: '', hostname: '', addresses: [] };
  store.data.pis = [{ ...base, id: '1', login: null }, { ...base, id: '2', login: store.seal({ username: 'bob', password: 'own-pw' }, null) }];
  store.save();
  const again = new Store(file, crypt);
  assert.deepEqual(again.data.pis.map(p => again.loginFor(p)), [{ username: 'pi', password: 'shared-pw' }, { username: 'bob', password: 'own-pw' }]);
  assert.equal(again.open(again.seal({ username: 'bob2', password: '' }, again.data.pis[1]!.login)).password, 'own-pw', 'a blank password keeps the old one');
  assert.doesNotMatch(readFileSync(file, 'utf8'), /shared-pw|own-pw/);
});

test('a server without a sync password, unless the standby already says so', () => {
  const without = { ...derbynet, syncPasswordSet: false }, problems = (...pis: PiStatus[]) => groupProblems(pis, limits, NOW).map(x => x.key);
  const server = pi('s', { roles: ['server'], derbynet: without });
  assert.ok(problems(server, pi('b', { roles: ['standby'] })).includes('s:sync-password'));
  assert.ok(!problems(server, pi('b', { roles: ['standby'], derbynet: without })).includes('s:sync-password'));
  assert.ok(!problems(server).includes('s:sync-password'));
});
