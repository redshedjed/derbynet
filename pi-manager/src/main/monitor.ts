// Keeps a reading of every Pi up to date, and the alarms that follow from them.

import { randomUUID } from 'node:crypto';
import type { Client } from 'ssh2';
import type { Alarm, AppState, Link, PiForm, PiView, Result, Snapshot, TestResult } from '../shared/types.ts';
import { AlarmBook } from './alarms.ts';
import { listen } from './discovery.ts';
import { groupProblems, noteRestarts, piProblems, type PiStatus } from './health.ts';
import { parseProbe, PROBE } from './probe.ts';
import { canSudo, connect, run, SshError, type Output, type Target } from './ssh.ts';
import type { SavedPi, Store } from './store.ts';

const POLL_MS = 5000;
// After a refused login: often enough to notice it's been put right, not so
// often that the Pi locks us out
const LOGIN_RETRY_MS = 60_000;
// How often to ask the network where Pis that don't answer have gone
const LOOK_MS = 15_000;
// How long a Pi may take to restart before it counts as offline
const RESTART_MS = 180_000;

const OK: Result = { ok: true };
const no = (error: string): Result => ({ ok: false, error });

/** How busy its processors were between two readings, in percent. */
export function cpuUse(before: Snapshot | null, now: Snapshot): number | null {
  const total = now.cpuTotal - (before?.cpuTotal ?? 0), idle = now.cpuIdle - (before?.cpuIdle ?? 0);
  if (!before || before.cpuTotal === 0 || total <= 0) return null;   // the first, or since a restart
  return Math.max(0, Math.min(100, Math.round(100 * (1 - idle / total))));
}

class Watched {
  readonly saved: SavedPi;
  link: Link = 'connecting';
  linkDetail = '';
  downSince: number | null = null;
  lastSeen: number | null = null;
  maxTempC: number | null = null;
  snapshot: Snapshot | null = null;
  cpuPct: number | null = null;
  restarts: PiStatus['restarts'] = new Map();
  planned: PiStatus['planned'] = null;
  dropped = false;             // the connection was lost since a planned restart
  client: Client | null = null;
  address = '';                // the one it's answering at
  timer: NodeJS.Timeout | undefined;
  generation = 0;              // goes up to abandon a poll that's under way

  constructor(saved: SavedPi) { this.saved = saved; }

  get name(): string {
    return this.saved.label || this.saved.hostname || this.saved.host;
  }

  status(): PiStatus {
    return {
      id: this.saved.id, name: this.name, link: this.link, linkDetail: this.linkDetail,
      downSince: this.downSince, everAnswered: this.lastSeen !== null,
      snapshot: this.snapshot, restarts: this.restarts, planned: this.planned,
    };
  }

  stop(): void {
    ++this.generation;
    clearTimeout(this.timer);
    this.client?.destroy();
    this.client = null;
  }
}

export class Monitor {
  private store: Store;
  private pis = new Map<string, Watched>();
  private book = new AlarmBook();
  private changed: (state: AppState, fresh: Alarm[]) => void;
  private tick: NodeJS.Timeout;
  private heard = new Map<string, string[]>();   // addresses, by host name in lower case
  private looked = 0;

  constructor(store: Store, changed: (state: AppState, fresh: Alarm[]) => void) {
    this.store = store;
    this.changed = changed;
    for (const saved of store.data.pis) this.watch(saved);
    // "Offline for..." alarms come due as time passes, without any new reading
    this.tick = setInterval(() => this.publish(), 2000);
  }

  stop(): void {
    clearInterval(this.tick);
    for (const p of this.pis.values()) p.stop();
  }

  private watch(saved: SavedPi): void {
    this.pis.get(saved.id)?.stop();
    const p = new Watched(saved);
    this.pis.set(saved.id, p);
    void this.poll(p, p.generation);
  }

  private async poll(p: Watched, generation: number): Promise<void> {
    let wait = POLL_MS;
    try {
      if (!p.client) {
        const conn = await connect(this.target(p.saved.id));
        if (generation !== p.generation) { conn.client.destroy(); return; }
        const client = conn.client;
        p.client = client;
        p.address = conn.address;
        client.on('error', () => {});   // 'close' follows
        client.on('close', () => {
          p.dropped = true;
          if (p.client === client) p.client = null;
        });
      }
      const snap = parseProbe((await run(p.client, 'bash -s', PROBE)).stdout, Date.now());
      if (generation !== p.generation) return;
      if (p.saved.serial && snap.serial && snap.serial !== p.saved.serial) {
        // Same SSH identity but other hardware: a copied or moved SD card
        throw new SshError('identity', 'This SD card, or a copy of it, is now in a different Pi.');
      }
      p.cpuPct = cpuUse(p.snapshot, snap);
      p.snapshot = snap;
      // Back from being restarted or off (it can still answer for a moment beforehand)
      if (p.planned && (p.downSince !== null || p.dropped)) p.planned = null;
      p.link = 'online';
      p.linkDetail = '';
      p.downSince = null;
      p.lastSeen = snap.at;
      if (snap.tempC !== null) p.maxTempC = Math.max(p.maxTempC ?? snap.tempC, snap.tempC);
      noteRestarts(p.status(), snap);
      this.remember(p.saved, snap);
    } catch (e) {
      if (generation !== p.generation) return;
      const kind = e instanceof SshError ? e.kind : 'unreachable';
      p.client?.destroy();
      p.client = null;
      p.address = '';
      if (kind === 'unreachable') void this.look();
      p.linkDetail = e instanceof Error ? e.message : String(e);
      p.link = kind === 'login' ? 'login-failed' : kind === 'identity' ? 'identity-changed' : 'offline';
      p.downSince ??= Date.now();
      if (kind === 'login') wait = LOGIN_RETRY_MS;
    }
    this.publish();
    p.timer = setTimeout(() => void this.poll(p, generation), wait);
  }

  /** Finds where Pis are now: plugged in without a router, say, they've new addresses. */
  private async look(): Promise<void> {
    if (Date.now() - this.looked < LOOK_MS) return;
    this.looked = Date.now();
    this.heard = new Map((await listen()).map(h => [h.name.toLowerCase(), h.addresses]));
  }

  /** Where to look for it next time, if its address changes. */
  private remember(saved: SavedPi, snap: Snapshot): void {
    const addresses = [...snap.lan, ...snap.wifi];
    if (saved.hostname !== snap.hostname || saved.addresses.join() !== addresses.join()
        || (!saved.serial && snap.serial)) {
      saved.hostname = snap.hostname;
      saved.addresses = addresses;
      saved.serial ||= snap.serial;
      this.store.save();
    }
  }

  publish(): void {
    const now = Date.now(), limits = this.store.data.settings.limits, active = this.book.activeKeys();
    const statuses = [...this.pis.values()].map(p => p.status());
    const fresh = this.book.update(
      [...statuses.flatMap(s => piProblems(s, limits, active, now)), ...groupProblems(statuses, limits, now)], now,
      new Set(statuses.filter(s => s.link !== 'online').map(s => s.id)));
    this.changed(this.state(), fresh);
  }

  state(): AppState {
    const { settings, defaults } = this.store.data;
    const alarms = this.book.list();
    return {
      settings, alarms,
      defaults: { username: defaults.username, hasPassword: defaults.secret !== '' },
      pis: [...this.pis.values()].map(p => ({
        id: p.saved.id, name: p.name, renamed: p.saved.label !== '', host: p.saved.host,
        ownLogin: p.saved.login !== null, username: (p.saved.login ?? defaults).username,
        link: p.link, linkDetail: p.linkDetail, planned: p.planned?.kind ?? null, lastSeen: p.lastSeen, maxTempC: p.maxTempC, cpuPct: p.cpuPct,
        snapshot: p.snapshot,
        problems: alarms.filter(a => a.piId === p.saved.id && a.cleared === null),
      })),
    };
  }

  // ---- For the things done to Pis (jobs.ts, terminals.ts) ----

  /** How to reach a Pi. */
  target(id: string): Target {
    const s = this.store.data.pis.find(p => p.id === id);
    if (!s) throw new Error('That Pi is no longer in the list.');
    const watched = this.pis.get(id);
    // Only while it's not answering: its host name is what it was last known by
    const heard = watched?.address ? [] : this.heard.get(s.hostname.toLowerCase()) ?? [];
    return {
      addresses: [watched?.address ?? '', ...heard, s.host, ...s.addresses, s.hostname ? s.hostname + '.local' : ''],
      login: this.store.loginFor(s), hostKey: s.hostKey,
    };
  }

  /** Runs a script that only looks, on the connection used for readings. */
  run(id: string, script: string): Promise<Output> {
    const client = this.pis.get(id)?.client;
    if (!client) return Promise.reject(new Error('That Pi isn\'t connected.'));
    return run(client, 'bash -s', script);
  }

  view(id: string): PiView | undefined {
    return this.state().pis.find(p => p.id === id);
  }

  /** It's about to restart, shut down or change networks, so don't raise an alarm when it goes. */
  plan(id: string, kind: PiView['planned']): void {
    const p = this.pis.get(id);
    if (p) {
      p.planned = kind && { kind, until: Date.now() + RESTART_MS };
      p.dropped = false;
    }
    this.publish();
  }

  async waitFor(test: () => boolean, ms: number): Promise<boolean> {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (test()) return true;
      await new Promise(r => setTimeout(r, 500));
    }
    return test();
  }

  knownAddresses(): Set<string> {
    return new Set(this.store.data.pis.flatMap(p => [p.host, p.hostname, ...p.addresses]).filter(Boolean));
  }

  // ---- Changes asked for in the window ----

  private loginFrom(form: PiForm, existing: SavedPi | undefined) {
    if (!form.login) return this.store.open(this.store.data.defaults);
    return this.store.open(this.store.seal(form.login, existing?.login ?? null));
  }

  async test(form: PiForm, piId?: string): Promise<TestResult> {
    const result: TestResult = { ok: false, error: '', sudoOk: false, hostname: '', model: '', serial: '', roles: [], hostKey: '' };
    const existing = this.store.data.pis.find(p => p.id === piId);
    let client: Client | undefined;
    try {
      const login = this.loginFrom(form, existing);
      const conn = await connect({ addresses: [form.host], login, hostKey: existing?.hostKey ?? '' });
      client = conn.client;
      client.on('error', () => {});
      const snap = parseProbe((await run(client, 'bash -s', PROBE)).stdout, Date.now());
      const twin = this.store.data.pis.find(p => p.id !== piId && p.serial !== '' && p.serial === snap.serial);
      Object.assign(result, {
        hostKey: conn.hostKey, hostname: snap.hostname, model: snap.model, serial: snap.serial, roles: snap.roles,
        sudoOk: await canSudo(client, login.password),
      });
      if (twin) result.error = 'This Pi is already in the list, as ' + (twin.label || twin.hostname || twin.host) + '.';
      else result.ok = true;
    } catch (e) {
      result.error = e instanceof Error ? e.message : String(e);
    } finally {
      client?.end();
    }
    return result;
  }

  addPi(form: PiForm, test: TestResult): Result {
    if (!form.host.trim()) return no('Enter the Pi\'s name or address.');
    if (!test.ok || !test.hostKey) return no('Test the connection first.');
    const saved: SavedPi = {
      id: randomUUID(), host: form.host.trim(), label: form.label.trim(),
      login: form.login ? this.store.seal(form.login, null) : null,
      hostKey: test.hostKey, serial: test.serial, hostname: test.hostname, addresses: [],
    };
    this.store.data.pis.push(saved);
    this.store.save();
    this.watch(saved);
    this.publish();
    return OK;
  }

  editPi(id: string, form: PiForm): Result {
    const saved = this.store.data.pis.find(p => p.id === id);
    if (!saved) return no('That Pi is no longer in the list.');
    if (!form.host.trim()) return no('Enter the Pi\'s name or address.');
    saved.host = form.host.trim();
    saved.label = form.label.trim();
    saved.login = form.login ? this.store.seal(form.login, saved.login) : null;
    this.store.save();
    this.watch(saved);
    this.publish();
    return OK;
  }

  renamePi(id: string, label: string): Result {
    const saved = this.store.data.pis.find(p => p.id === id);
    if (!saved) return no('That Pi is no longer in the list.');
    saved.label = label.trim().slice(0, 60);
    this.store.save();
    this.publish();
    return OK;
  }

  removePi(id: string): Result {
    this.pis.get(id)?.stop();
    this.pis.delete(id);
    this.store.data.pis = this.store.data.pis.filter(p => p.id !== id);
    this.store.save();
    this.publish();
    return OK;
  }

  /** The Pi was reinstalled, or its SD card moved: accept it as it now is. */
  async trustIdentity(id: string): Promise<Result> {
    const saved = this.store.data.pis.find(p => p.id === id);
    if (!saved) return no('That Pi is no longer in the list.');
    const before = saved.hostKey;
    try {
      const conn = await connect({ addresses: [saved.host], login: this.store.loginFor(saved), hostKey: '' });
      conn.client.on('error', () => {});
      conn.client.end();
      saved.hostKey = conn.hostKey;
      saved.serial = '';
    } catch (e) {
      saved.hostKey = before;
      return no(e instanceof Error ? e.message : String(e));
    }
    this.store.save();
    this.watch(saved);
    this.publish();
    return OK;
  }

  setDefaults(login: { username: string; password: string }): Result {
    if (!login.username.trim()) return no('Enter a user name.');
    this.store.data.defaults = this.store.seal(login, this.store.data.defaults);
    this.store.save();
    for (const saved of this.store.data.pis) if (!saved.login) this.watch(saved);
    this.publish();
    return OK;
  }

  acknowledge(key: string | null): Result {
    this.book.acknowledge(key);
    this.publish();
    return OK;
  }
}
