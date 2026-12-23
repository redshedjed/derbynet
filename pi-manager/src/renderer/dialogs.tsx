import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Alarm, AppState, Found, Limits, PiForm, PiView, Settings, TestResult } from '../shared/types.ts';
import { Icon } from './icons.tsx';
import { clock } from './text.ts';

export function Modal({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}>
    <header><h2>{title}</h2><button className="ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>
    {children}
  </dialog>;
}

export function PiDialog({ state, pi, close }: { state: AppState; pi: PiView | null; close(): void }) {
  const [host, setHost] = useState(pi?.host ?? '');
  const [label, setLabel] = useState(pi && pi.name !== pi.snapshot?.hostname && pi.name !== pi.host ? pi.name : '');
  const [own, setOwn] = useState(pi?.ownLogin ?? !state.defaults.hasPassword);
  const [username, setUsername] = useState(pi?.ownLogin ? pi.username : '');
  const [password, setPassword] = useState('');
  const [test, setTest] = useState<TestResult | null>(null);
  const [busy, setBusy] = useState<'' | 'test' | 'find'>('');
  const [error, setError] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [removing, setRemoving] = useState(false);
  const form: PiForm = { host, label, ...(own ? { login: { username, password } } : {}) };
  // A test result only holds for what was tested
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setTest(null); setError(''); };

  const tryIt = async (): Promise<TestResult> => {
    setBusy('test');
    setError('');
    const r = await window.api.test(form, pi?.id);
    setTest(r);
    setBusy('');
    return r;
  };
  const save = async () => {
    let r;
    if (pi) {
      r = await window.api.editPi(pi.id, form);   // (even if it's off just now)
    } else {
      const t = test?.ok ? test : await tryIt();
      if (!t.ok) return;
      r = await window.api.addPi(form, t);
    }
    if (r.ok) close(); else setError(r.error);
  };

  return <Modal title={pi ? 'Edit ' + pi.name : 'Add a Pi'} onClose={close}>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      {!pi && <section className="finder">
        <button type="button" disabled={busy !== ''} onClick={async () => {
          setBusy('find');
          setFound(await window.api.discover());
          setBusy('');
        }}><Icon name="search" size={16} />{busy === 'find' ? 'Searching…' : 'Search this network'}</button>
        {found && <ul>
          {found.length === 0 && <li className="note">None found. Check that SSH is on, or type its address below.</li>}
          {found.map(f => <li key={f.host + f.name}>
            <button type="button" disabled={f.known} className={f.host === host ? 'picked' : ''} onClick={() => change(setHost)(f.host)}>
              <b>{f.name || f.host}</b>
              <span>{f.name ? f.host : 'Answers SSH; may be a Pi'}{f.roles && ' · ' + f.roles}{f.known && ' · already added'}</span>
            </button></li>)}
        </ul>}
      </section>}
      <label>Address or host name
        <input name="host" autoFocus={!pi} required value={host} placeholder="192.168.1.20 or derby-server.local" onChange={e => change(setHost)(e.target.value)} /></label>
      <label><span>Display name <small>(optional; normally its host name)</small></span>
        <input name="label" value={label} onChange={e => setLabel(e.target.value)} /></label>
      <label className="check"><input name="own" type="checkbox" checked={own} onChange={e => change(setOwn)(e.target.checked)} />Use a different login for this Pi</label>
      {own ? <div className="pair">
        <label>User name<input name="username" required value={username} autoComplete="off" onChange={e => change(setUsername)(e.target.value)} /></label>
        <label>Password<input name="password" type="password" value={password} autoComplete="off" placeholder={pi?.ownLogin ? 'Unchanged' : ''} onChange={e => change(setPassword)(e.target.value)} /></label>
      </div> : <p className="note">{state.defaults.hasPassword
        ? <>Uses the default login, <b>{state.defaults.username}</b>.</>
        : 'No default login is saved yet. Set one in Settings, or tick the box above.'}</p>}
      {!pi && <p className="note">The login is sent to whatever answers at that address, so add Pis only on a network you trust. After that, the app recognizes each Pi and refuses an impostor.</p>}
      {test && <div className={'problem ' + (!test.ok ? 'critical' : test.sudoOk ? 'good' : 'warning')} role="status">
        <b>{test.ok ? 'Connected to ' + test.hostname : pi ? 'Connection failed' : 'Can’t add it'}</b>
        <p>{test.ok ? (test.model || 'Not a recognized Pi model') + (test.roles.length ? ' · ' + test.roles.join(', ') : '') : test.error}</p>
        {test.ok && !test.sudoOk && <p>This login can’t use sudo, so the Pi can be watched but not managed.</p>}
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
      <footer>
        {pi && (removing
          ? <><span>Remove it from this list?</span><button type="button" className="danger" onClick={async () => { await window.api.removePi(pi.id); close(); }}>Remove</button></>
          : <button type="button" className="ghost" onClick={() => setRemoving(true)}>Remove…</button>)}
        <i />
        <button type="button" disabled={busy !== '' || !host} onClick={() => void tryIt()}>{busy === 'test' ? 'Testing…' : 'Test connection'}</button>
        <button className="primary" disabled={busy !== ''}>{pi ? 'Save' : 'Add'}</button>
      </footer>
    </form>
  </Modal>;
}

const LIMITS: [string, [keyof Limits, string][]][] = [
  ['Temperature (°C)', [['tempWarn', 'Warning'], ['tempCrit', 'Critical']]],
  ['Standby copy age (seconds)', [['syncWarnSec', 'Warning'], ['syncCritSec', 'Critical']]],
  ['SD card used (%)', [['diskWarn', 'Warning'], ['diskCrit', 'Critical']]],
  ['Memory used (%)', [['memWarn', 'Warning'], ['memCrit', 'Critical']]],
  ['Offline for (seconds)', [['offlineSec', 'Critical']]],
  ['Weak Wi-Fi (dBm)', [['wifiWarnDbm', 'Warning']]],
];

export function SettingsDialog({ state, close }: { state: AppState; close(): void }) {
  const [s, setS] = useState<Settings>(() => structuredClone(state.settings));
  const [username, setUsername] = useState(state.defaults.username);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const save = async () => {
    const r = await window.api.setSettings(s);
    if (!r.ok) return setError(r.error);
    if (password || username !== state.defaults.username) {
      const d = await window.api.setDefaults({ username, password });
      if (!d.ok) return setError(d.error);
    }
    close();
  };
  return <Modal title="Settings" onClose={close}>
    <form onSubmit={e => { e.preventDefault(); void save(); }}>
      <h3>Default login for the Pis</h3>
      <div className="pair">
        <label>User name<input name="username" value={username} autoComplete="off" onChange={e => setUsername(e.target.value)} /></label>
        <label>Password<input name="password" type="password" value={password} autoComplete="off" placeholder={state.defaults.hasPassword ? 'Saved' : ''} onChange={e => setPassword(e.target.value)} /></label>
      </div>
      <p className="note">Saved on this laptop, encrypted for your Windows login. Pis with their own login don’t use it.</p>
      <h3>Alarms</h3>
      <label className="check"><input type="checkbox" checked={s.sound} onChange={e => setS({ ...s, sound: e.target.checked })} />Sound an alarm, once, for each new critical problem</label>
      <label className="check"><input type="checkbox" checked={s.notifications} onChange={e => setS({ ...s, notifications: e.target.checked })} />Show Windows notifications for critical problems</label>
      <h3>Screens</h3>
      <label className="check"><input type="checkbox" checked={s.screens} onChange={e => setS({ ...s, screens: e.target.checked })} />Show small pictures of the Pis’ screens</label>
      <h3>Limits</h3>
      <div className="limits">
        {LIMITS.map(([name, fields]) => <fieldset key={name}><legend>{name}</legend>
          {fields.map(([key, label]) => <label key={key}>{label}
            <input type="number" required value={Number.isNaN(s.limits[key]) ? '' : s.limits[key]}
              onChange={e => setS({ ...s, limits: { ...s.limits, [key]: e.target.valueAsNumber } })} /></label>)}
        </fieldset>)}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <footer><i /><button type="button" onClick={close}>Cancel</button><button className="primary">Save</button></footer>
    </form>
  </Modal>;
}

export function AlarmsDialog({ state, close, setSync }: { state: AppState; close(): void; setSync(): void }) {
  const name = (a: Alarm) => a.piId === null ? 'All Pis' : state.pis.find(p => p.id === a.piId)?.name ?? 'Removed Pi';
  const active = state.alarms.filter(a => a.cleared === null), past = state.alarms.filter(a => a.cleared !== null);
  const row = (a: Alarm) => <div key={a.key + a.since} className={'problem ' + a.severity + (a.cleared ? ' past' : '')}>
    <b>{name(a)}: {a.title}</b><p>{a.detail}</p>
    <small>{clock(a.since)}{a.cleared && ' to ' + clock(a.cleared)}{a.acknowledged && ' · acknowledged'}</small>
    {a.cleared === null && a.key.endsWith(':sync-password') && <button onClick={setSync}>Set the sync password…</button>}
    {a.cleared === null && !a.acknowledged && <button onClick={() => void window.api.acknowledge(a.key)}>Acknowledge</button>}
  </div>;
  return <Modal title="Alarms" onClose={close} wide>
    <div className="scroll">
      {active.some(a => !a.acknowledged) && <button className="ack-all" onClick={() => void window.api.acknowledge(null)}>Acknowledge all</button>}
      <h3>Now</h3>{active.length ? active.map(row) : <p className="note">No problems.</p>}
      <h3>Cleared since the app started</h3>{past.length ? past.map(row) : <p className="note">None.</p>}
    </div>
  </Modal>;
}
