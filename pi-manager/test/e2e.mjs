// Drives the real app against simulated Pis in Docker.  Needs Docker, and a
// build (npm run build).  Screenshots go to the directory given as an argument.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { check, fakePis, finish, launch, newDataDir, until } from './harness.mjs';

const data = newDataDir();
const PIS = [
  { name: 'derby-server', port: 2201, env: { ROLES: 'server timer', TIMER: 1, MODEL: 'Raspberry Pi 5 Model B Rev 1.0', SERIAL: 'a1', IPS: 'eth0 10.0.0.10,eth1 auto,wlan0 10.0.0.52' } },
  { name: 'derby-standby', port: 2202, env: { ROLES: 'standby', MODEL: 'Raspberry Pi 4 Model B Rev 1.5', SERIAL: 'a2', IPS: 'eth0 10.0.0.11' } },
  { name: 'derby-kiosk1', port: 2203, env: { ROLES: 'kiosk', MODEL: 'Raspberry Pi 4 Model B Rev 1.4', SERIAL: 'a3', IPS: 'wlan0 10.0.0.61' } },
  { name: 'derby-kiosk2', port: 2204, env: { ROLES: 'kiosk video', MODEL: 'Raspberry Pi 5 Model B Rev 1.0', SERIAL: 'a4', IPS: 'wlan0 10.0.0.62' } },
  { name: 'derby-old', port: 2205, env: { ROLES: 'kiosk', OLD: 1, MODEL: 'Raspberry Pi 3 Model B Plus Rev 1.3', SERIAL: 'a5', IPS: 'wlan0 10.0.0.63' } },
];
const sim = fakePis('pim', '172.31.77.0/24', PIS);
const { inPi } = sim;

let app;
try {
  sim.start();
  let w = await launch(data);
  app = w.app;
  const { page, errors, shot, state, pi, alarms } = w;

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
  const old = await pi('derby-old');
  check(old.snapshot.roles.length > 0 && old.snapshot.derbynet === null && old.problems.length === 0, 'an older Pi is still watched, without a warning');
  await page.locator('.card', { hasText: 'derby-old' }).click();
  await until('... and its details say they are limited', () => page.getByText('Limited detail').isVisible());
  await shot('4b-limited');
  await page.getByRole('button', { name: 'Close details' }).click();
  check(!/raspberry|bobs-own|hunter2/.test(JSON.stringify(await state())), 'no password reaches the window');
  check(!/"raspberry"|bobs-own/.test(readFileSync(path.join(data, 'pi-manager.json'), 'utf8')), 'no readable password in the settings file');
  const card = name => page.locator('.card', { hasText: name });
  await until('the kiosks\' screens are shown', async () => await page.locator('.card .thumb').count() === 2, 60_000);
  check(/Host\s+derby-server/.test(await card('derby-server').innerText()) && (await card('derby-server').innerText()).includes('Up Time'), 'cards have the host name and Up Time');
  await until('all are healthy', async () => (await alarms()).length === 0, 60_000);
  await shot('4-dashboard');
  await card('derby-kiosk1').click();
  await until('hardware in plain terms', async () => {
    const t = await page.locator('.details').innerText();
    return /CPU load\s+\d+%/.test(t) && /Memory\s+[\d.]+ GB of [\d.]+ GB used \(\d+%\)/.test(t) && /SD card\s+[\d.]+ GB used, [\d.]+ GB available \(\d+% used\)/.test(t) && /Up Time/.test(t);
  });
  await shot('4c-details');
  check(await card('derby-kiosk1').locator('[aria-current]').count() === 1 && await page.locator('.card.selected').count() === 1, 'the open one is highlighted, and only it');
  await page.locator('.details header').getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('dialog').getByText('Display name').waitFor();
  check(true, 'Edit is beside the name');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Close details' }).click();
  check(await page.locator('.card.selected').count() === 0, 'closed, nothing is highlighted');
  const preRace = async () => { await page.getByRole('button', { name: 'Manage' }).click(); await page.getByRole('menuitem', { name: 'Pre-race check' }).click(); };
  await preRace();
  await page.getByText('Ready to race, with').waitFor();
  const found = await page.getByRole('dialog').innerText();
  check(/original passwords/.test(found) && /RaceCrew, Administrator\./.test(found), 'the pre-race check notices published passwords still in use');
  await shot('4d-check');
  await page.keyboard.press('Escape');

  console.log('Trouble');
  inPi('derby-kiosk1', 'echo 83.2 > /fake/temp');
  inPi('derby-kiosk2', 'echo 0x50005 > /fake/throttled');
  inPi('derby-server', 'rm -r /dev/serial ; echo failed > /fake/units/derbynet-timer.service');
  inPi('derby-standby', 'touch /fake/nosync ; sleep 6 ; echo $(($(date +%s) - 400)) > /var/lib/derbynet-pi/synced-export-time');
  for (const t of ['Too hot: 83°C', 'Low voltage', 'Race timer not plugged in', 'Race timer program stopped', 'Standby copy out of date']) {
    await until(t, async () => (await alarms()).includes(t));
  }
  await preRace();
  check(/to fix before racing[^]*isn't plugged in[^]*Low voltage now/.test(await page.getByRole('dialog').innerText()) || /to fix before racing[^]*timer program isn't running/.test(await page.getByRole('dialog').innerText()), 'the pre-race check finds the trouble');
  await shot('5b-check');
  await page.keyboard.press('Escape');
  await page.locator('.card', { hasText: 'derby-server' }).click();
  await shot('5-trouble');
  check(await page.locator('.banner').count() === 0, 'no banner over the cards: the alarms are on the button');
  check((await pi('derby-server')).problems.find(p => p.title === 'Race timer not plugged in')?.severity === 'warning', 'no timer is a warning');
  await page.locator('nav .alarm').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Acknowledge all' }).click();
  await page.keyboard.press('Escape');
  await until('acknowledging quiets them', async () => (await state()).alarms.every(a => a.cleared !== null || a.acknowledged));
  console.log('One alarm per issue');
  await page.evaluate(() => {
    window.beeps = 0;
    const Real = window.AudioContext;
    window.AudioContext = class extends Real { constructor() { super(); ++window.beeps; } };
  });
  const beeps = () => page.evaluate(() => window.beeps);
  const low = async () => (await pi('derby-kiosk2')).problems.some(p => p.title === 'Low voltage');
  for (let i = 0; i < 2; ++i) {
    inPi('derby-kiosk2', 'echo 0x50000 > /fake/throttled');
    await until('the voltage recovers', async () => !await low());
    inPi('derby-kiosk2', 'echo 0x50005 > /fake/throttled');
    await until('... and drops again', low);
  }
  check((await state()).alarms.filter(a => a.title === 'Low voltage').length === 1, 'still one alarm in the list');
  check((await state()).alarms.find(a => a.title === 'Low voltage').acknowledged, 'still acknowledged');
  check(await beeps() === 0, 'no more beeps for it');
  inPi('derby-old', 'echo 0x50005 > /fake/throttled');
  await until('a new issue beeps', async () => await beeps() === 1);
  await new Promise(r => setTimeout(r, 12_000));
  check(await beeps() === 1, '... once, though nobody acknowledged it');
  inPi('derby-old', 'echo 0x0 > /fake/throttled');
  inPi('derby-kiosk1', 'echo 50 > /fake/temp');
  await until('the heat alarm clears', async () => !(await alarms()).some(t => t.startsWith('Too hot')));

  console.log('Losing Pis');
  sim.docker('pause', 'derby-server');       // hung or unplugged: nothing answers, nothing closes
  await until('a Pi that goes silent raises Offline', async () => (await pi('derby-server')).problems.some(p => p.title === 'Offline'), 75_000);
  await until('... and No server', async () => (await alarms()).includes('No server'));
  await shot('6-offline');
  // Clicked where a person would, not where the test tool thinks the button is
  const clickOn = async (where, what) => {
    const box = await where.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.locator('.details').getByRole('heading', { name: what }).waitFor({ timeout: 3000 });
    await page.getByRole('button', { name: 'Close details' }).click();
  };
  await clickOn(card('derby-server').locator('.net dd').first(), 'derby-server');
  await clickOn(card('derby-server').locator('.stats'), 'derby-server');
  check(true, 'an offline card opens from its faded parts');
  sim.docker('pause', 'derby-old');
  await until('an offline kiosk', async () => (await pi('derby-old')).link !== 'online', 75_000);
  await clickOn(card('derby-old').locator('.thumb'), 'derby-old');
  check(true, '... and from its old screen picture');
  sim.docker('unpause', 'derby-old');
  sim.docker('unpause', 'derby-server');
  await until('it comes back by itself', async () => (await pi('derby-server')).link === 'online');
  inPi('derby-standby', `sed -i 's/standby/server/' /boot/firmware/derbynet.conf && derbynet-pi apply`);
  await until('two servers are noticed', async () => (await alarms()).includes('Two servers'));

  inPi('derby-kiosk1', 'rm /etc/ssh/ssh_host_* ; ssh-keygen -A ; kill -HUP 1 ; pkill -f "sshd(-session)?: pi"');
  await until('a changed identity is refused', async () => (await pi('derby-kiosk1')).link === 'identity-changed');
  await page.locator('.card', { hasText: 'derby-kiosk1' }).click();
  await page.getByRole('button', { name: 'accept it' }).click();
  await until('... until accepted', async () => (await pi('derby-kiosk1')).link === 'online');

  await page.getByRole('button', { name: /critical|warning/ }).first().click();
  await shot('7-alarms');
  await page.keyboard.press('Escape');

  console.log('Restarting the app');
  await app.close();
  w = await launch(data);
  app = w.app;
  await until('the Pis and logins were saved', async () => {
    const s = await w.state();
    return s.pis.length === 5 && s.pis.every(p => p.link === 'online');
  });
  check(errors.length === 0, 'no errors in the window' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) {
  check(false, String(e.stack ?? e));
} finally {
  await app?.close().catch(() => {});
  sim.cleanUp();
}
finish();
