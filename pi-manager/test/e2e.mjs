// Drives the real app against simulated Pis in Docker.  Needs Docker, and a
// build (npm run build).  Screenshots go to the directory given as an argument.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron } from 'playwright-core';
import electronPath from 'electron';

const here = import.meta.dirname, repo = path.join(here, '..', '..');
const shots = process.argv[2] ?? mkdtempSync(path.join(os.tmpdir(), 'pim-shots-'));
const data = mkdtempSync(path.join(os.tmpdir(), 'pim-data-'));
const docker = (...a) => execFileSync('docker', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const IMAGE = 'pi-manager-fake-pi', NET = 'pi-manager-test';
const PIS = [
  { name: 'derby-server', port: 2201, env: { ROLES: 'server timer', TIMER: 1, MODEL: 'Raspberry Pi 5 Model B Rev 1.0', SERIAL: 'a1', IPS: 'eth0 10.0.0.10,wlan0 10.0.0.52' } },
  { name: 'derby-standby', port: 2202, env: { ROLES: 'standby', MODEL: 'Raspberry Pi 4 Model B Rev 1.5', SERIAL: 'a2', IPS: 'eth0 10.0.0.11' } },
  { name: 'derby-kiosk1', port: 2203, env: { ROLES: 'kiosk', MODEL: 'Raspberry Pi 4 Model B Rev 1.4', SERIAL: 'a3', IPS: 'wlan0 10.0.0.61' } },
  { name: 'derby-kiosk2', port: 2204, env: { ROLES: 'kiosk video', MODEL: 'Raspberry Pi 5 Model B Rev 1.0', SERIAL: 'a4', IPS: 'wlan0 10.0.0.62' } },
  { name: 'derby-old', port: 2205, env: { ROLES: 'kiosk', OLD: 1, MODEL: 'Raspberry Pi 3 Model B Plus Rev 1.3', SERIAL: 'a5', IPS: 'wlan0 10.0.0.63' } },
];
const container = p => 'pim-' + p.name;
const inPi = (name, script) => docker('exec', 'pim-' + name, 'bash', '-c', script);
const cleanUp = () => {
  for (const p of PIS) try { docker('rm', '-f', container(p)); } catch {}
  try { docker('network', 'rm', NET); } catch {}
};

let failures = 0;
const check = (ok, what) => { console.log((ok ? '  ok: ' : '  FAILED: ') + what); if (!ok) ++failures; };
async function until(what, test, ms = 30_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await test(); if (last) return check(true, what); } catch (e) { last = e.message; }
    await new Promise(r => setTimeout(r, 200));
  }
  check(false, what + ' (' + last + ')');
}

let app;
try {
  cleanUp();
  docker('build', '-q', '-t', IMAGE, '-f', path.join(here, 'fake-pi', 'Dockerfile'), repo);
  docker('network', 'create', '--subnet', '172.31.77.0/24', NET);
  for (const p of PIS) {
    docker('run', '-d', '--name', container(p), '--hostname', p.name, '--network', NET, '-p', `127.0.0.1:${p.port}:22`,
      ...Object.entries(p.env).flatMap(([k, v]) => ['-e', k + '=' + v]), IMAGE);
  }
  app = await electron.launch({ executablePath: electronPath, args: [path.join(here, '..')], env: { ...process.env, PI_MANAGER_DATA: data } });
  app.process().stderr.on('data', d => process.env.VERBOSE && process.stderr.write(d));
  const page = await app.firstWindow();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  const shot = name => page.screenshot({ path: path.join(shots, name + '.png') });
  const state = () => page.evaluate(() => window.api.getState());
  const pi = async name => (await state()).pis.find(p => p.name === name);
  const alarms = async () => (await state()).alarms.filter(a => a.cleared === null).map(a => a.title);

  console.log('First run');
  await page.getByText('No Pis yet').waitFor();
  await shot('1-empty');
  await page.getByRole('button', { name: 'Set the default login' }).click();
  await page.locator('input[name=username]').fill('pi');
  await page.locator('input[name=password]').fill('raspberry');
  await shot('2-settings');
  await page.getByRole('button', { name: 'Save' }).click();

  console.log('Adding Pis');
  for (const p of PIS) {
    await page.getByRole('button', { name: 'Add a Pi' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[name=host]').fill('127.0.0.1:' + p.port);
    if (p.name === 'derby-kiosk2') {
      await dialog.locator('input[name=own]').check();
      await dialog.locator('input[name=username]').fill('bob');
      await dialog.locator('input[name=password]').fill('wrong');
      await dialog.getByRole('button', { name: 'Test connection' }).click();
      await dialog.getByText('didn\'t accept the user name').waitFor();
      check(true, 'a wrong password is refused when adding');
      await dialog.locator('input[name=password]').fill('bobs-own');
      await dialog.getByRole('button', { name: 'Test connection' }).click();
      await dialog.getByText('can be watched but not managed').waitFor();
      check(true, 'a login without sudo is pointed out');
      await shot('3-add');
    }
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  await page.getByRole('button', { name: 'Add a Pi' }).click();
  await page.locator('input[name=host]').fill('localhost:2201');
  await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByText('already in the list').waitFor();
  check(true, 'the same Pi can\'t be added twice');
  await page.keyboard.press('Escape');

  await until('all five come online', async () => (await state()).pis.every(p => p.link === 'online'));
  const server = await pi('derby-server');
  check(server.snapshot.model.startsWith('Raspberry Pi 5') && server.snapshot.lan[0] === '10.0.0.10' && server.snapshot.wifi[0] === '10.0.0.52', 'model and both addresses');
  check(server.snapshot.roles.join() === 'server,timer' && server.snapshot.units.length >= 6, 'roles and services: ' + server.snapshot.units.map(u => u.unit).join(' '));
  check(server.problems.length === 0, 'a healthy Pi has no problems');
  check((await pi('derby-kiosk2')).ownLogin, 'one Pi has its own login');
  check((await pi('derby-old')).problems.map(p => p.title).join() === 'Needs a DerbyNet update', 'an older Pi is still watched');
  check(!/raspberry|bobs-own|hunter2/.test(JSON.stringify(await state())), 'no password reaches the window');
  check(!/"raspberry"|bobs-own/.test(readFileSync(path.join(data, 'pi-manager.json'), 'utf8')), 'no readable password in the settings file');
  await shot('4-dashboard');

  console.log('Trouble');
  inPi('derby-kiosk1', 'echo 83.2 > /fake/temp');
  inPi('derby-kiosk2', 'echo 0x50005 > /fake/throttled');
  inPi('derby-server', 'rm -r /dev/serial ; echo failed > /fake/units/derbynet-timer.service');
  inPi('derby-standby', 'touch /fake/nosync ; sleep 6 ; echo $(($(date +%s) - 400)) > /var/lib/derbynet-pi/synced-export-time');
  for (const t of ['Too hot: 83°C', 'Low voltage', 'Race timer not plugged in', 'Race timer program stopped', 'Standby copy out of date']) {
    await until(t, async () => (await alarms()).includes(t));
  }
  await page.locator('.card', { hasText: 'derby-server' }).click();
  await shot('5-trouble');
  await page.getByRole('button', { name: 'Acknowledge all' }).click();
  await until('acknowledging quiets them', async () => (await state()).alarms.every(a => a.cleared !== null || a.acknowledged));
  inPi('derby-kiosk1', 'echo 50 > /fake/temp');
  await until('the heat alarm clears', async () => !(await alarms()).some(t => t.startsWith('Too hot')));

  console.log('Losing Pis');
  docker('pause', container(PIS[0]));       // hung or unplugged: nothing answers, nothing closes
  await until('a Pi that goes silent raises Offline', async () => (await pi('derby-server')).problems.some(p => p.title === 'Offline'), 75_000);
  await until('... and No server', async () => (await alarms()).includes('No server'));
  await shot('6-offline');
  docker('unpause', container(PIS[0]));
  await until('it comes back by itself', async () => (await pi('derby-server')).link === 'online');
  inPi('derby-standby', `sed -i 's/standby/server/' /boot/firmware/derbynet.conf && derbynet-pi apply`);
  await until('two servers are noticed', async () => (await alarms()).includes('Two servers'));

  inPi('derby-kiosk1', 'rm /etc/ssh/ssh_host_* ; ssh-keygen -A ; kill -HUP 1 ; pkill -f "sshd: pi"');
  await until('a changed identity is refused', async () => (await pi('derby-kiosk1')).link === 'identity-changed');
  await page.locator('.card', { hasText: 'derby-kiosk1' }).click();
  await page.getByRole('button', { name: 'accept it' }).click();
  await until('... until accepted', async () => (await pi('derby-kiosk1')).link === 'online');

  await page.getByRole('button', { name: /critical|warning/ }).first().click();
  await shot('7-alarms');
  await page.keyboard.press('Escape');

  console.log('Restarting the app');
  await app.close();
  app = await electron.launch({ executablePath: electronPath, args: [path.join(here, '..')], env: { ...process.env, PI_MANAGER_DATA: data } });
  const again = await app.firstWindow();
  await until('the Pis and logins were saved', async () => {
    const s = await again.evaluate(() => window.api.getState());
    return s.pis.length === 5 && s.pis.every(p => p.link === 'online');
  });
  check(errors.length === 0, 'no errors in the window' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) {
  check(false, String(e.stack ?? e));
} finally {
  await app?.close().catch(() => {});
  if (!process.env.KEEP) cleanUp();
}
console.log(failures ? failures + ' FAILED' : 'All passed', '- screenshots in', shots);
process.exit(failures ? 1 : 0);
