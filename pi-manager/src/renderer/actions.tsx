// The things that can be done to the Pis: the menu, and the dialogs that ask first.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { currentServer, roleAdvice } from '../shared/advice.ts';
import { ROLES, type Action, type AppState, type PiView, type Started, type UpdateCheck } from '../shared/types.ts';
import { Modal } from './dialogs.tsx';
import { Icon } from './icons.tsx';
import { ago, roleName } from './text.ts';

export type Ask = 'roles' | 'promote' | 'reboot' | 'shutdown';

const MENU_GAP = 5;

export function Menu({ label, items }: { label: string; items: ({ text: string; danger?: boolean; off?: boolean; run(): void } | null)[] }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  // Placed against the window, so that no panel can cut it off
  useLayoutEffect(() => {
    if (!open) return;
    const at = ref.current!.getBoundingClientRect(), menu = list.current!, s = menu.style;
    const height = Math.min(menu.offsetHeight, innerHeight - 2 * MENU_GAP);
    s.maxHeight = innerHeight - 2 * MENU_GAP + 'px';
    s.top = Math.max(MENU_GAP, Math.min(at.bottom + MENU_GAP, innerHeight - height - MENU_GAP)) + 'px';
    s.left = Math.max(MENU_GAP, Math.min(at.left, innerWidth - menu.offsetWidth - 18)) + 'px';
    const shut = () => setOpen(false);
    addEventListener('resize', shut);
    return () => removeEventListener('resize', shut);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);
  const key = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); ref.current?.querySelector('button')?.focus(); }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...ref.current!.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    all[(at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
  };
  return <div className="menu" ref={ref} onKeyDown={key}>
    <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{label}<Icon name="down" size={14} /></button>
    {open && <div role="menu" ref={list}>{items.map((it, i) => it === null ? <hr key={i} />
      : <button key={i} role="menuitem" disabled={it.off} className={it.danger ? 'risky' : ''} onClick={() => { setOpen(false); it.run(); }}>{it.text}</button>)}</div>}
  </div>;
}

interface AskProps { pi: PiView; state: AppState; close(): void; started(s: Started): string | void }

/** Runs it, then closes, or shows why it couldn't be started. */
function useStart({ pi, close, started }: AskProps) {
  const [error, setError] = useState('');
  const go = async (action: Action) => {
    const problem = started(await window.api.start(pi.id, action));
    if (problem) setError(problem); else close();
  };
  return { error, go };
}

function RolesDialog(props: AskProps) {
  const { pi, state, close } = props, had = pi.snapshot?.roles ?? [];
  const [roles, setRoles] = useState<string[]>(had);
  const [password, setPassword] = useState('');
  const [reboot, setReboot] = useState<boolean | null>(null);   // null: not chosen, so as needed
  const { error, go } = useStart(props);
  const lite = pi.snapshot?.derbynet?.desktop === false;
  const kioskChanged = roles.includes('kiosk') !== had.includes('kiosk');
  const restart = reboot ?? kioskChanged;
  const clash = roles.includes('server') && roles.includes('standby');
  const advice = roleAdvice(pi, roles, state.pis, password !== '');
  return <Modal title={'Roles of ' + pi.name} onClose={close}>
    <form onSubmit={e => { e.preventDefault(); void go({ kind: 'roles', roles, syncPassword: password, reboot: restart }); }}>
      <div className="choices">{ROLES.map(r => <label key={r} className="check">
        <input type="checkbox" name={r} checked={roles.includes(r)} disabled={r === 'kiosk' && lite && !roles.includes(r)}
          onChange={e => setRoles(e.target.checked ? [...roles, r] : roles.filter(x => x !== r))} />
        <Icon name={r} />{roleName(r)}{r === 'kiosk' && lite && <small>needs Pi OS with desktop</small>}</label>)}</div>
      {(roles.includes('server') || roles.includes('standby')) && <label>
        <span>Sync password <small>(the same on the server and the standby; blank keeps the current one)</small></span>
        <input name="sync" spellCheck={false} autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} /></label>}
      <label className="check"><input type="checkbox" checked={restart} onChange={e => setReboot(e.target.checked)} />Restart the Pi afterwards</label>
      {kioskChanged && !restart && <p className="note">Starting or stopping the kiosk takes effect when the Pi restarts.</p>}
      {clash && <p className="error">A Pi can’t be both the server and a standby.</p>}
      {!clash && advice.map(a => <div key={a} className="problem warning"><p>{a}</p></div>)}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={clash}>{advice.length ? 'Change anyway' : 'Change roles'}</button></footer>
    </form>
  </Modal>;
}

function PromoteDialog(props: AskProps) {
  const { pi, state, close } = props;
  const old = currentServer(pi, state.pis), up = old?.link === 'online', d = pi.snapshot?.derbynet;
  const hadTimer = old?.snapshot?.roles.includes('timer') ?? false;
  const [off, setOff] = useState(false);
  const [timer, setTimer] = useState(hadTimer);
  const [force, setForce] = useState(false);
  const { error, go } = useStart(props);
  const age = d?.dataAsOf != null ? Math.max(0, d.now - d.dataAsOf) : null;
  return <Modal title={'Make ' + pi.name + ' the server'} onClose={close}>
    <form onSubmit={e => { e.preventDefault(); void go({ kind: 'promote', shutDown: up ? old!.id : null, takeTimer: timer, force }); }}>
      <div className={'problem ' + (age !== null && age <= state.settings.limits.syncWarnSec ? 'good' : 'warning')}>
        <b>{age === null ? 'Its copy of the data can’t be checked' : 'Its copy of the data is ' + age + ' seconds old'}</b>
        <p>{age === null ? 'It may have no copy at all. ' : ''}Anything since then will be missing unless the old server is still running: it makes one last copy first. Check the latest heat afterwards.</p>
      </div>
      {!old ? <p className="note">No other server is in the list. If there is one, turn it off first.</p>
        : up ? <p><b>{old.name}</b> is running as the server now. It will be shut down first, since two servers would split the race results.</p>
          : <label className="check"><input name="off" type="checkbox" required checked={off} onChange={e => setOff(e.target.checked)} />
            <span>I’ve unplugged <b>{old.name}</b>, which isn’t answering{old.lastSeen !== null && ' (last seen ' + ago(old.lastSeen, Date.now()) + ')'}</span></label>}
      <label className="check"><input name="timer" type="checkbox" checked={timer} onChange={e => setTimer(e.target.checked)} />
        <span>Also give it the timer role{hadTimer && <small> ({old!.name} had it; you’ll need to move the timer’s USB cable)</small>}</span></label>
      <label className="check"><input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} />
        <span>Skip the check for another server <small>(only if it’s wrong about one being on)</small></span></label>
      {old && <p className="note">Before turning {old.name} on again, change ROLES in derbynet.conf on its SD card, for example to standby.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button><button className="primary">{up ? 'Shut down ' + old!.name + ' and switch' : 'Make it the server'}</button></footer>
    </form>
  </Modal>;
}

function PowerDialog(props: AskProps & { kind: 'reboot' | 'shutdown' }) {
  const { pi, kind, close } = props, { error, go } = useStart(props);
  const roles = pi.snapshot?.roles ?? [];
  return <Modal title={(kind === 'reboot' ? 'Restart ' : 'Shut down ') + pi.name + '?'} onClose={close}>
    <form onSubmit={e => { e.preventDefault(); void go({ kind }); }}>
      {roles.includes('server') && <div className="problem warning"><p>It’s the server, so DerbyNet stops for everyone {kind === 'reboot' ? 'until it’s back.' : 'until another server takes over.'}</p></div>}
      {roles.includes('timer') && <div className="problem warning"><p>It runs the race timer, so don’t do this during a heat.</p></div>}
      <p>{kind === 'reboot' ? 'It’s usually back within a minute or so.' : 'To start it again you’ll have to unplug its power and plug it back in.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button><button className={kind === 'shutdown' ? 'danger' : 'primary'}>{kind === 'reboot' ? 'Restart' : 'Shut down'}</button></footer>
    </form>
  </Modal>;
}

export function AskDialog(props: AskProps & { ask: Ask }) {
  switch (props.ask) {
    case 'roles': return <RolesDialog {...props} />;
    case 'promote': return <PromoteDialog {...props} />;
    default: return <PowerDialog {...props} kind={props.ask} />;
  }
}

export function SyncDialog({ state, close, started }: { state: AppState; close(): void; started(s: Started): string | void }) {
  const [password, setPassword] = useState('');
  const [restart, setRestart] = useState(true);
  const [error, setError] = useState('');
  const ready = state.pis.filter(p => p.link === 'online' && p.snapshot?.installed);
  const has = (p: PiView, r: string) => p.snapshot?.roles.includes(r) ?? false;
  const servers = ready.filter(p => has(p, 'server'));
  const missed = state.pis.filter(p => !ready.includes(p) && (has(p, 'server') || has(p, 'standby')));
  const list = (pis: PiView[]) => pis.map(p => p.name).join(' and ');
  return <Modal title="Set the sync password" onClose={close}>
    <form onSubmit={async e => {
      e.preventDefault();
      const problem = started(await window.api.setSyncPassword(password, restart));
      if (problem) setError(problem); else close();
    }}>
      <p className="note">The standby uses it to copy the server’s data. It’s saved in derbynet.conf on every Pi below that’s online, replacing any there now.</p>
      <label><span>Sync password <small>(4 or more letters and digits; it’s stored as plain text)</small></span>
        <input name="sync" autoFocus required spellCheck={false} autoComplete="off" value={password} onChange={e => { setPassword(e.target.value); setError(''); }} /></label>
      <ul className="plain">{state.pis.map(p => <li key={p.id}><b>{p.name}</b> <small>{[
        p.snapshot?.roles.map(roleName).join(', ') || 'no roles',
        !ready.includes(p) ? (p.link !== 'online' ? 'not online, so it won’t be set' : 'DerbyNet isn’t installed')
          : !p.snapshot!.derbynet ? '' : p.snapshot!.derbynet.syncPasswordSet ? 'has one now' : 'none set',
      ].filter(Boolean).join(' · ')}</small></li>)}</ul>
      {servers.length > 0
        ? <label className="check"><input name="restart" type="checkbox" checked={restart} onChange={e => setRestart(e.target.checked)} />
          <span>Restart the services on {list(servers)} now <small>(needed there for it to take effect; the Pi itself stays on)</small></span></label>
        : <p className="note">No services need restarting on these Pis.</p>}
      {restart && servers.some(p => has(p, 'timer')) && <div className="problem warning"><p>That includes the race timer’s program, so don’t do this during a heat.</p></div>}
      {missed.length > 0 && <div className="problem warning"><p>{list(missed)} can’t be reached, so do this again when {missed.length > 1 ? 'they’re' : 'it’s'} back. Copying only works when the server and the standby have the same password.</p></div>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={ready.length === 0}>{'Set on ' + ready.length + (ready.length === 1 ? ' Pi' : ' Pis')}</button></footer>
    </form>
  </Modal>;
}

export function WifiDialog({ state, close, started }: { state: AppState; close(): void; started(s: Started): string | void }) {
  const [ssid, setSsid] = useState(''), [password, setPassword] = useState(''), [hidden, setHidden] = useState(false);
  const [country, setCountry] = useState(() => new Intl.Locale(navigator.language).region ?? '');
  const [left, setLeft] = useState<string[]>([]);   // the ones unticked, so a Pi that comes online meanwhile is ticked
  const [error, setError] = useState('');
  const online = state.pis.filter(p => p.link === 'online'), chosen = online.filter(p => !left.includes(p.id));
  const list = (pis: PiView[]) => pis.map(p => p.name).join(', ');
  const moving = chosen.filter(p => p.snapshot!.lan.length === 0);
  const busy = chosen.filter(p => p.snapshot!.roles.some(r => r === 'server' || r === 'timer'));
  return <Modal title="Join a Wi-Fi network" onClose={close}>
    <form onSubmit={async e => {
      e.preventDefault();
      const problem = started(await window.api.joinWifi(chosen.map(p => p.id), { ssid, password, hidden, country }));
      if (problem) setError(problem); else close();
    }}>
      <label><span>Network name</span>
        <input name="ssid" autoFocus required spellCheck={false} autoComplete="off" value={ssid} onChange={e => { setSsid(e.target.value); setError(''); }} /></label>
      <label><span>Password <small>(blank if it has none)</small></span>
        <input name="wifi-password" spellCheck={false} autoComplete="off" value={password} onChange={e => { setPassword(e.target.value); setError(''); }} /></label>
      <label><span>Country <small>(two letters; only used on a Pi that has none set)</small></span>
        <input name="country" required maxLength={2} spellCheck={false} autoComplete="off" value={country} onChange={e => { setCountry(e.target.value.toUpperCase()); setError(''); }} /></label>
      <label className="check"><input name="hidden" type="checkbox" checked={hidden} onChange={e => setHidden(e.target.checked)} />The network’s name is hidden</label>
      <div className="choices" role="group" aria-label="Pis">
        <label className="check"><input name="all" type="checkbox" disabled={online.length === 0} checked={online.length > 0 && chosen.length === online.length}
          ref={el => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < online.length; }}
          onChange={() => setLeft(chosen.length === online.length ? online.map(p => p.id) : [])} /><b>All Pis</b></label>
        {state.pis.map(p => <label key={p.id} className="check">
          <input type="checkbox" checked={chosen.includes(p)} disabled={!online.includes(p)}
            onChange={e => setLeft(e.target.checked ? left.filter(x => x !== p.id) : [...left, p.id])} />
          <span>{p.name} <small>{p.link !== 'online' ? 'not online' : [
            p.snapshot!.lan.length > 0 && 'Ethernet',
            p.snapshot!.wifi.length > 0 ? 'Wi-Fi' + (p.snapshot!.wifiSsid && ': ' + p.snapshot!.wifiSsid) : 'not on Wi-Fi',
          ].filter(Boolean).join(' · ')}</small></span></label>)}
      </div>
      <p className="note">{chosen.length > 1 && 'One goes first, and the others follow if it can join. '}A Pi that can’t join goes back to the network it was on.</p>
      {moving.length > 0 && <div className="problem warning"><p>{list(moving)} {moving.length > 1 ? 'have' : 'has'} no Ethernet cable, so to see {moving.length > 1 ? 'them' : 'it'} here afterwards this laptop must be on the same network.</p></div>}
      {busy.length > 0 && <div className="problem warning"><p>This can interrupt the server or race timer, so don’t do it while racing.</p></div>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={chosen.length === 0}>{
        chosen.length === 1 ? 'Join on ' + chosen[0]!.name : 'Join on ' + chosen.length + ' Pis'}</button></footer>
    </form>
  </Modal>;
}

export function ShutDownAllDialog({ state, close, started }: { state: AppState; close(): void; started(s: Started): string | void }) {
  const [error, setError] = useState('');
  const on = state.pis.filter(p => p.link === 'online'), off = state.pis.filter(p => !on.includes(p));
  return <Modal title="Shut down all Pis?" onClose={close}>
    <form onSubmit={async e => {
      e.preventDefault();
      const problem = started(await window.api.shutDownAll());
      if (problem) setError(problem); else close();
    }}>
      <p>This shuts down {on.length === 1 ? 'the 1 Pi' : 'all ' + on.length + ' Pis'} now online, the server last. To start them again you’ll have to unplug their power and plug it back in.</p>
      <div className="problem warning"><p>DerbyNet stops for everyone, so don’t do this until the racing’s over.</p></div>
      {off.length > 0 && <p className="note">Not online, so they’ll be left as they are: {off.map(p => p.name).join(', ')}.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button><button className="danger" disabled={on.length === 0}>Shut down all</button></footer>
    </form>
  </Modal>;
}

const CHECK_AFTER_MS = 700;   // since the last change to the branch name

const needs = (c: UpdateCheck) => !c.error && (c.matters || !c.installed);

function updateNote(c: UpdateCheck | undefined): string {
  if (!c) return 'checking…';
  if (c.error) return 'couldn’t check: ' + c.error;
  if (c.matters) return c.behind > 0 ? c.behind + (c.behind === 1 ? ' change' : ' changes') + ' to get' : 'on a different version';
  return c.installed ? 'up to date' : 'downloaded but not installed';
}

export function UpdateDialog({ state, first, close, started }: { state: AppState; first: string | null; close(): void; started(s: Started): string | void }) {
  const [ready] = useState(() => state.pis.filter(p => p.link === 'online' && p.snapshot?.installed));
  const [ids, setIds] = useState(() => ready.filter(p => p.id === first).map(p => p.id));
  const [branch, setBranch] = useState('');
  const [reboot, setReboot] = useState(true);
  const [error, setError] = useState('');
  const [checks, setChecks] = useState<UpdateCheck[] | null>(null);
  const picked = useRef(first !== null);       // by hand, so leave the choice alone
  useEffect(() => {
    let gone = false;
    setChecks(null);
    const timer = setTimeout(async () => {
      const all = await window.api.checkUpdates(ready.map(p => p.id), branch);
      if (gone) return;
      setChecks(all);
      if (!picked.current) setIds(all.filter(needs).map(c => c.piId));
    }, branch ? CHECK_AFTER_MS : 0);
    return () => { gone = true; clearTimeout(timer); };
  }, [branch]);
  const chosen = ready.filter(p => ids.includes(p.id));
  const current = checks !== null && checks.length > 0 && checks.every(c => !c.error && !needs(c));
  return <Modal title="Update DerbyNet" onClose={close}>
    <form onSubmit={async e => {
      e.preventDefault();
      const problem = started(await window.api.startUpdate(chosen.map(p => p.id), branch, reboot));
      if (problem) setError(problem); else close();
    }}>
      <p className="note">Gets the latest version from GitHub and installs it, one Pi at a time with the server last. If one fails, the rest are left alone. The Pis need internet access.</p>
      {current && <div className="problem good" role="status"><b>{ready.length === 1 ? 'It’s up to date' : 'They’re all up to date'}</b><p>You can still tick one to install it again.</p></div>}
      <div className="choices">{state.pis.map(p => <label key={p.id} className="check">
        <input type="checkbox" checked={ids.includes(p.id)} disabled={!ready.some(r => r.id === p.id)}
          onChange={e => { picked.current = true; setIds(e.target.checked ? [...ids, p.id] : ids.filter(x => x !== p.id)); }} />
        <span>{p.name} <small>{!ready.some(r => r.id === p.id) ? (p.link !== 'online' ? 'not online' : 'DerbyNet isn’t installed')
          : (p.snapshot!.version.slice(0, 8) || 'version unknown') + ' · ' + updateNote(checks?.find(c => c.piId === p.id))}</small></span></label>)}
      </div>
      <label><span>Branch <small>(blank keeps the one each Pi is on)</small></span><input name="branch" value={branch} placeholder="master" onChange={e => setBranch(e.target.value)} /></label>
      <label className="check"><input name="reboot" type="checkbox" checked={reboot} onChange={e => setReboot(e.target.checked)} /><span>Restart each Pi afterwards <small>(kiosks need it to use the new version)</small></span></label>
      {chosen.some(p => p.snapshot!.roles.some(r => r === 'server' || r === 'timer')) && <div className="problem warning"><p>This interrupts the server or race timer, so don’t do it while racing.</p></div>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={chosen.length === 0}>{
        chosen.length === 1 ? 'Update ' + chosen[0]!.name : chosen.length === 0 ? (checks ? 'Nothing to update' : 'Checking…') : 'Update ' + chosen.length + ' Pis'}</button></footer>
    </form>
  </Modal>;
}
