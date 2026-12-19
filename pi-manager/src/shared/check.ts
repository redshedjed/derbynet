// The pre-race check: what to look at before racing, from the latest readings.

import type { AppState, PiView } from './types.ts';

export interface CheckItem {
  result: 'pass' | 'warn' | 'fail';
  title: string;
  detail: string;
  fix?: 'sync-password' | 'update';
}

const names = (pis: PiView[]) => pis.map(p => p.name).join(', ');

export function preRaceCheck(state: AppState, now: number): CheckItem[] {
  const out: CheckItem[] = [], { pis } = state;
  const add = (result: CheckItem['result'], title: string, detail = '', fix?: CheckItem['fix']) =>
    out.push({ result, title, detail, ...(fix && { fix }) });
  if (pis.length === 0) return [{ result: 'fail', title: 'No Pis have been added', detail: '' }];

  const online = pis.filter(p => p.link === 'online' && p.snapshot !== null), off = pis.filter(p => !online.includes(p));
  const withRole = (r: string) => online.filter(p => p.snapshot!.roles.includes(r));
  const about = (re: RegExp) => online.filter(p => p.problems.some(x => re.test(x.key)));
  // Readings that can't be had from an older DerbyNet
  const unclear = (list: PiView[]) => list.filter(p => !p.snapshot!.derbynet);

  if (off.length > 0) add('fail', 'Not every Pi is online', 'Not answering: ' + names(off) + '.');
  else add('pass', 'All ' + pis.length + ' Pis are online');

  const servers = withRole('server'), server = servers[0];
  if (servers.length === 1) {
    const down = servers.filter(p => p.problems.some(x => /:unit:(nginx|php)/.test(x.key)));
    if (down.length) add('fail', 'The server isn\'t working', server!.name + ' has a stopped service.');
    else add('pass', 'One server: ' + server!.name);
  } else if (!server) add('fail', 'No server', 'None of the Pis that are online is the server.');
  else add('fail', 'More than one server', names(servers) + '. Race results could be split between them.');

  const timers = withRole('timer'), timer = timers[0];
  if (!timer) add('warn', 'No Pi has the timer role', 'Fine if the race timer is connected some other way.');
  else if (timers.length > 1) add('fail', 'More than one timer Pi', names(timers) + '. The server accepts only one.');
  else if (about(/:unit:derbynet-timer/).includes(timer)) add('fail', 'The race timer program isn\'t running', 'On ' + timer.name + '.');
  else if (!timer.snapshot!.derbynet) add('warn', 'Can\'t tell whether the race timer is plugged in', timer.name + ' has an older DerbyNet. Check on DerbyNet\'s Race Dashboard.', 'update');
  else if (!timer.snapshot!.derbynet.serialPorts) add('fail', 'The race timer isn\'t plugged in', 'No USB serial adapter found on ' + timer.name + '.');
  else add('pass', 'Race timer plugged into ' + timer.name, 'Check on DerbyNet\'s Race Dashboard that it\'s been recognized.');

  const standbys = withRole('standby');
  if (standbys.length === 0) add('warn', 'No standby', 'If the server fails, there\'s no copy of the results to carry on from.');
  else {
    const noPassword = [...standbys, ...servers].filter(p => p.snapshot!.derbynet?.syncPasswordSet === false);
    const late = about(/:sync(-warn)?$/);
    if (noPassword.length) add('fail', 'The standby can\'t copy', 'No sync password on ' + names(noPassword) + '.', 'sync-password');
    else if (late.length) add('fail', 'The standby\'s copy is out of date', names(late) + '.');
    else if (unclear(standbys).length) add('warn', 'Can\'t tell whether the standby is copying', names(unclear(standbys)) + ' has an older DerbyNet. Run "derbynet-pi status" in its terminal.', 'update');
    else add('pass', 'The standby is copying the server', standbys.map(p => {
      const d = p.snapshot!.derbynet!;
      return p.name + '\'s copy is ' + Math.max(0, d.now - (d.dataAsOf ?? 0)) + ' seconds old';
    }).join(', ') + '.');
  }

  const kiosks = withRole('kiosk');
  if (kiosks.length > 0) {
    const stopped = kiosks.filter(p => p.snapshot!.derbynet?.kioskRunning === false);
    const addresses = servers.flatMap(p => [...p.snapshot!.lan, ...p.snapshot!.wifi, p.snapshot!.hostname + '.local']);
    const elsewhere = servers.length !== 1 ? [] : kiosks.filter(p => p !== server && !stopped.includes(p)
      && (p.snapshot!.derbynet?.usingServers ?? '').split(' ').filter(Boolean)
        .some(u => { const h = URL.parse(u)?.hostname ?? ''; return /^[\d.]+$/.test(h) && !addresses.includes(h); }));
    if (stopped.length) add('fail', 'A kiosk isn\'t showing anything', 'The browser isn\'t running on ' + names(stopped) + '.');
    else if (elsewhere.length) add('fail', 'A kiosk is using another server', names(elsewhere) + '.');
    else if (unclear(kiosks).length) add('warn', 'Can\'t tell what some kiosks are showing', names(unclear(kiosks)) + ' has an older DerbyNet. Look at the screens.', 'update');
    else add('pass', 'All ' + kiosks.length + ' kiosk' + (kiosks.length === 1 ? ' is' : 's are') + ' running');
  }

  const low = about(/:power$/), dipped = about(/:power-past$/);
  if (low.length) add('fail', 'Low voltage now', names(low) + '. Change the power supply or cable.');
  else if (dipped.length) add('warn', 'Low voltage since starting', names(dipped) + '. Fine now, but the power supply may be weak. Restart the Pi to clear this.');
  else add('pass', 'Power is good');

  const strained = about(/:(hot|warm|throttled|disk|disk-warn|memory|memory-warn|wifi)$/);
  if (strained.length) {
    add('warn', 'Some Pis are under strain', strained.map(p => p.name + ': ' + p.problems.filter(x => /:(hot|warm|throttled|disk|disk-warn|memory|memory-warn|wifi)$/.test(x.key)).map(x => x.title).join(', ')).join('; ') + '.');
  } else add('pass', 'Temperature, memory, SD cards and Wi-Fi are fine');

  const versions = state.alarms.find(a => a.cleared === null && a.key === 'group:versions');
  if (versions) add('warn', 'The Pis have different DerbyNet versions', versions.detail, 'update');
  else add('pass', 'All on the same DerbyNet version');

  const pending = about(/:(pending|conflict|unknown-roles|no-desktop|not-installed|no-roles|video|restarts:.*)$/);
  if (pending.length) add('warn', 'Other problems', pending.map(p => p.name + ': ' + p.problems.filter(x => !/:(power-past|power)$/.test(x.key)).map(x => x.title).join(', ')).join('; ') + '.');

  const open = servers.filter(p => p.snapshot!.derbynet?.defaultPasswords);
  if (open.length) {
    add('warn', 'DerbyNet still has its original passwords', 'They\'re published with its source, so anyone on this network could log in as: '
      + open[0]!.snapshot!.derbynet!.defaultPasswords!.split(' ').join(', ') + '.');
  }

  const stale = online.filter(p => now - p.snapshot!.at > 60_000);
  if (stale.length) add('warn', 'Some readings are old', names(stale) + '.');
  return out;
}
