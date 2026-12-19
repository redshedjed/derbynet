// Things done to the Pis, one at a time for each Pi, with their output as it comes.

import { randomUUID } from 'node:crypto';
import type { Client } from 'ssh2';
import type { UpdateCheck, Action, JobView, PiView, Started, Wifi } from '../shared/types.ts';
import {
  ADD_TIMER_ROLE, AS_ROOT, checkRoles, plain, POWER_OFF, READY_MARK, REBOOT, RESTART_BROWSER, restartUnit, checkUpdate,
  ROOT_MARK, rootInput, setRoles, setSyncPassword, unitLog, update, VERSION_MARK,
} from './commands.ts';
import type { Monitor } from './monitor.ts';
import { connect, run, runLive } from './ssh.ts';
import { JOIN_MS, JOIN_RESULT, readResult, startJoin } from './wifi.ts';

const MAX_OUTPUT = 300_000;
const KEEP_JOBS = 12;

interface Job extends JobView { piIds: string[]; raw: string; stop: boolean }

/** Servers last, and standbys just before them, so there's a working one for as long as possible. */
export function updateOrder(pis: PiView[]): PiView[] {
  const rank = (p: PiView) => p.snapshot?.roles.includes('server') ? 2 : p.snapshot?.roles.includes('standby') ? 1 : 0;
  return [...pis].sort((a, b) => rank(a) - rank(b));
}

export class Jobs {
  private monitor: Monitor;
  private jobs: Job[] = [];
  private changed: (jobs: JobView[]) => void;
  private pending: NodeJS.Timeout | undefined;

  constructor(monitor: Monitor, changed: (jobs: JobView[]) => void) {
    this.monitor = monitor;
    this.changed = changed;
  }

  list(): JobView[] {
    return this.jobs.map(({ id, title, status, output, startedAt, canStop, stop, quiet }) =>
      ({ id, title, status, output, startedAt, quiet, canStop: canStop && !stop }));
  }

  running(): boolean {
    return this.jobs.some(j => j.status === 'running');
  }

  private publish(): void {
    // Output comes in many small pieces
    this.pending ??= setTimeout(() => { this.pending = undefined; this.changed(this.list()); }, 150);
  }

  private write(job: Job, text: string): void {
    job.raw = (job.raw + text).slice(-MAX_OUTPUT);
    job.output = plain(job.raw).split('\n').filter(l => !l.startsWith('::')).join('\n');
    this.publish();
  }

  private say(job: Job, text: string): void {
    this.write(job, (job.raw === '' || job.raw.endsWith('\n') ? '' : '\n') + text + '\n');
  }

  private begin(title: string, piIds: string[], canStop: boolean, work: (job: Job) => Promise<void>, quiet = false): Started {
    const busy = this.jobs.find(j => j.status === 'running' && j.piIds.some(id => piIds.includes(id)));
    if (busy) return { ok: false, error: 'Still busy with: ' + busy.title + '. Wait for that to finish.' };
    const job: Job = { id: randomUUID(), title, piIds, status: 'running', output: '', raw: '', startedAt: Date.now(), canStop, stop: false, quiet };
    this.jobs.push(job);
    while (this.jobs.length > KEEP_JOBS && this.jobs[0]!.status !== 'running') this.jobs.shift();
    void work(job).then(
      () => { job.status = 'done'; },
      (e: unknown) => { job.status = 'failed'; this.say(job, e instanceof Error ? e.message : String(e)); },
    ).finally(() => this.publish());
    this.publish();
    return { ok: true, id: job.id, quiet };
  }

  /** Between Pis only: stopping an installation half-way would leave a Pi broken. */
  stop(id: string): void {
    const job = this.jobs.find(j => j.id === id);
    if (job) job.stop = true;
    this.publish();
  }

  dismiss(id: string): void {
    this.jobs = this.jobs.filter(j => j.id !== id || j.status === 'running');
    this.publish();
  }

  // ---- Running things on a Pi ----

  /** On its own connection, so that a slow job and the readings can't disturb each other. */
  private async withPi<T>(piId: string, work: (client: Client, password: string) => Promise<T>): Promise<T> {
    const target = this.monitor.target(piId);
    const { client } = await connect(target);
    client.on('error', () => {});
    try {
      return await work(client, target.login.password);
    } finally {
      client.end();
    }
  }

  private async asUser(job: Job, piId: string, script: string, label = 'That'): Promise<void> {
    const code = await this.withPi(piId, c => runLive(c, 'bash -s', { input: script + '\n', onData: t => this.write(job, t) }));
    if (code !== 0) throw new Error(label + ' failed' + (code === null ? ': the connection was lost.' : '.'));
  }

  private async asRoot(job: Job, piId: string, script: string, label = 'That'): Promise<void> {
    let seen = '';
    const code = await this.withPi(piId, (c, password) => runLive(c, AS_ROOT, {
      input: rootInput(password, script),
      onData: t => {
        if (!seen.includes(ROOT_MARK)) seen += t;
        this.write(job, t);
      },
    }));
    if (!seen.includes(ROOT_MARK)) throw new Error('This login can\'t use sudo, or its password is wrong.');
    if (code !== 0) throw new Error(label + ' failed' + (code === null ? ': the connection was lost.' : '.'));
  }

  private async restart(job: Job, piId: string): Promise<void> {
    const name = this.monitor.view(piId)?.name;
    this.say(job, 'Restarting ' + name + '…');
    this.monitor.plan(piId, 'restart');
    try {
      await this.asRoot(job, piId, REBOOT, 'Restarting');
    } catch (e) {
      this.monitor.plan(piId, null);
      throw e;
    }
    if (!await this.monitor.waitFor(() => this.monitor.view(piId)?.planned === null && this.monitor.view(piId)?.link === 'online', 180_000)) {
      throw new Error(name + ' hasn\'t come back after 3 minutes. Check its power and network.');
    }
    this.say(job, name + ' is back.');
  }

  private async shutDown(job: Job, piId: string): Promise<void> {
    const name = this.monitor.view(piId)?.name;
    this.say(job, 'Shutting down ' + name + '…');
    this.monitor.plan(piId, 'shutdown');
    try {
      await this.asRoot(job, piId, POWER_OFF, 'Shutting down');
    } catch (e) {
      this.monitor.plan(piId, null);
      throw e;
    }
    if (!await this.monitor.waitFor(() => this.monitor.view(piId)?.link !== 'online', 90_000)) {
      this.monitor.plan(piId, null);
      throw new Error(name + ' is still running.');
    }
    this.say(job, name + ' is off the network. Wait for its green light to stop before unplugging it.');
  }

  // ---- What can be asked for ----

  start(piId: string, a: Action): Started {
    const pi = this.monitor.view(piId);
    if (!pi) return { ok: false, error: 'That Pi is no longer in the list.' };
    const go = (title: string, work: (job: Job) => Promise<void>, others: string[] = []) =>
      this.begin(pi.name + ': ' + title, [piId, ...others], false, work);
    try {
      switch (a.kind) {
        case 'doctor': return go('check-up', j => this.asUser(j, piId, 'derbynet-pi doctor 2>&1'));
        case 'logs': {
          const script = unitLog(a.unit);
          return go('log of ' + a.unit, j => this.asRoot(j, piId, script));
        }
        case 'restart-unit': {
          const script = restartUnit(a.unit);
          return go('restart ' + a.unit, j => this.asRoot(j, piId, script));
        }
        case 'restart-browser': return go('restart kiosk browser', j => this.asUser(j, piId, RESTART_BROWSER));
        case 'apply': return go('apply roles', j => this.asRoot(j, piId, 'derbynet-pi apply'));
        case 'reboot': return this.begin(pi.name + ': restart', [piId], false, j => this.restart(j, piId), true);
        case 'shutdown': return this.begin(pi.name + ': shut down', [piId], false, j => this.shutDown(j, piId), true);
        case 'roles': {
          const script = setRoles(a.roles, a.syncPassword), roles = checkRoles(a.roles).join(' ');
          return go('change roles', async j => {
            await this.asRoot(j, piId, script, 'Changing the roles');
            this.say(j, 'Roles are now: ' + (roles || 'none'));
            if (a.reboot) await this.restart(j, piId);
          });
        }
        case 'promote': return go('become the server', j => this.promote(j, piId, a), a.shutDown ? [a.shutDown] : []);
      }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private async promote(job: Job, piId: string, a: Extract<Action, { kind: 'promote' }>): Promise<void> {
    if (a.shutDown) await this.shutDown(job, a.shutDown);
    this.say(job, 'Promoting. This can take a minute…');
    // The old server can go on answering for a few seconds as it shuts down
    for (let tries = a.shutDown ? 4 : 1; ; --tries) {
      try {
        await this.asRoot(job, piId, 'derbynet-pi promote' + (a.force ? ' --force' : ''), 'Promoting');
        break;
      } catch (e) {
        if (tries <= 1) throw e;
        this.say(job, 'Trying again shortly…');
        await new Promise(r => setTimeout(r, 8000));
      }
    }
    if (a.takeTimer) {
      this.say(job, 'Adding the timer role…');
      await this.asRoot(job, piId, ADD_TIMER_ROLE, 'Adding the timer role');
    }
    const started = Date.now(), self = () => this.monitor.view(piId);
    if (!await this.monitor.waitFor(() => (self()?.snapshot?.at ?? 0) > started && self()!.snapshot!.roles.includes('server'), 30_000)) {
      throw new Error('It was promoted, but hasn\'t reported that it\'s the server.');
    }
    this.say(job, self()!.name + ' is now the server.');

    // Have the others found it?
    const addresses = new Set([...self()!.snapshot!.lan, ...self()!.snapshot!.wifi]);
    const waiting = new Map<string, string>();
    for (const p of this.monitor.state().pis) {
      const d = p.snapshot?.derbynet;
      if (p.id === piId || p.link !== 'online' || !p.snapshot || !p.snapshot.roles.some(r => r === 'kiosk' || r === 'timer')) continue;
      if (!d || d.usingServers === null) this.say(job, p.name + ': can\'t tell from here; check its screen.');
      else if (d.pinnedServer) this.say(job, p.name + ': always uses ' + d.pinnedServer + ', so change DERBYNET_SERVER in its derbynet.conf.');
      else waiting.set(p.id, p.name);
    }
    if (waiting.size > 0) this.say(job, 'Waiting for ' + [...waiting.values()].join(', ') + ' to switch to it…');
    await this.monitor.waitFor(() => {
      for (const [id, name] of waiting) {
        const urls = this.monitor.view(id)?.snapshot?.derbynet?.usingServers ?? '';
        const hosts = urls.split(' ').filter(Boolean).map(u => URL.parse(u)?.hostname ?? '');
        if (hosts.length > 0 && hosts.every(h => addresses.has(h))) {
          waiting.delete(id);
          this.say(job, name + ' has switched.');
        }
      }
      return waiting.size === 0;
    }, 150_000);
    if (waiting.size > 0) throw new Error('Not switched yet: ' + [...waiting.values()].join(', ') + '. Restart them if they don\'t.');
    if (a.takeTimer) this.say(job, 'Plug the race timer\'s USB cable into ' + self()!.name + '.');
  }

  /**
   * On every Pi, whatever its roles, so any of them can become the server or a
   * standby later.  A standby reads it for each copy; only the server has a
   * service that needs restarting.
   */
  setSyncPassword(password: string, restart: boolean): Started {
    const pis = this.monitor.state().pis.filter(p => p.link === 'online' && p.snapshot?.installed);
    if (pis.length === 0) return { ok: false, error: 'None of the Pis are online.' };
    let script: string;
    try {
      script = setSyncPassword(password);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    const copied = (p: PiView) => this.monitor.view(p.id)?.snapshot?.derbynet?.dataAsOf ?? 0;
    return this.begin('Set the sync password', pis.map(p => p.id), false, async job => {
      const failed: string[] = [], before = new Map(pis.map(p => [p.id, copied(p)]));
      let serving = false;
      for (const p of pis) {
        const server = p.snapshot!.roles.includes('server');
        try {
          await this.asRoot(job, p.id, script + (server && restart ? '\nderbynet-pi apply' : ''), 'Setting it');
          this.say(job, p.name + ': set' + (!server ? '.' : restart ? ', and its services restarted.' : '. It takes effect when its services restart.'));
          serving ||= server && restart;
        } catch (e) {
          failed.push(p.name);
          this.say(job, p.name + ': ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      if (failed.length > 0) throw new Error('Not set on: ' + failed.join(', ') + '. Copying only works when the server and the standby have the same one.');
      if (!serving) return;

      // Does it work?
      for (const p of pis.filter(p => p.snapshot!.roles.includes('standby'))) {
        if (!p.snapshot!.derbynet) {
          this.say(job, p.name + ': can\'t tell from here whether it\'s copying; run "derbynet-pi status" in its terminal.');
          continue;
        }
        this.say(job, 'Waiting for ' + p.name + ' to copy from the server…');
        if (!await this.monitor.waitFor(() => copied(p) > before.get(p.id)!, 90_000)) {
          throw new Error(p.name + ' hasn\'t copied anything yet. See the log of its derbynet-sync.service.');
        }
        this.say(job, p.name + ' is copying.');
      }
    });
  }

  /**
   * One Pi first, so that a mistyped password doesn't take them all off the
   * network.  If that one can join, the rest go at the same time.
   */
  joinWifi(piIds: string[], wifi: Wifi): Started {
    const pis = updateOrder(this.monitor.state().pis.filter(p => piIds.includes(p.id) && p.link === 'online'));
    if (pis.length === 0) return { ok: false, error: 'Choose at least one Pi that\'s online.' };
    let script: string;
    try {
      script = startJoin(wifi);
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    // One that also has a cable can always say how it went
    const wired = (p: PiView) => p.snapshot!.lan.length > 0;
    const left = [...pis.filter(wired), ...pis.filter(p => !wired(p))];
    return this.begin((pis.length === 1 ? pis[0]!.name + ': join ' : 'Join ') + wifi.ssid, pis.map(p => p.id), false, async job => {
      const failed: string[] = [];
      const one = async (p: PiView): Promise<'joined' | 'refused' | 'failed'> => {
        const result = await this.joinOne(job, p, script, wifi.ssid);
        if (result !== 'joined') failed.push(p.name);
        return result;
      };
      for (let first: PiView | undefined; (first = left.shift());) {
        const result = await one(first);
        if (result === 'joined') break;
        // Otherwise it's something about that Pi, so try with another
        if (result === 'refused' && left.length > 0) {
          throw new Error('The others were left as they were: ' + left.map(p => p.name).join(', ') + '.');
        }
      }
      await Promise.all(left.map(one));
      if (failed.length > 0) throw new Error('Not joined: ' + failed.join(', ') + '.');
    });
  }

  /** refused: it tried, and the network or its password is the likely reason it couldn't. */
  private async joinOne(job: Job, p: PiView, script: string, ssid: string): Promise<'joined' | 'refused' | 'failed'> {
    this.say(job, p.name + ': joining ' + ssid + '…');
    this.monitor.plan(p.id, 'wifi');
    try {
      await this.asRoot(job, p.id, script, 'Joining');
    } catch (e) {
      this.monitor.plan(p.id, null);
      this.say(job, p.name + ': ' + (e instanceof Error ? e.message : String(e)));
      return 'failed';
    }
    let reached = false;
    for (const end = Date.now() + JOIN_MS; Date.now() < end;) {
      await new Promise(r => setTimeout(r, 2000));
      try {
        const { stdout } = await this.withPi(p.id, (c, password) => run(c, AS_ROOT, rootInput(password, JOIN_RESULT), 15_000));
        reached = true;
        const result = readResult(stdout, ssid);
        if (!result) continue;
        this.monitor.plan(p.id, null);
        this.say(job, p.name + ': ' + result.text);
        return result.ok ? 'joined' : 'refused';
      } catch {
        reached = false;   // on its way from one network to the other
      }
    }
    if (reached) {
      this.monitor.plan(p.id, null);
      this.say(job, p.name + ': never said whether it joined. Check which network it\'s on.');
      return 'failed';
    }
    // It would have come back by now if it couldn't join
    this.say(job, p.name + ': has left this network, so it has probably joined. It will show here again once this laptop is on ' + ssid + ' too.');
    return 'joined';
  }

  async checkUpdates(piIds: string[], branch: string): Promise<UpdateCheck[]> {
    return Promise.all(piIds.map(async piId => {
      const result: UpdateCheck = { piId, error: '', branch: '', behind: 0, matters: false, installed: false };
      try {
        const script = checkUpdate(branch.trim());
        const { code, stdout, stderr } = await this.withPi(piId, c => run(c, 'bash -s', script, 60_000));
        const m = /^(\S+) (\d+) (\d+) ([0-9a-f]{40})\s*$/.exec(stdout);
        if (code !== 0 || !m) return { ...result, error: stderr.trim().split('\n').at(-1) || 'Couldn\'t check' };
        const version = this.monitor.view(piId)?.snapshot?.version ?? '';
        return { ...result, branch: m[1]!, behind: Number(m[2]), matters: Number(m[3]) > 0, installed: version.startsWith(m[4]!) };
      } catch (e) {
        return { ...result, error: e instanceof Error ? e.message : String(e) };
      }
    }));
  }

  /** The server last, so the others can finish what they're doing with it. */
  shutDownAll(): Started {
    const pis = this.monitor.state().pis.filter(p => p.link === 'online');
    if (pis.length === 0) return { ok: false, error: 'None of the Pis are online.' };
    const last = pis.filter(p => p.snapshot?.roles.includes('server')), first = pis.filter(p => !last.includes(p));
    return this.begin('Shut down all Pis', pis.map(p => p.id), false, async job => {
      const failed: string[] = [];
      for (const group of [first, last]) {
        await Promise.all(group.map(p => this.shutDown(job, p.id).catch((e: unknown) => {
          failed.push(p.name + ' (' + (e instanceof Error ? e.message : String(e)) + ')');
        })));
      }
      if (failed.length > 0) throw new Error('Still on: ' + failed.join(', '));
    }, true);
  }

  startUpdate(piIds: string[], branch: string, reboot: boolean): Started {
    const pis = updateOrder(this.monitor.state().pis.filter(p => piIds.includes(p.id)));
    if (pis.length === 0) return { ok: false, error: 'Choose at least one Pi.' };
    let command: string;
    try {
      command = update(branch.trim());
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    const title = pis.length === 1 ? pis[0]!.name + ': update' : 'Update ' + pis.length + ' Pis';
    return this.begin(title, pis.map(p => p.id), pis.length > 1, async job => {
      const done: string[] = [];
      for (const p of pis) {
        const left = pis.slice(done.length).map(x => x.name);
        if (job.stop) throw new Error('Stopped. Not updated: ' + left.join(', ') + '.');
        this.say(job, '\n=== ' + p.name + ' (' + (done.length + 1) + ' of ' + pis.length + ') ===');
        try {
          await this.updateOne(job, p, command);
          if (reboot) await this.restart(job, p.id);
        } catch (e) {
          throw new Error((e as Error).message + '\nStopped at ' + p.name + '.'
            + (left.length > 1 ? ' Not updated: ' + left.slice(1).join(', ') + '.' : ''));
        }
        done.push(p.name);
      }
      this.say(job, '\nUpdated: ' + done.join(', ') + '.');
    });
  }

  private async updateOne(job: Job, p: PiView, command: string): Promise<void> {
    let version = '', sent = false, tail = '';
    const code = await this.withPi(p.id, (client, password) => runLive(client, command, {
      pty: true,
      onData: (t, send) => {
        tail = (tail + t).slice(-2000);
        if (!sent && tail.includes(READY_MARK)) { sent = true; send(password + '\n'); }
        version = new RegExp(VERSION_MARK + '([0-9a-f]{40})').exec(tail)?.[1] ?? version;
        this.write(job, t);
      },
    }));
    if (code === null) throw new Error('The connection was lost. The update may have carried on; check the version shown for this Pi, and update it again if it\'s the old one.');
    if (code !== 0 || !version) throw new Error('The update failed.');
    const after = Date.now();
    if (!await this.monitor.waitFor(() => {
      const s = this.monitor.view(p.id)?.snapshot;
      return s !== null && s !== undefined && s.at > after && s.version.startsWith(version);
    }, 60_000)) throw new Error('The update finished, but ' + p.name + ' isn\'t reporting the new version.');
    this.say(job, p.name + ' is now at ' + version.slice(0, 8) + '.');
  }
}
