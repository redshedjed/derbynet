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

  console.log('The panel');
  await details.getByRole('button', { name: 'Terminal' }).click();
  await until('a prompt appears', async () => (await rows.innerText()).includes('pi@c-kiosk'));
  await page.getByRole('button', { name: 'Minimize the panel' }).click();
  const dock = page.locator('.dock');
  check((await dock.boundingBox()).height < 60 && !await rows.isVisible(), 'minimized to a bar');
  await page.getByRole('button', { name: 'Show the panel' }).click();
  check(await rows.isVisible() && (await rows.innerText()).includes('pi@c-kiosk'), 'shown again, still logged in');
  await page.getByRole('button', { name: 'Make the panel bigger' }).click();
  const covered = await page.evaluate(() => {
    const d = document.querySelector('.dock').getBoundingClientRect(), nav = document.querySelector('nav').getBoundingClientRect(), under = [];
    for (let x = d.left + 5; x < d.right; x += 20) for (let y = d.top + 3; y < d.bottom; y += 10) {
      if (!document.elementFromPoint(x, y)?.closest('.dock')) under.push([x, y]);
    }
    return { under: under.length, gap: Math.round(d.top - nav.bottom), bottom: Math.round(innerHeight - d.bottom) };
  });
  check(covered.under === 0, 'nothing shows over the big panel');
  check(Math.abs(covered.gap) <= 1 && covered.bottom === 0, 'the big panel fills the window below the top bar ' + JSON.stringify(covered));
  check(!await page.locator('.grid').isVisible() && !await details.isVisible(), '... so no cards or details show');
  await shot('14-big-panel');
  await page.getByRole('button', { name: 'Make the panel smaller' }).click();
  check(await details.isVisible(), 'smaller again, the details are back');

  const splitter = page.getByRole('separator', { name: 'Resize the panel' });
  const drag = async y => {
    const s = await splitter.boundingBox();
    await page.mouse.move(s.x + 200, s.y + s.height / 2);
    await page.mouse.down();
    await page.mouse.move(s.x + 220, y, { steps: 6 });
    await page.mouse.up();
  };
  const win = await page.evaluate(() => innerHeight);
  await drag(win - 200);
  let h = (await dock.boundingBox()).height;
  check(Math.abs(h - 200) <= 3, 'dragging the line sets the panel\'s height: ' + Math.round(h));
  await until('the terminal fits the new size', async () => (await rows.boundingBox()).height <= h);
  await drag(-50);
  const navBottom = await page.evaluate(() => document.querySelector('nav').getBoundingClientRect().bottom);
  h = (await dock.boundingBox()).height;
  check(Math.abs(h - (win - navBottom)) <= 2, 'it can\'t be dragged over the top bar: ' + Math.round(h));
  await drag(win - 10);
  check((await dock.boundingBox()).height >= 119, 'nor smaller than a strip');
  await splitter.focus();
  const was = (await dock.boundingBox()).height;
  await page.keyboard.press('ArrowUp');
  check(Math.abs((await dock.boundingBox()).height - was - 30) <= 1, 'the arrow keys move the line too');
  await drag(220);
  const kept = await page.evaluate(() => Number(localStorage.getItem('dock-height')));
  check(Math.abs(kept - (await dock.boundingBox()).height) <= 1, 'the height is kept for next time: ' + kept);

  await details.getByRole('button', { name: 'Actions' }).click();
  const menu = await page.getByRole('menu').boundingBox();
  check(menu.width < 300, 'the menu is narrow: ' + Math.round(menu.width));
  check(await page.evaluate(() => document.querySelector('nav').getBoundingClientRect().top) === 0, 'the top of the window is in place');
  check(menu.y >= 0 && menu.y + menu.height <= win && menu.x + menu.width < await page.evaluate(() => innerWidth) - 5, 'the menu still fits in the window');
  check(await page.getByRole('menuitem').evaluateAll(all => all.every(m => { const r = m.getBoundingClientRect(); return m.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })), '... in front of the panel');
  await shot('15-menu');
  await page.keyboard.press('Escape');
  await page.evaluate(() => localStorage.removeItem('dock-height'));
  await page.getByRole('button', { name: 'Close c-kiosk' }).click();

  console.log('Its screen');
  const pic = page.locator('.card', { hasText: 'c-kiosk' }).locator('.thumb');
  await until('a small picture is on its card', () => pic.isVisible(), 60_000);
  await details.getByRole('button', { name: 'Close details' }).click();
  const at = await pic.boundingBox();   // (It passes clicks to the card, so click where it is)
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await details.getByRole('heading', { name: 'c-kiosk' }).waitFor();
  const screen = page.locator('dialog.screen');
  check(!await screen.isVisible(), 'clicking the card\'s picture opens the details, not the live view');
  await details.locator('.thumb').click();
  await until('the bigger picture in the details opens the live view', async () => (await screen.getByRole('status').innerText()) === 'Live');
  const listening = () => inPi('c-kiosk', "ss -ltnH | awk '{print $4}' | grep -v -e ':22$' -e '^127\\.' -e ':80$' || true");
  check(listening() === '', 'nothing more is listening on the network ' + listening());
  await page.keyboard.press('Shift+KeyT');
  await page.keyboard.type('yped from here\n');
  await until('typing reaches it', () => inPi('c-kiosk', 'cat /tmp/typed') === 'Typed from here');
  const drawn = () => page.evaluate(() => {
    const c = document.querySelector('.vnc canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    return new Set(new Uint32Array(d.buffer)).size;
  });
  await until('its picture is drawn', async () => await drawn() > 3);
  await shot('20-screen');
  await screen.getByLabel('View only').check();
  await screen.locator('canvas').first().click();
  await page.keyboard.type('not this\n');
  await new Promise(r => setTimeout(r, 1500));
  check(inPi('c-kiosk', 'cat /tmp/typed') === 'Typed from here', 'View only keeps hands off');
  await screen.getByRole('button', { name: 'Close the screen' }).click();
  await until('closing it stops the Pi sharing it', () => inPi('c-kiosk', 'pgrep -x wayvnc ; ls /run/user/1000 | grep pi-manager || true') === '');
  inPi('c-kiosk', 'mv /usr/bin/wayvnc /usr/bin/wayvnc.off');
  await details.getByRole('button', { name: 'Screen', exact: true }).click();
  await until('without VNC, pictures instead', async () => (await screen.getByRole('status').innerText()) === 'Pictures only' && await screen.locator('.screen-body img').isVisible());
  await shot('21-stills');
  inPi('c-kiosk', 'mv /usr/bin/wayvnc.off /usr/bin/wayvnc');
  await page.keyboard.press('Escape');
  await until('Escape closes it', async () => await screen.count() === 0);
  check(await details.isVisible(), '... and only it');

  console.log('Settings file');
  await open('c-timer');
  for (const [name, why] of [['c-timer', 'without a sudo password'], ['c-kiosk', 'with one']]) {
    await open(name);
    await action('Edit the settings file');
    await until('nano opens ' + why, async () => /GNU nano[^]*derbynet.conf[^]*A comment, kept/.test((await rows.innerText()).replaceAll('\u00a0', ' ')));
    if (name === 'c-kiosk') await shot('16-nano');
    check(!(await rows.innerText()).includes('raspberry'), 'no password on the screen');
    if (name === 'c-timer') {
      await page.keyboard.press('Control+x');
      await until('leaving without changes', async () => (await rows.innerText()).replaceAll('\u00a0', ' ').includes('No changes were saved'));
    } else {
      await page.keyboard.type('# Edited\n');
      await page.keyboard.press('Control+o');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Control+x');
      await until('it offers to apply', async () => (await rows.innerText()).replaceAll('\u00a0', ' ').includes('Apply it now?'));
      check(inPi(name, 'head -n 1 /boot/firmware/derbynet.conf') === '# Edited', 'the change was saved');
      await page.keyboard.type('y\n');
      await until('applied', async () => (await rows.innerText()).replaceAll('\u00a0', ' ').includes('Applied.'));
      inPi(name, "sed -i '1d' /boot/firmware/derbynet.conf");
    }
    await page.getByRole('button', { name: 'Close ' + name + ': settings file' }).click();
  }

  console.log('Sync password');
  for (const p of PIS) inPi(p.name, `sed -i 's/^SYNC_PASSWORD=.*/SYNC_PASSWORD=""/' /boot/firmware/derbynet.conf`);
  inPi('c-server', 'derbynet-pi apply ; : > /fake/calls');
  await until('the standby is warned about', async () => (await alarms()).includes('Standby can\'t copy'));
  await shot('17-sync-warning');
  check(await page.locator('.banner').count() === 0, 'no banner for it: it\'s on the alarm button');
  await page.locator('.alarm').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Set the sync password' }).click();
  await page.getByRole('heading', { name: 'Set the sync password' }).waitFor();
  check(true, 'the alarm list links to it');
  await page.keyboard.press('Escape');
  await open('c-standby');
  await details.locator('.problem').getByRole('button', { name: 'Set the sync password' }).click();
  await page.locator('input[name=sync]').fill('bad "one"');
  await page.getByRole('button', { name: 'Set on 4 Pis' }).click();
  await page.getByText('A sync password needs').waitFor();
  check(true, '... and the standby\'s details; a bad password is refused');
  await page.locator('input[name=sync]').fill('Derby+2026');
  await shot('18-sync');
  await page.getByRole('button', { name: 'Set on 4 Pis' }).click();
  check((await ended('Set the sync password', 'done', 120_000)).includes('c-standby is copying'), 'the standby is seen to copy');
  check(PIS.every(p => inPi(p.name, 'grep -c \'^SYNC_PASSWORD="Derby+2026"$\' /boot/firmware/derbynet.conf') === '1'), 'it\'s in every Pi\'s file');
  check(inPi('c-server', 'cat /etc/derbynet-rsyncd.secrets').includes('Derby+2026'), 'the server is using it');
  check(inPi('c-server', 'cat /fake/calls').includes('rsync'), 'its copying service was restarted');
  check(!/Derby\+2026/.test(JSON.stringify(jobs)), 'it isn\'t in any output');
  await until('the warning is gone', async () => !(await alarms()).includes('Standby can\'t copy'));

  console.log('Joining Wi-Fi');
  const joining = async () => { await page.getByRole('button', { name: 'Manage' }).click(); await page.getByRole('menuitem', { name: 'Join a Wi-Fi network' }).click(); };
  // Forgetting the jobs so far, since these have the same titles
  const join = async on => { jobs.length = 0; await dialog.getByRole('button', { name: 'Join on ' + on }).click(); };
  const dialog = page.getByRole('dialog'), tick = name => dialog.getByLabel(name);
  const saved = name => inPi(name, 'cat /etc/NetworkManager/system-connections/* 2>/dev/null || true');
  const active = name => inPi(name, 'cat /fake/nm-active 2>/dev/null || true');
  await joining();
  check(await dialog.getByRole('button', { name: 'Join on 4 Pis' }).isVisible(), 'all are chosen to begin with');
  await tick('All Pis').uncheck();
  check(await dialog.getByRole('button', { name: 'Join on 0 Pis' }).isDisabled(), '... none at one click');
  await tick('All Pis').check();
  await tick('c-standby').uncheck();
  check(await tick('All Pis').evaluate(e => e.indeterminate), '... or some');
  await page.locator('input[name=ssid]').fill("Pack 7's Derby");
  await page.locator('input[name=wifi-password]').fill('short');
  await join('3 Pis');
  await page.getByText('A Wi-Fi password has').waitFor();
  check(true, 'a password that can\'t be right is refused');
  await page.locator('input[name=wifi-password]').fill('mistyped-1');
  await shot('23-wifi');
  await join('3 Pis');
  await until('it says it\'s joining', async () => (await state()).pis.some(p => p.planned === 'wifi'), 10_000);
  const refused = await ended("Join Pack 7's Derby", 'failed', 60_000);
  check(/the password was refused/.test(refused) && /others were left as they were: \S+, \S+\./.test(refused), 'a wrong password is tried on one Pi only');
  const tried = refused.match(/^(\S+): joining/m)[1];
  check(active(tried) === 'old-network' && saved(tried) === '', 'it went back, and the network is forgotten');
  check((await state()).pis.every(p => p.planned === null), 'nothing is left marked as joining');
  inPi('c-timer', 'touch /fake/nowifi');
  await joining();
  await page.locator('input[name=ssid]').fill("Pack 7's Derby");
  await page.locator('input[name=wifi-password]').fill('Pine wood\\1');
  await tick('c-standby').uncheck();
  await join('3 Pis');
  const joinedOut = await ended("Join Pack 7's Derby", 'failed', 60_000);
  check(/It has no Wi-Fi/.test(joinedOut), 'a Pi without Wi-Fi says so');
  check(/c-kiosk: joined Pack 7's Derby, at 10.0.0.77/.test(joinedOut) && /c-server: joined/.test(joinedOut) && /Not joined: c-timer\./.test(joinedOut), '... and the others still join');
  check(saved('c-kiosk').includes('psk=Pine\\swood') && inPi('c-kiosk', 'stat -c %a /etc/NetworkManager/system-connections/*') === '600', 'it\'s saved, for root only');
  check(saved('c-standby') === '', 'the one not ticked is left alone');
  check(inPi('c-kiosk', 'grep -rl wood /run/pi-manager-wifi || true') === '' && !/Pine|mistyped/.test(JSON.stringify(jobs)), 'the password isn\'t left lying about');
  inPi('c-timer', 'rm /fake/nowifi');

  await joining();
  await page.locator('input[name=ssid]').fill("Pack 7's Derby");
  await page.locator('input[name=wifi-password]').fill('mistyped-2');
  await tick('All Pis').uncheck();
  await tick('c-kiosk').check();
  await join('c-kiosk');
  check((await ended("c-kiosk: join Pack 7's Derby", 'failed', 60_000)).includes('refused') && saved('c-kiosk').includes('psk=Pine\\swood'), 'a wrong new password leaves the old one saved');

  await joining();
  await page.locator('input[name=ssid]').fill("Pack 7's Derby");
  await page.locator('input[name=wifi-password]').fill('Pine wood\\1');
  await tick('All Pis').uncheck();
  await tick('c-kiosk').check();
  await join('c-kiosk');
  await until('it has started', () => inPi('c-kiosk', 'ls /run/pi-manager-wifi').includes('new'), 10_000);
  sim.docker('pause', 'c-kiosk');
  check((await ended("c-kiosk: join Pack 7's Derby", 'done', 220_000)).includes('has left this network'), 'one that goes to another network is explained');
  sim.docker('unpause', 'c-kiosk');
  await until('it\'s back', async () => (await pi('c-kiosk')).link === 'online' && (await pi('c-kiosk')).planned === null);

  console.log('Restarting');
  await open('c-kiosk');
  const tabCount = await page.locator('.dock .tab').count();
  await action('Restart the Pi');
  await page.getByRole('button', { name: 'Restart', exact: true }).click();
  await until('its status says so', async () => (await details.locator('.pill').innerText()) === 'Restarting' && (await page.locator('.card', { hasText: 'c-kiosk' }).innerText()).includes('Restarting'), 10_000);
  await shot('19-restarting');
  check(await page.locator('.dock .tab').count() === tabCount, 'no new tab');
  await ended('c-kiosk: restart', 'done', 120_000);
  await until('it\'s back', async () => (await pi('c-kiosk')).link === 'online' && (await pi('c-kiosk')).planned === null);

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
  const updatingSince = Date.now();
  const before = (await pi('c-server')).snapshot.version;
  for (const p of PIS) inPi(p.name, 'cd /srv/work && echo new > website/new && git add -A && GIT_AUTHOR_DATE="2026-01-02T00:00:00Z" GIT_COMMITTER_DATE="2026-01-02T00:00:00Z" git commit -qm "New version" && git push -q origin master');
  inPi('c-kiosk', 'echo changed >> /home/pi/derbynet/website/index.php');
  await open('c-kiosk');
  inPi('c-timer', 'echo edited >> /home/pi/derbynet/installer/rpi/derbynet-pi.conf');
  await action('Update DerbyNet');
  await page.getByRole('button', { name: 'Update c-kiosk' }).click();
  check((await ended('c-kiosk: update', 'failed')).includes('website/index.php'), 'files changed by hand are left alone, and named');
  inPi('c-kiosk', 'cd /home/pi/derbynet && su pi -c "git checkout website/index.php"');
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('menuitem', { name: 'Update DerbyNet on the Pis' }).click();
  await until('it finds what there is to get', async () => (await page.getByRole('dialog').innerText()).split('1 change to get').length === 5);
  await shot('10-update');
  await page.getByRole('button', { name: 'Update 4 Pis' }).click();
  await until('another job on those Pis has to wait', async () => /Still busy/.test((await start('c-timer', { kind: 'reboot' })).error ?? ''), 5000);
  await until('a Pi being restarted says so', async () => (await state()).pis.some(p => p.planned === 'restart'), 60_000);
  await shot('11-updating');
  const out = await ended('Update 4 Pis', 'done', 240_000);
  const order = [...out.matchAll(/=== (\S+) \(/g)].map(m => m[1]);
  check(order.length === 4 && order.at(-2) === 'c-standby' && order.at(-1) === 'c-server', 'standby then server go last: ' + order.join(', '));
  check((await state()).pis.every(p => p.snapshot.version !== before && p.link === 'online'), 'all have the new version');
  check(out.includes('only a template') && inPi('c-timer', 'grep -c edited /home/pi/derbynet-pi.conf.changes') === '1', 'an edited template is put back, and the edit kept');
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('menuitem', { name: 'Update DerbyNet on the Pis' }).click();
  await page.getByText('all up to date').waitFor();
  check(await page.getByRole('button', { name: 'Nothing to update' }).isDisabled(), 'afterwards there\'s nothing to update');
  await page.keyboard.press('Escape');
  check(out.includes('progress 100%') && !out.includes('progress 10%'), 'progress bars come out as plain text');
  check(!/raspberry/.test(JSON.stringify(jobs)), 'no password in any output');
  const raised = (await state()).alarms.filter(x => x.since >= updatingSince && /Offline|No server/.test(x.title));
  check(raised.length === 0, 'planned restarts raised no alarm ' + raised.map(x => x.title + ': ' + x.detail).join(' | '));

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
  await page.locator('.banner', { hasText: 'c-kiosk: restart failed' }).getByRole('button', { name: 'Close' }).click();
  await until('the failure shows in a banner until it\'s closed', async () => await page.locator('.banner', { hasText: 'restart failed' }).count() === 0);
  console.log('Shutting everything down');
  await page.evaluate(async () => {
    const p = (await window.api.getState()).pis.find(p => p.name === 'c-kiosk');
    await window.api.editPi(p.id, { host: p.host, label: '' });
  });
  await until('all online', async () => (await state()).pis.every(p => p.link === 'online' && p.username === 'pi'));
  await page.getByRole('button', { name: 'Manage' }).click();
  await page.getByRole('menuitem', { name: 'Shut down all Pis' }).click();
  await shot('22-shutdown-all');
  await page.getByRole('button', { name: 'Shut down all', exact: true }).click();
  const down = await ended('Shut down all Pis', 'done', 120_000);
  check(/c-standby…/.test(down.trim().split('\n').filter(l => l.startsWith('Shutting down ')).at(-1)), 'the server went last');
  check((await state()).pis.every(p => p.planned === 'shutdown'), 'all show as shut down');
  check(a.errors.length === 0, 'no errors in the window' + (a.errors.length ? ': ' + a.errors.join(' | ') : ''));
} catch (e) {
  check(false, String(e.stack ?? e));
  await a?.shot('failed').catch(() => {});
} finally {
  await a?.app.close().catch(() => {});
  sim.cleanUp();
}
finish();
