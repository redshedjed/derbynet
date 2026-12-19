// The terminal and the controls, against simulated Pis in Docker.  As e2e.mjs.
import { check, fakePis, finish, launch, newDataDir, until } from './harness.mjs';

const env = (ROLES, SERIAL, more = {}) => ({ ROLES, SERIAL, MODEL: 'Raspberry Pi 4 Model B Rev 1.5', IPS: 'eth0 auto', ...more });
const PIS = [
  { name: 'c-server', port: 2211, env: env('server', 'b1') },
  { name: 'c-standby', port: 2212, env: env('standby', 'b2') },
  { name: 'c-timer', port: 2213, env: env('timer', 'b3', { TIMER: 1, NOPASS: 1 }) },
  { name: 'c-kiosk', port: 2214, env: env('kiosk', 'b4') },
];
const sim = fakePis('pimc', '172.31.79.0/24', PIS);
const { inPi } = sim;

let a;
try {
  sim.start();
  a = await launch(newDataDir());
  const { page, state, pi, alarms, shot } = a;
  const jobs = [];
  await page.exposeFunction('seenJobs', j => { jobs.splice(0, jobs.length, ...j); });
  await page.evaluate(() => window.api.onJobs(j => window.seenJobs(j)));
  await page.evaluate(() => window.api.setDefaults({ username: 'pi', password: 'raspberry' }));
  for (const p of PIS) {
    const r = await page.evaluate(async host => {
      const form = { host, label: '' }, t = await window.api.test(form);
      return t.ok && t.sudoOk ? await window.api.addPi(form, t) : t;
    }, '127.0.0.1:' + p.port);
    if (!r.ok) throw new Error(p.name + ': ' + JSON.stringify(r));
  }
  await until('four Pis online', async () => { const s = await state(); return s.pis.length === 4 && s.pis.every(p => p.link === 'online'); });

  const details = page.locator('.details');
  const open = async name => { await page.locator('.card', { hasText: name }).click(); await details.getByRole('heading', { name }).waitFor(); };
  const action = async text => { await details.getByRole('button', { name: 'Actions' }).click(); await page.getByRole('menuitem', { name: text }).click(); };
  const job = (title, status) => jobs.findLast(j => j.title.includes(title) && (!status || j.status === status));
  const ended = async (title, status, ms) => {
    await until(title + ': ' + status, () => {
      const j = job(title);
      if (j && j.status !== 'running' && j.status !== status) throw new Error(j.output);
      return j?.status === status;
    }, ms);
    return job(title)?.output ?? '';
  };
  const start = (name, act) => page.evaluate(async ([name, act]) => {
    const p = (await window.api.getState()).pis.find(p => p.name === name);
    return window.api.start(p.id, act);
  }, [name, act]);

  console.log('Terminal');
  await open('c-kiosk');
  await details.getByRole('button', { name: 'Terminal' }).click();
  const rows = page.locator('.xterm-rows');
  await until('a prompt appears', async () => (await rows.innerText()).includes('pi@c-kiosk'));
  await page.keyboard.type('echo hello-$((40+2)) ; stty size\n');
  await until('it runs commands', async () => (await rows.innerText()).includes('hello-42'));
  const size = /\n\s*(\d+) (\d+)\s*\n/.exec((await rows.innerText()).replaceAll('\u00a0', ' '));
  check(size && Number(size[2]) > 80, 'it fills the panel: ' + size?.[0].trim());
  await shot('8-terminal');
  await page.keyboard.type('exit\n');
  await until('leaving is noticed', async () => (await rows.innerText()).includes('Press Enter to reconnect'));
  await page.keyboard.press('Enter');
  await until('Enter reconnects', async () => (await rows.innerText()).split('pi@c-kiosk').length > 2);
  await page.getByRole('button', { name: 'Close c-kiosk' }).click();
  await until('closing the tab ends the login', () => inPi('c-kiosk', 'pgrep -u pi -x bash || echo none') === 'none');

  console.log('Small things');
  await action('Restart kiosk browser');
  await ended('restart kiosk browser', 'done');
  await open('c-timer');
  await details.getByRole('button', { name: 'Restart derbynet-timer.service' }).click();
  await ended('restart derbynet-timer', 'done');
  check(inPi('c-timer', 'cat /fake/calls').includes('restart derbynet-timer.service'), 'the service really was restarted (sudo without a password)');
  await details.getByRole('button', { name: 'Log of derbynet-timer.service' }).click();
  check((await ended('log of derbynet-timer', 'done')).includes('log line for derbynet-timer.service'), 'its log is shown');
  check((await start('c-server', { kind: 'restart-unit', unit: 'x; touch /tmp/bad' })).ok === false, 'a made-up service is refused');
  check((await start('c-server', { kind: 'roles', roles: ['server', '$(reboot)'], syncPassword: '', reboot: false })).ok === false, 'a made-up role is refused');
  check((await start('c-server', { kind: 'roles', roles: ['server'], syncPassword: 'a"$(reboot)', reboot: false })).ok === false, 'an unsafe sync password is refused');

  console.log('Roles');
  await open('c-kiosk');
  await action('Change roles');
  await page.locator('input[name=server]').check();
  await page.getByText('is the server too').waitFor();
  check(true, 'a second server is warned about');
  await shot('9-roles');
  await page.locator('input[name=server]').uncheck();
  await page.locator('input[name=video]').check();
  await page.getByRole('button', { name: 'Change roles', exact: true }).click();
  await ended('change roles', 'done');
  await until('the new role shows', async () => (await pi('c-kiosk')).snapshot.roles.join() === 'kiosk,video');
  await open('c-server');
  await action('Change roles');
  await page.locator('input[name=sync]').fill('New.pass+1');
  await page.getByRole('button', { name: 'Change roles', exact: true }).click();
  await ended('c-server: change roles', 'done');
  const conf = inPi('c-server', 'cat /boot/firmware/derbynet.conf');
  check(conf === '# A comment, kept\nROLES="server"\nSYNC_PASSWORD="New.pass+1"\nSERVER_ALIAS="derby-simulated"', 'derbynet.conf is as it should be');

  console.log('Updating');
  const before = (await pi('c-server')).snapshot.version;
  for (const p of PIS) inPi(p.name, 'cd /srv/work && echo new > website/new && git add -A && GIT_AUTHOR_DATE="2026-01-02T00:00:00Z" GIT_COMMITTER_DATE="2026-01-02T00:00:00Z" git commit -qm "New version" && git push -q origin master');
  inPi('c-kiosk', 'echo changed >> /home/pi/derbynet/website/index.php');
  await open('c-kiosk');
  await action('Update DerbyNet');
  await page.getByRole('button', { name: 'Update c-kiosk' }).click();
  check((await ended('c-kiosk: update', 'failed')).includes('website/index.php'), 'files changed by hand are left alone, and named');
  inPi('c-kiosk', 'cd /home/pi/derbynet && su pi -c "git checkout website/index.php"');
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('menuitem', { name: 'Update DerbyNet on the Pis' }).click();
  await shot('10-update');
  await page.getByRole('button', { name: 'Update 4 Pis' }).click();
  await until('another job on those Pis has to wait', async () => /Still busy/.test((await start('c-timer', { kind: 'reboot' })).error ?? ''), 5000);
  await until('a Pi being restarted says so', async () => (await state()).pis.some(p => p.planned === 'restart'), 60_000);
  await shot('11-updating');
  const out = await ended('Update 4 Pis', 'done', 240_000);
  const order = [...out.matchAll(/=== (\S+) \(/g)].map(m => m[1]);
  check(order.length === 4 && order.at(-2) === 'c-standby' && order.at(-1) === 'c-server', 'standby then server go last: ' + order.join(', '));
  check((await state()).pis.every(p => p.snapshot.version !== before && p.link === 'online'), 'all have the new version');
  check(out.includes('progress 100%') && !out.includes('progress 10%'), 'progress bars come out as plain text');
  check(!/raspberry/.test(JSON.stringify(jobs)), 'no password in any output');
  check(!(await state()).alarms.some(x => /Offline|No server/.test(x.title)), 'planned restarts raised no alarm');

  console.log('Taking over from a running server');
  await open('c-standby');
  await action('Make this the server');
  await page.locator('input[name=timer]').waitFor();
  await shot('12-promote');
  await page.getByRole('button', { name: 'Shut down c-server and switch' }).click();
  const promoted = await ended('become the server', 'done', 240_000);
  check(/c-timer has switched/.test(promoted) && /c-kiosk has switched/.test(promoted), 'the timer and kiosk followed it');
  await until('it is the server', async () => (await pi('c-standby')).snapshot.roles.join() === 'server');
  check((await pi('c-server')).planned === 'shutdown', 'the old one shows as shut down');
  check(!(await alarms()).includes('Offline'), '... without an alarm');
  await shot('13-promoted');

  console.log('The old server comes back');
  inPi('c-server', 'rm /fake/off');
  sim.docker('restart', 'c-server');
  await until('two servers are noticed', async () => (await alarms()).includes('Two servers'));
  await start('c-server', { kind: 'roles', roles: ['standby'], syncPassword: '', reboot: false });
  await until('... and put right by changing its role', async () => !(await alarms()).includes('Two servers'));

  console.log('A login without sudo');
  await page.evaluate(async () => {
    const p = (await window.api.getState()).pis.find(p => p.name === 'c-kiosk');
    await window.api.editPi(p.id, { host: p.host, label: '', login: { username: 'bob', password: 'bobs-own' } });
  });
  await until('it can still be watched', async () => (await pi('c-kiosk')).link === 'online');
  await start('c-kiosk', { kind: 'reboot' });
  check((await ended('c-kiosk: restart', 'failed')).includes('can\'t use sudo'), 'it can\'t restart the Pi, and says why');
  check((await pi('c-kiosk')).planned === null, 'alarms for it are back on');
  check(a.errors.length === 0, 'no errors in the window' + (a.errors.length ? ': ' + a.errors.join(' | ') : ''));
} catch (e) {
  check(false, String(e.stack ?? e));
  await a?.shot('failed').catch(() => {});
} finally {
  await a?.app.close().catch(() => {});
  sim.cleanUp();
}
finish();
