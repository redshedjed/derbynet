// Simulated Pis in Docker (test/fake-pi), and the real app to point at them.
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';
import electronPath from 'electron';

const here = import.meta.dirname, repo = path.join(here, '..', '..');
const IMAGE = 'pi-manager-fake-pi';
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** pis: {name, port, env}. prefix and subnet keep two tests running at once apart. */
export function fakePis(prefix, subnet, pis) {
  const container = name => prefix + '-' + name;
  const cleanUp = () => {
    for (const p of pis) try { docker('rm', '-f', container(p.name)); } catch {}
    try { docker('network', 'rm', prefix); } catch {}
  };
  return {
    start() {
      cleanUp();
      docker('build', '-q', '-t', IMAGE, '-f', path.join(here, 'fake-pi', 'Dockerfile'), repo);
      docker('network', 'create', '--subnet', subnet, prefix);
      for (const p of pis) {
        // --restart: so that exiting is a reboot.  --dns: nowhere, because Docker would
        // look derbynet.local up on this computer's network and find a real server.
        docker('run', '-d', '--restart', 'always', '--name', container(p.name), '--hostname', p.name, '--network', prefix, '--dns', '127.0.0.1',
          '-p', `127.0.0.1:${p.port}:22`, ...Object.entries(p.env).flatMap(([k, v]) => ['-e', k + '=' + v]), IMAGE);
      }
      for (const p of pis) docker('exec', container(p.name), 'timeout', '60', 'bash', '-c', 'until pgrep -x sshd >/dev/null ; do sleep 0.2 ; done');
    },
    inPi: (name, script) => docker('exec', container(name), 'bash', '-c', script),
    docker: (verb, name) => docker(verb, container(name)),
    cleanUp: () => { if (!process.env.KEEP) cleanUp(); },
  };
}

let failures = 0;
export const check = (ok, what) => { console.log((ok ? '  ok: ' : '  FAILED: ') + what); if (!ok) ++failures; };

export async function until(what, test, ms = 30_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await test(); if (last) return check(true, what); } catch (e) { last = e.message; }
    await new Promise(r => setTimeout(r, 200));
  }
  check(false, what + ' (' + last + ')');
}

export const shots = process.argv[2] ?? mkdtempSync(path.join(os.tmpdir(), 'pim-shots-'));
export const newDataDir = () => mkdtempSync(path.join(os.tmpdir(), 'pim-data-'));

export async function launch(data) {
  // PI_MANAGER_EXE: test a packaged app instead, e.g. release/win-unpacked/DerbyNet Pi Manager.exe
  const exe = process.env.PI_MANAGER_EXE;
  const app = await electron.launch({ executablePath: exe ?? electronPath, args: exe ? [] : [path.join(here, '..')], env: { ...process.env, PI_MANAGER_DATA: data } });
  app.process().stderr.on('data', d => process.env.VERBOSE && process.stderr.write(d));
  const page = await app.firstWindow(), errors = [];
  page.setDefaultTimeout(15_000);
  check(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every(w => w.webContents.isAudioMuted())), 'the app is muted');
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const state = () => page.evaluate(() => window.api.getState());
  return {
    app, page, errors, state,
    shot: name => page.screenshot({ path: path.join(shots, name + '.png') }),
    pi: async name => (await state()).pis.find(p => p.name === name),
    alarms: async () => (await state()).alarms.filter(a => a.cleared === null).map(a => a.title),
  };
}

export function finish() {
  console.log(failures ? failures + ' FAILED' : 'All passed', '- screenshots in', shots);
  process.exit(failures ? 1 : 0);
}
