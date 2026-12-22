import type { ReactNode } from 'react';

const PATHS: Record<string, ReactNode> = {
  server: <><rect x="3" y="4" width="18" height="7" rx="1.5" /><rect x="3" y="13" width="18" height="7" rx="1.5" /><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6" /></>,
  standby: <path d="M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5" />,
  timer: <><circle cx="12" cy="13.5" r="7.5" /><path d="M12 9.5v4l2.5 1.5M9.5 2.5h5M12 2.5V6" /></>,
  kiosk: <><rect x="2.5" y="4" width="19" height="12.5" rx="1.5" /><path d="M8.5 20.5h7M12 16.5v4" /></>,
  video: <><rect x="2.5" y="6.5" width="12.5" height="11" rx="2" /><path d="m15 11 6.5-3.5v9L15 13" /></>,
  bell: <path d="M6 10a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 15 6 10M10 20a2 2 0 0 0 4 0" />,
  mute: <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5" />,
  sound: <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  terminal: <><rect x="2.5" y="4" width="19" height="16" rx="2" /><path d="m6.5 9 3 3-3 3M12.5 15.5h5" /></>,
  screen: <><rect x="2.5" y="4" width="19" height="12.5" rx="1.5" /><path d="M8.5 20.5h7M12 16.5v4" /></>,
  down: <path d="m6 9.5 6 6 6-6" />,
  up: <path d="m6 14.5 6-6 6 6" />,
  running: <path d="M12 3.5a8.5 8.5 0 1 1-8.5 8.5" />,
  done: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  failed: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5.5M12 16.2v.1" /></>,
  minimize: <path d="M6 18h12" />,
  maximize: <rect x="5.5" y="5.5" width="13" height="13" rx="1.5" />,
  restore: <><rect x="5" y="8.5" width="10.5" height="10.5" rx="1.5" /><path d="M8.5 8.5V6.5A1.5 1.5 0 0 1 10 5h7.5A1.5 1.5 0 0 1 19 6.5V14a1.5 1.5 0 0 1-1.5 1.5h-2" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  pencil: <path d="M14.5 5.5l4 4M4 20l1-4.5L16 4.5a2.1 2.1 0 0 1 3 3L8 18.5z" />,
  eraser: <path d="M8.5 19.5 3.8 14.8a1.8 1.8 0 0 1 0-2.6l8.4-8.4a1.8 1.8 0 0 1 2.6 0l4.4 4.4a1.8 1.8 0 0 1 0 2.6l-8.8 8.7zM8.5 19.5H20M9 9l6 6" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{PATHS[name]}</svg>;
}

/** A Raspberry Pi board, seen from above; its light shows the Pi's state. */
export function Board({ size = 64 }: { size?: number }) {
  return <svg className="board" width={size} height={size * 0.72} viewBox="0 0 100 72" aria-hidden="true">
    <rect className="pcb" x="3" y="4" width="88" height="64" rx="6" />
    <g className="pins">{Array.from({ length: 12 }, (_, i) =>
      <rect key={i} x={14 + i * 4.6} y="8.5" width="2.6" height="5.5" rx=".6" />)}</g>
    <rect className="chip" x="31" y="25" width="21" height="21" rx="2" />
    <rect className="chip" x="58" y="27" width="12" height="15" rx="1.5" />
    <g className="ports">
      <rect x="78" y="10" width="19" height="14" rx="1.5" />
      <rect x="78" y="28" width="19" height="14" rx="1.5" />
      <rect x="78" y="47" width="19" height="15" rx="1.5" />
      <rect x="18" y="60" width="9" height="8" rx="1" />
      <rect x="33" y="60" width="8" height="8" rx="1" />
      <rect x="46" y="60" width="8" height="8" rx="1" />
    </g>
    <circle className="led" cx="13" cy="46" r="4.5" />
  </svg>;
}
