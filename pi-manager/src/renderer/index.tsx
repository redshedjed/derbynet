import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Action, Api, AppState, JobView, Shot, Started } from '../shared/types.ts';
import { AskDialog, Menu, ShutDownAllDialog, SyncDialog, UpdateDialog, WifiDialog, type Ask } from './actions.tsx';
import { CheckDialog } from './check.tsx';
import { AlarmsDialog, PiDialog, SettingsDialog } from './dialogs.tsx';
import { Dock, type TermTab } from './dock.tsx';
import { Board, Icon } from './icons.tsx';
import { Card, Details } from './pis.tsx';
import { ScreenView } from './screen.tsx';
import { worst } from './text.ts';

declare global { interface Window { api: Api } }
const api = window.api;

/** Three short tones. */
function beep(): void {
  const ctx = new AudioContext();
  [0, 0.22, 0.44].forEach((t, i) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain(), at = ctx.currentTime + t;
    osc.frequency.value = i === 1 ? 660 : 880;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.25, at + 0.02);
    gain.gain.linearRampToValueAtTime(0, at + 0.17);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.18);
  });
  setTimeout(() => void ctx.close(), 1000);
}

function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'add' | 'edit' | 'settings' | 'alarms' | 'update' | 'sync' | 'wifi' | 'check' | 'shutdown-all' | Ask | null>(null);
  const [updating, setUpdating] = useState<string | null>(null);   // the Pi to update; null for all
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [terminals, setTerminals] = useState<TermTab[]>([]);
  const [tab, setTab] = useState<string | null>(null);
  const [oops, setOops] = useState('');
  const [shots, setShots] = useState<Record<string, Shot>>({});
  const [viewing, setViewing] = useState<string | null>(null);     // the Pi whose screen is open
  useEffect(() => {
    // (It's sent at least every 2 seconds, so this keeps "seen ... ago" right too)
    api.onState(s => { setState(s); setNow(Date.now()); });
    api.onJobs(setJobs);
    api.onScreens(setShots);
    void api.getState().then(setState);
    void api.getScreens().then(setShots);
  }, []);

  const active = state?.alarms.filter(a => a.cleared === null) ?? [];
  const ringing = active.filter(a => a.severity === 'critical' && !a.acknowledged);
  // Once for each new issue
  const latest = Math.max(0, ...ringing.map(a => a.announced)), sounded = useRef(0);
  useEffect(() => {
    if (latest <= sounded.current) return;
    sounded.current = latest;
    if (state!.settings.sound) beep();
  }, [latest]);

  if (!state) return null;
  const { pis, settings, defaults } = state;
  const pi = pis.find(p => p.id === selected) ?? null;
  const critical = active.filter(a => a.severity === 'critical').length, warnings = active.length - critical;
  const banner = [...active.filter(a => a.piId === null), ...ringing.filter(a => a.piId !== null)];
  const close = () => setDialog(null);
  /** Shows the job, or returns why there isn't one. */
  const started = (r: Started): string | void => {
    if (!r.ok) return r.error;
    if (!r.quiet) setTab(r.id);
  };
  const tabs = jobs.filter(j => !j.quiet), stuck = jobs.filter(j => j.quiet && j.status === 'failed');
  const setSync = () => setDialog('sync');
  const updateAll = () => { setUpdating(null); setDialog('update'); };
  const shotOf = (id: string) => settings.screens ? shots[id] : undefined;
  const viewed = pis.find(p => p.id === viewing);
  const run = async (piId: string, action: Action) => setOops(started(await api.start(piId, action)) ?? '');
  const openTerminal = (piId: string, name: string, editConfig = false) => {
    const t = { key: crypto.randomUUID(), piId, editConfig, name: editConfig ? name + ': settings file' : name };
    setTerminals([...terminals, t]);
    setTab(t.key);
  };

  return <div className="app">
    <nav>
      <h1>DerbyNet <span>Pi Manager</span></h1>
      {pis.length > 0 && <p>{pis.filter(p => p.link === 'online').length} of {pis.length} online</p>}
      <i />
      <button className={'alarm ' + (active.length ? worst(active) : '')} onClick={() => setDialog('alarms')}><Icon name="bell" />
        {active.length === 0 ? 'No alarms' : [critical > 0 && critical + ' critical', warnings > 0 && warnings + (warnings === 1 ? ' warning' : ' warnings')].filter(Boolean).join(', ')}</button>
      <button className="ghost" title={settings.sound ? 'Alarm sound is on' : 'Alarm sound is off'} aria-label={settings.sound ? 'Turn alarm sound off' : 'Turn alarm sound on'}
        onClick={() => void api.setSettings({ ...settings, sound: !settings.sound })}><Icon name={settings.sound ? 'sound' : 'mute'} /></button>
      <button className="ghost" title="Settings" aria-label="Settings" onClick={() => setDialog('settings')}><Icon name="settings" /></button>
      {pis.length > 0 && <Menu label="Manage" items={[
        { text: 'Pre-race check…', run: () => setDialog('check') },
        null,
        { text: 'Update DerbyNet on the Pis…', run: updateAll },
        { text: 'Set the sync password…', run: setSync },
        { text: 'Join a Wi-Fi network…', run: () => setDialog('wifi') },
        null,
        { text: 'Shut down all Pis…', danger: true, run: () => setDialog('shutdown-all') },
      ]} />}
      <button className="primary" onClick={() => setDialog('add')}><Icon name="plus" size={16} />Add a Pi</button>
    </nav>
    {banner.length > 0 && <div className={'banner ' + worst(banner)} role="alert">
      <div>
        {banner.slice(0, 3).map(a => <p key={a.key}><b>{a.piId === null ? a.title : pis.find(p => p.id === a.piId)?.name + ': ' + a.title}.</b> {a.detail}{a.key.endsWith(':sync-password') && <> <button className="link" onClick={setSync}>Set the sync password</button></>}</p>)}
        {banner.length > 3 && <p>And {banner.length - 3} more.</p>}
      </div>
      {ringing.length > 0 && <button onClick={() => void api.acknowledge(null)}>Acknowledge all</button>}
    </div>}
    {stuck.map(j => <div key={j.id} className="banner warning" role="alert"><div><b>{j.title} failed.</b> {j.output.trim().split('\n').at(-1)}</div><button onClick={() => void api.dismissJob(j.id)}>Close</button></div>)}
    {oops && <div className="banner warning" role="alert"><div>{oops}</div><button onClick={() => setOops('')}>Close</button></div>}
    <main>
      {pis.length === 0
        ? <section className="empty"><Board size={150} /><h2>No Pis yet</h2>
          <p>{defaults.hasPassword ? 'Search the network for your Pis, or add one by its address.' : 'First save the login your Pis share. You can give any Pi its own later.'}</p>
          <button className="primary" onClick={() => setDialog(defaults.hasPassword ? 'add' : 'settings')}>{defaults.hasPassword ? 'Find a Pi' : 'Set the default login'}</button></section>
        : <div className="grid">{pis.map(p => <Card key={p.id} pi={p} selected={p.id === selected} now={now} shot={shotOf(p.id)} open={() => setSelected(p.id)} view={() => setViewing(p.id)} />)}</div>}
      {pi && <Details key={pi.id} pi={pi} now={now} shot={shotOf(pi.id)} view={() => setViewing(pi.id)} close={() => setSelected(null)} edit={() => setDialog('edit')}
        run={a => void run(pi.id, a)} ask={setDialog} update={() => { setUpdating(pi.id); setDialog('update'); }} terminal={() => openTerminal(pi.id, pi.name)}
        editConfig={() => openTerminal(pi.id, pi.name, true)} setSync={setSync} />}
    </main>
    <Dock terminals={terminals} jobs={tabs} active={tab} setActive={setTab} closeTerminal={key => {
      setTerminals(terminals.filter(t => t.key !== key));
      if (tab === key) setTab(null);
    }} />
    {dialog === 'add' && <PiDialog state={state} pi={null} close={close} />}
    {dialog === 'edit' && pi && <PiDialog state={state} pi={pi} close={close} />}
    {(dialog === 'roles' || dialog === 'promote' || dialog === 'reboot' || dialog === 'shutdown') && pi
      && <AskDialog ask={dialog} pi={pi} state={state} close={close} started={started} />}
    {dialog === 'update' && <UpdateDialog state={state} first={updating} close={close} started={started} />}
    {dialog === 'sync' && <SyncDialog state={state} close={close} started={started} />}
    {dialog === 'wifi' && <WifiDialog state={state} close={close} started={started} />}
    {dialog === 'check' && <CheckDialog state={state} now={now} close={close} setSync={setSync} update={updateAll} />}
    {dialog === 'shutdown-all' && <ShutDownAllDialog state={state} close={close} started={started} />}
    {viewed && <ScreenView key={viewed.id} pi={viewed} close={() => setViewing(null)} />}
    {dialog === 'settings' && <SettingsDialog state={state} close={close} />}
    {dialog === 'alarms' && <AlarmsDialog state={state} close={close} setSync={setSync} />}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
