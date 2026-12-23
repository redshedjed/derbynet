// A Pi's screen: the small picture, and the live view it opens.

import RFB from '@novnc/novnc';
import { useEffect, useRef, useState } from 'react';
import type { PiView, Shot } from '../shared/types.ts';
import { Icon } from './icons.tsx';

const STILL_EVERY_MS = 3000;
const OLD_MS = 90_000;

/** With open, a button for the live view (in the details); without, just a picture (on a card, which opens the details). */
export function Thumbnail({ pi, shot, now, open }: { pi: PiView; shot: Shot | undefined; now: number; open?(): void }) {
  if (!shot) return null;
  const live = pi.link === 'online', cls = 'thumb' + (live && now - shot.at < OLD_MS ? '' : ' old');
  if (!open) return <div className={cls}><img src={shot.image} alt={'The screen of ' + pi.name} /></div>;
  return <button className={cls} disabled={!live} onClick={open}
    title="View the screen" aria-label={'View the screen of ' + pi.name}><img src={shot.image} alt="" /></button>;
}

/** What noVNC takes in place of a WebSocket. */
class Channel {
  binaryType = 'arraybuffer';
  protocol = '';
  readyState = 'open';
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((e: object) => void) | null = null;
  onmessage: ((e: { data: ArrayBufferLike }) => void) | null = null;
  id: string;
  constructor(id: string) { this.id = id; }
  // (It sends views of a buffer that it reuses)
  send(data: Uint8Array): void { window.api.screenInput(this.id, data.slice()); }
  close(): void {
    if (this.readyState !== 'open') return;
    this.readyState = 'closing';
    window.api.closeScreen(this.id);
    setTimeout(() => this.ended());     // a moment later, as a WebSocket would
  }
  ended(): void {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    this.onclose?.({ code: 1000, reason: '', wasClean: true });
  }
}

export function ScreenView({ pi, close }: { pi: PiView; close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null), box = useRef<HTMLDivElement>(null), rfb = useRef<RFB>(null);
  const [mode, setMode] = useState<'opening' | 'live' | 'stills' | 'ended'>('opening');
  const [why, setWhy] = useState('');
  const [image, setImage] = useState('');
  const [viewOnly, setViewOnly] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { dialog.current?.showModal(); }, []);

  useEffect(() => {
    let gone = false, channel: Channel | null = null, early: [string, Uint8Array | null][] | null = [];
    setMode('opening');
    setWhy('');
    const take = (data: Uint8Array | null) => {
      if (data === null) channel!.ended();
      else channel!.onmessage?.({ data: data.slice().buffer });
    };
    const unlisten = window.api.onScreenData((id, data) => {
      if (early) early.push([id, data]);          // before we know our id
      else if (id === channel?.id) take(data);
    });
    void window.api.openScreen(pi.id).then(r => {
      if (gone) { if (r.ok) window.api.closeScreen(r.id); return; }
      if (!r.ok) { setWhy(r.error); setMode('stills'); return; }
      channel = new Channel(r.id);
      const view = new RFB(box.current!, channel, { shared: true });
      let connected = false;
      view.scaleViewport = true;
      view.showDotCursor = true;
      view.background = 'transparent';
      view.addEventListener('connect', () => { connected = true; setMode('live'); view.focus(); });
      view.addEventListener('disconnect', () => {
        rfb.current = null;
        if (gone) return;
        if (!connected) setWhy('The live view didn’t start.');
        setMode(connected ? 'ended' : 'stills');
      });
      rfb.current = view;
      const waiting = early!.filter(([id]) => id === r.id);
      early = null;
      // Once noVNC has attached itself, which it does a moment later
      setTimeout(() => waiting.forEach(([, data]) => take(data)));
    });
    return () => {
      gone = true;
      unlisten();
      rfb.current?.disconnect();
      rfb.current = null;
      channel?.close();
    };
  }, [attempt]);

  useEffect(() => { if (rfb.current) rfb.current.viewOnly = viewOnly; }, [viewOnly, mode]);

  // Without a live view, pictures one after another
  useEffect(() => {
    if (mode !== 'stills') return;
    let gone = false, timer: ReturnType<typeof setTimeout>;
    const next = async () => {
      const r = await window.api.still(pi.id);
      if (gone) return;
      if (r.ok) setImage(r.image); else { setImage(''); setWhy(r.error); }
      timer = setTimeout(() => void next(), STILL_EVERY_MS);
    };
    void next();
    return () => { gone = true; clearTimeout(timer); };
  }, [mode]);

  return <dialog ref={dialog} className="screen" aria-label={'Screen of ' + pi.name} onCancel={e => { e.preventDefault(); close(); }}>
    <header>
      <h2>{pi.name}</h2>
      <span className={'pill ' + (mode === 'live' ? 'ok' : 'unknown')} role="status">{
        mode === 'live' ? 'Live' : mode === 'opening' ? 'Connecting…' : mode === 'ended' ? 'Disconnected' : 'Pictures only'}</span>
      {mode === 'stills' && <p className="note">{why}{image && ' A new picture comes every few seconds.'}</p>}
      <i />
      {mode === 'live' && <label className="check"><input type="checkbox" checked={viewOnly} onChange={e => { setViewOnly(e.target.checked); if (!e.target.checked) rfb.current?.focus(); }} />View only</label>}
      {(mode === 'ended' || mode === 'stills') && <button onClick={() => setAttempt(attempt + 1)}>{mode === 'ended' ? 'Reconnect' : 'Try the live view again'}</button>}
      <button className="ghost" onClick={close} aria-label="Close the screen"><Icon name="close" /></button>
    </header>
    <div className="screen-body">
      <div className="vnc" ref={box} hidden={mode === 'stills' || mode === 'ended'} />
      {mode === 'stills' && image && <img src={image} alt={'Screen of ' + pi.name} />}
    </div>
  </dialog>;
}
