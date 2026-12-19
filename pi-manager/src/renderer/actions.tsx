// The things that can be done to the Pis: the menu, and the dialogs that ask first.

import { useEffect, useRef, useState } from 'react';
import { currentServer, roleAdvice } from '../shared/advice.ts';
import { ROLES, type Action, type AppState, type PiView, type Started } from '../shared/types.ts';
import { Modal } from './dialogs.tsx';
import { Icon } from './icons.tsx';
import { ago, roleName } from './text.ts';

export type Ask = 'roles' | 'promote' | 'reboot' | 'shutdown';

export function Menu({ label, items }: { label: string; items: ({ text: string; danger?: boolean; off?: boolean; run(): void } | null)[] }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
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
    {open && <div role="menu">{items.map((it, i) => it === null ? <hr key={i} />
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
        <input name="sync" type="password" autoComplete="off" value={password} onChange={e => setPassword(e.target.value)} /></label>}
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

export function UpdateDialog({ state, first, close, started }: { state: AppState; first: string | null; close(): void; started(s: Started): string | void }) {
  const ready = state.pis.filter(p => p.link === 'online' && p.snapshot?.installed);
  const [ids, setIds] = useState(() => ready.filter(p => first === null || p.id === first).map(p => p.id));
  const [branch, setBranch] = useState('');
  const [reboot, setReboot] = useState(true);
  const [error, setError] = useState('');
  const chosen = ready.filter(p => ids.includes(p.id));
  return <Modal title="Update DerbyNet" onClose={close}>
    <form onSubmit={async e => {
      e.preventDefault();
      const problem = started(await window.api.startUpdate(chosen.map(p => p.id), branch, reboot));
      if (problem) setError(problem); else close();
    }}>
      <p className="note">Gets the latest version from GitHub and installs it, one Pi at a time with the server last. If one fails, the rest are left alone. The Pis need internet access.</p>
      <div className="choices">{state.pis.map(p => <label key={p.id} className="check">
        <input type="checkbox" checked={ids.includes(p.id) && ready.includes(p)} disabled={!ready.includes(p)}
          onChange={e => setIds(e.target.checked ? [...ids, p.id] : ids.filter(x => x !== p.id))} />
        <span>{p.name} <small>{p.link !== 'online' ? 'not online' : !p.snapshot?.installed ? 'DerbyNet isn’t installed' : (p.snapshot.version.slice(0, 8) || 'version unknown') + ' · ' + (p.snapshot.roles.map(roleName).join(', ') || 'no roles')}</small></span></label>)}
      </div>
      <label><span>Branch <small>(blank keeps the one each Pi is on)</small></span><input name="branch" value={branch} placeholder="master" onChange={e => setBranch(e.target.value)} /></label>
      <label className="check"><input name="reboot" type="checkbox" checked={reboot} onChange={e => setReboot(e.target.checked)} /><span>Restart each Pi afterwards <small>(kiosks need it to use the new version)</small></span></label>
      {chosen.some(p => p.snapshot!.roles.some(r => r === 'server' || r === 'timer')) && <div className="problem warning"><p>This interrupts the server or race timer, so don’t do it while racing.</p></div>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={chosen.length === 0}>{chosen.length === 1 ? 'Update ' + chosen[0]!.name : 'Update ' + chosen.length + ' Pis'}</button></footer>
    </form>
  </Modal>;
}
