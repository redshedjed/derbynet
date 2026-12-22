// A Pi's card on the dashboard, and its details.

import { useEffect, useState, type ReactNode } from 'react';
import type { Action, PiView, Shot } from '../shared/types.ts';
import { Menu, type Ask } from './actions.tsx';
import { Board, Icon } from './icons.tsx';
import { Thumbnail } from './screen.tsx';
import { ago, clock, gb, goingDown, levelOf, power, roleLevel, roleName, shortModel, statusText, unitState, uptime, worst, type Level } from './text.ts';

function Stat({ label, value, level }: { label: string; value: string; level: Level }) {
  return <div className={'stat ' + level}><span>{label}</span><b>{value}</b></div>;
}

function RoleTag({ pi, role }: { pi: PiView; role: string }) {
  const level = roleLevel(pi, role);
  return <span className={'role ' + level} title={roleName(role) + ': ' + (level === 'ok' ? 'running' : level === 'unknown' ? 'unknown' : 'has a problem')}>
    <Icon name={role} size={15} />{roleName(role)}</span>;
}

const POWER = { low: 'Low', dipped: 'Dipped', ok: 'OK' };

export function Card({ pi, selected, now, shot, open, view }: { pi: PiView; selected: boolean; now: number; shot: Shot | undefined; open(): void; view(): void }) {
  const level = levelOf(pi), s = pi.snapshot, live = pi.link === 'online';
  const about = (re: RegExp): Level => live ? worst(pi.problems.filter(p => re.test(p.key))) : 'unknown';
  const top = pi.problems[0], volts = power(s?.throttled ?? null);
  return <article className={'card ' + level + (live ? '' : ' stale') + (selected ? ' selected' : '')}>
    <div className="card-top">
      <Board />
      <div className="card-title">
        <h3 title={pi.name}><button className="card-open" aria-current={selected || undefined} onClick={open}>{pi.name}</button></h3>
        <p>{s ? shortModel(s.model) : pi.host}</p>
      </div>
      <span className={'pill ' + level}>{statusText(pi)}</span>
    </div>
    <div className="card-mid"><dl className="net">
      <dt>Host</dt><dd>{s?.hostname || '–'}</dd>
      <dt>LAN</dt><dd>{s?.lan.join(', ') || (s ? 'Not connected' : '–')}</dd>
      <dt>Wi-Fi</dt><dd>{s?.wifi.join(', ') || (s ? 'Not connected' : '–')}
        {s && s.wifi.length > 0 && s.wifiDbm !== null && <i> {s.wifiDbm} dBm</i>}</dd>
    </dl><Thumbnail pi={pi} shot={shot} now={now} open={view} /></div>
    <div className="roles">
      {s?.roles.map(r => <RoleTag key={r} pi={pi} role={r} />)}
      {s && s.roles.length === 0 && <span className="role unknown">No roles</span>}
    </div>
    <div className="stats">
      <Stat label="Temp" value={s?.tempC != null ? s.tempC.toFixed(0) + '°C' : '–'} level={about(/:(hot|warm|throttled)$/)} />
      <Stat label="Power" value={volts ? POWER[volts] : '–'} level={about(/:power(-past)?$/)} />
      <Stat label="Up Time" value={s ? uptime(s.uptimeSec) : '–'} level={live ? 'ok' : 'unknown'} />
    </div>
    <p className={'card-foot ' + (top?.severity ?? '')}>
      {goingDown(pi) ? statusText(pi) + ' from here' : top ? top.title + (pi.problems.length > 1 ? ', and ' + (pi.problems.length - 1) + ' more' : '')
        : live ? 'No problems' : pi.linkDetail || 'Connecting…'}
      {!live && pi.lastSeen !== null && ' · seen ' + ago(pi.lastSeen, now)}
    </p>
  </article>;
}

/** Its name, and a way to change it. */
function Name({ pi }: { pi: PiView }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const rename = async (label: string) => {
    const r = await window.api.renamePi(pi.id, label);
    if (r.ok) setEditing(false);
    setError(r.ok ? '' : r.error);
  };
  if (editing) {
    return <form className="rename" onSubmit={e => { e.preventDefault(); void rename(text); }}>
      <input aria-label="Name" autoFocus value={text} maxLength={60} placeholder={pi.snapshot?.hostname || pi.host}
        onFocus={e => e.target.select()} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); } }} />
      <button className="primary">Save</button>
      <button type="button" className="ghost" onClick={() => setEditing(false)}>Cancel</button>
      {error && <p className="error">{error}</p>}
    </form>;
  }
  const hostname = pi.snapshot?.hostname || pi.host;
  return <div className="name">
    <h2 title={pi.name}>{pi.name}</h2>
    <button className="ghost" title="Rename" aria-label={'Rename ' + pi.name} onClick={() => { setText(pi.name); setEditing(true); }}><Icon name="pencil" size={16} /></button>
    {pi.renamed && <button className="ghost" title={'Go back to its host name, ' + hostname} aria-label="Use its host name" onClick={() => void rename('')}><Icon name="eraser" size={16} /></button>}
  </div>;
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return <><dt>{name}</dt><dd>{children}</dd></>;
}

export function Details({ pi, now, shot, view, close, edit, run, ask, update, terminal, editConfig, setSync }: {
  pi: PiView; now: number; shot: Shot | undefined; view(): void; close(): void; edit(): void;
  run(action: Action): void; ask(what: Ask): void; update(): void; terminal(): void; editConfig(): void; setSync(): void;
}) {
  const s = pi.snapshot, d = s?.derbynet, level = levelOf(pi), live = pi.link === 'online';
  const [error, setError] = useState('');
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]') && !(e.target instanceof HTMLInputElement)) close();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [close]);
  const usedKb = s ? s.memTotalKb - s.memAvailableKb : 0;
  const volts = power(s?.throttled ?? null);

  return <aside className={'details ' + level} aria-label={pi.name}>
    <header>
      <Board size={52} /><div><Name key={pi.id} pi={pi} /><p>{s?.model || pi.host}</p></div>
      <button className="ghost" onClick={close} aria-label="Close details"><Icon name="close" /></button>
    </header>
    <div className="toolbar">
      <button onClick={terminal}><Icon name="terminal" size={16} />Terminal</button>
      <button disabled={!live || d?.desktop === false} title={d?.desktop === false ? 'It has no desktop' : undefined} onClick={view}><Icon name="screen" size={16} />Screen</button>
      <Menu label="Actions" items={[
        { text: 'Change roles…', off: !live || !s?.installed, run: () => ask('roles') },
        ...(s?.roles.includes('standby') ? [{ text: 'Make this the server…', off: !live, run: () => ask('promote') }] : []),
        ...(s?.roles.includes('kiosk') ? [{ text: 'Restart kiosk browser', off: !live, run: () => run({ kind: 'restart-browser' }) }] : []),
        { text: 'Set the sync password…', off: !live || !s?.installed, run: setSync },
        { text: 'Edit the settings file…', off: !live || !s?.installed, run: editConfig },
        { text: 'Apply roles again', off: !live || !s?.installed, run: () => run({ kind: 'apply' }) },
        { text: 'Check-up report', off: !live || !s?.installed, run: () => run({ kind: 'doctor' }) },
        null,
        { text: 'Update DerbyNet…', off: !live || !s?.installed, run: update },
        null,
        { text: 'Restart the Pi…', off: !live, run: () => ask('reboot') },
        { text: 'Shut down…', off: !live, danger: true, run: () => ask('shutdown') },
      ]} />
    </div>
    <div className="details-body">
      <p className="status-line"><span className={'pill ' + level}>{statusText(pi)}</span>
        {pi.lastSeen !== null ? 'Checked ' + ago(pi.lastSeen, now) : pi.linkDetail || 'No reading yet'}</p>
      {goingDown(pi) && <div className="problem" role="status"><b>{statusText(pi)}</b><p>{pi.planned === 'restart' ? 'It’s usually back within a minute or so.'
        : pi.planned === 'wifi' ? 'It may drop out for a moment. If it can’t join, it goes back to the network it was on.'
        : pi.link === 'online' ? 'It’s finishing what it’s doing.' : 'Wait for its green light to stop before unplugging it. To start it again, unplug its power and plug it back in.'}</p></div>}
      {pi.problems.map(p => <div key={p.key} className={'problem ' + p.severity}>
        <b>{p.title}</b><p>{p.detail}</p>
        {p.key.endsWith(':identity') && <button onClick={async () => {
          const r = await window.api.trustIdentity(pi.id);
          setError(r.ok ? '' : r.error);
        }}>I reinstalled or moved it: accept it</button>}
        {p.key.endsWith(':sync-password') && <button onClick={setSync}>Set the sync password…</button>}
        {p.key.endsWith(':login') && <button onClick={edit}>Change its login</button>}
      </div>)}
      {error && <p className="error">{error}</p>}
      <Thumbnail pi={pi} shot={shot} now={now} open={view} />
      {s && <>
        {pi.link !== 'online' && <p className="note">What follows is its last reading, from {clock(s.at)}.</p>}
        {s.installed && !d && <p className="note">Limited detail: this Pi’s DerbyNet can’t report everything, such as kiosk browsers, USB timers and standby copies, so problems with those won’t show here.</p>}
        <h3>Roles and services</h3>
        {s.roles.length === 0 && <p className="note">None</p>}
        {s.roles.map(r => <div key={r} className="role-block">
          <RoleTag pi={pi} role={r} />
          <dl>
            {s.units.filter(u => u.role === r).map(u => <Row key={u.unit} name={u.unit.replace(/\.service$/, '')}>
              <span className="unit">{unitState(u)}<i />
                <button className="link" disabled={!live} aria-label={'Log of ' + u.unit} onClick={() => run({ kind: 'logs', unit: u.unit })}>Log</button>
                <button className="link" disabled={!live} aria-label={'Restart ' + u.unit} onClick={() => run({ kind: 'restart-unit', unit: u.unit })}>Restart</button></span></Row>)}
            {r === 'kiosk' && d && <Row name="Kiosk browser">{d.kioskRunning ? 'Running' : 'Not running'}</Row>}
            {r === 'timer' && d && <Row name="USB serial">{d.serialPorts || 'Nothing plugged in'}</Row>}
            {r === 'standby' && d && <Row name="Last copy">
              {d.dataAsOf === null ? 'Never' : Math.max(0, d.now - d.dataAsOf) + ' s old when checked'}
              {d.syncedFrom && ', from ' + d.syncedFrom}</Row>}
          </dl>
        </div>)}
        <h3>Hardware</h3>
        <dl>
          <Row name="Temperature">{s.tempC === null ? 'Unknown' : s.tempC.toFixed(1) + '°C'}
            {pi.maxTempC !== null && ' (highest seen ' + pi.maxTempC.toFixed(1) + '°C)'}</Row>
          <Row name="Power">{volts === null ? 'Unknown' : volts === 'low' ? 'Low voltage now' : volts === 'dipped' ? 'OK now, but has been low' : 'OK'}</Row>
          <Row name="CPU load">{pi.cpuPct === null ? 'Measuring…' : pi.cpuPct + '%'}</Row>
          <Row name="Memory">{!s.memTotalKb ? 'Unknown' : gb(usedKb) + ' of ' + gb(s.memTotalKb) + ' used (' + Math.round(100 * usedKb / s.memTotalKb) + '%)'}</Row>
          <Row name="SD card">{s.diskUsedPct === null ? 'Unknown' : gb(s.diskUsedKb) + ' used, ' + gb(s.diskFreeKb) + ' available (' + s.diskUsedPct + '% used)'}</Row>
          <Row name="Up Time">{uptime(s.uptimeSec)}</Row>
          <Row name="Serial number">{s.serial || 'Unknown'}</Row>
        </dl>
        <h3>Network</h3>
        <dl>
          <Row name="Host name">{s.hostname}</Row>
          <Row name="LAN">{s.lan.join(', ') || 'Not connected'}</Row>
          <Row name="Wi-Fi">{s.wifi.join(', ') || 'Not connected'}
            {s.wifiSsid && ' on ' + s.wifiSsid}{s.wifiDbm !== null && ', ' + s.wifiDbm + ' dBm'}</Row>
        </dl>
        <h3>Software</h3>
        <dl>
          <Row name="DerbyNet">{!s.installed ? 'Not installed' : !s.version ? 'Installed, version unknown'
            : s.version.slice(0, 8) + (s.revision && ' (build ' + s.revision + ')') + (s.version.endsWith('-modified') ? ', with local changes' : '')}</Row>
          <Row name="System">{s.os || 'Unknown'}</Row>
        </dl>
      </>}
    </div>
    <footer><span>Login: {pi.username}{pi.ownLogin ? '' : ' (default)'}</span><button onClick={edit}>Edit</button></footer>
  </aside>;
}
