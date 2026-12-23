// The panel along the bottom: terminals, and the output of what's being done to the Pis.

import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { JobView } from '../shared/types.ts';
import { Icon } from './icons.tsx';

export interface TermTab { key: string; piId: string; name: string; editConfig: boolean }

function TerminalView({ tab, shown }: { tab: TermTab; shown: boolean }) {
  const box = useRef<HTMLDivElement>(null), term = useRef<Terminal>(null), fit = useRef<FitAddon>(null);
  useEffect(() => {
    const t = new Terminal({
      fontFamily: '"Cascadia Mono", Consolas, monospace', fontSize: 14, cursorBlink: true, scrollback: 5000,
      theme: { background: '#0a0d12', foreground: '#e8edf3', cursor: '#58a6ff', selectionBackground: '#2d4f7c' },
    });
    const f = new FitAddon();
    term.current = t;
    fit.current = f;
    t.loadAddon(f);
    t.open(box.current!);
    f.fit();
    // As in Windows Terminal: Ctrl+V pastes, and Ctrl+C copies if anything's selected
    t.attachCustomKeyEventHandler(e => !(e.ctrlKey && !e.altKey && (e.code === 'KeyV' || (e.code === 'KeyC' && (e.shiftKey || t.hasSelection())))));

    let id: string | null = null, state: 'opening' | 'open' | 'closed' = 'opening', gone = false;
    let early: [string, string | null][] = [];    // what comes before we know our id
    const show = (data: string | null) => {
      if (data !== null) return t.write(data);
      state = 'closed';
      id = null;
      t.write('\r\n\x1b[33m' + (tab.editConfig ? 'Closed. Press Enter to open the file again.' : 'Disconnected. Press Enter to reconnect.') + '\x1b[0m\r\n');
    };
    const unlisten = window.api.onTerminal((from, data) => {
      if (state === 'opening') early.push([from, data]);
      else if (from === id) show(data);
    });
    const connect = async () => {
      state = 'opening';
      early = [];
      t.write('Connecting to ' + tab.name + '…\r\n');
      const r = await window.api.openTerminal(tab.piId, t.cols, t.rows, tab.editConfig);
      if (gone) { if (r.ok) window.api.closeTerminal(r.id); return; }
      if (!r.ok) {
        state = 'closed';
        t.write('\x1b[31m' + r.error + '\x1b[0m\r\nPress Enter to try again.\r\n');
        return;
      }
      id = r.id;
      state = 'open';
      window.api.terminalResize(id, t.cols, t.rows);
      for (const [from, data] of early) if (from === r.id) show(data);
    };
    t.onData(data => {
      if (id !== null) window.api.terminalInput(id, data);
      else if (state === 'closed' && data === '\r') void connect();
    });
    t.onResize(({ cols, rows }) => { if (id !== null) window.api.terminalResize(id, cols, rows); });
    const sizer = new ResizeObserver(() => { if (box.current?.offsetHeight) f.fit(); });
    sizer.observe(box.current!);
    void connect();
    return () => {
      gone = true;
      unlisten();
      sizer.disconnect();
      if (id !== null) window.api.closeTerminal(id);
      t.dispose();
    };
  }, []);
  useEffect(() => { if (shown) { fit.current?.fit(); term.current?.focus(); } }, [shown]);
  return <div className="term" ref={box} hidden={!shown} />;
}

function JobOutput({ job }: { job: JobView }) {
  const ref = useRef<HTMLPreElement>(null), atEnd = useRef(true);
  useLayoutEffect(() => {
    if (atEnd.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [job.output]);
  return <pre ref={ref} tabIndex={0} aria-label={job.title} onScroll={e => {
    const p = e.currentTarget;
    atEnd.current = p.scrollTop + p.clientHeight > p.scrollHeight - 30;
  }}>{job.output || 'Connecting…'}</pre>;
}

const JOB_STATUS = { running: 'Working', done: 'Done', failed: 'Failed' };

export function Dock({ terminals, jobs, active, setActive, closeTerminal }: {
  terminals: TermTab[]; jobs: JobView[]; active: string | null; setActive(key: string | null): void; closeTerminal(key: string): void;
}) {
  const [tall, setTall] = useState(false);
  // Its height once dragged, kept for next time; until then, as the style sheet says
  const [height, setHeight] = useState<number | null>(() => Number(localStorage.getItem('dock-height')) || null);
  const strip = useRef<HTMLDivElement>(null), last = useRef<string | null>(null), self = useRef<HTMLElement>(null);
  if (active !== null) last.current = active;
  // With many tabs, keep the one that's open in sight
  useEffect(() => { strip.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [active, terminals.length, jobs.length]);
  if (terminals.length + jobs.length === 0) return null;
  const keys = [...terminals.map(t => t.key), ...jobs.map(j => j.id)];
  const job = jobs.find(j => j.id === active);
  const open = job !== undefined || terminals.some(t => t.key === active);
  const tab = (key: string, icon: string, name: string, status: string, close?: () => void) =>
    <span key={key} className={'tab ' + status + (key === active ? ' active' : '')}>
      <button aria-pressed={key === active} onClick={() => setActive(key === active ? null : key)}><Icon name={icon} size={15} />{name}</button>
      {close && <button className="ghost" aria-label={'Close ' + name} onClick={close}><Icon name="close" size={13} /></button>}
    </span>;
  /** Between a strip of terminal and all the room below the top bar. */
  const resize = (h: number) => {
    const top = document.querySelector('nav')?.getBoundingClientRect().bottom ?? 0;
    const room = innerHeight - top;
    setTall(false);
    setHeight(Math.round(Math.max(Math.min(120, room), Math.min(h, room))));
  };
  const keep = () => { if (self.current) localStorage.setItem('dock-height', String(self.current.offsetHeight)); };
  return <section ref={self} className={'dock' + (open ? ' open' : '') + (tall ? ' tall' : '')} aria-label="Terminals and progress"
    style={open && !tall && height !== null ? { height } : undefined}>
    {open && <div className="splitter" role="separator" aria-orientation="horizontal" aria-label="Resize the panel" tabIndex={0}
      title="Drag to resize"
      onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(innerHeight - e.clientY); }}
      onPointerUp={keep}
      onKeyDown={e => {
        const by = e.key === 'ArrowUp' ? 30 : e.key === 'ArrowDown' ? -30 : 0;
        if (!by || !self.current) return;
        e.preventDefault();
        resize(self.current.offsetHeight + by);
        setTimeout(keep);
      }} />}
    <div className="tabs">
      <div className="strip" ref={strip}>
      {terminals.map(t => tab(t.key, 'terminal', t.name, '', () => closeTerminal(t.key)))}
      {jobs.map(j => tab(j.id, j.status, j.title, j.status, j.status === 'running' ? undefined : () => void window.api.dismissJob(j.id)))}
      </div>
      {job && <span className={'job-status ' + job.status} role="status">{JOB_STATUS[job.status]}</span>}
      {job?.canStop && job.status === 'running' && <button onClick={() => void window.api.stopJob(job.id)}>Stop after this Pi</button>}
      {open ? <>
        <button className="ghost" title="Minimize" aria-label="Minimize the panel" onClick={() => setActive(null)}><Icon name="minimize" size={16} /></button>
        <button className="ghost" title={tall ? 'Smaller' : 'Bigger'} aria-label={tall ? 'Make the panel smaller' : 'Make the panel bigger'} onClick={() => setTall(!tall)}><Icon name={tall ? 'restore' : 'maximize'} size={16} /></button>
      </> : <button className="ghost" title="Show" aria-label="Show the panel" onClick={() => setActive(keys.find(k => k === last.current) ?? keys.at(-1)!)}><Icon name="up" size={16} /></button>}
    </div>
    <div className="dock-body">
      {terminals.map(t => <TerminalView key={t.key} tab={t} shown={t.key === active} />)}
      {job && <JobOutput key={job.id} job={job} />}
    </div>
  </section>;
}
