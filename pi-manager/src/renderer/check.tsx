// The pre-race check, which keeps itself up to date while it's open.

import { preRaceCheck, type CheckItem } from '../shared/check.ts';
import type { AppState } from '../shared/types.ts';
import { Modal } from './dialogs.tsx';
import { Icon } from './icons.tsx';

const ORDER = { fail: 0, warn: 1, pass: 2 };
const LOOK = { fail: ['critical', 'failed', 'Problem'], warn: ['warning', 'failed', 'Worth a look'], pass: ['ok', 'done', 'Fine'] } as const;

export function CheckDialog({ state, now, close, setSync, update }: { state: AppState; now: number; close(): void; setSync(): void; update(): void }) {
  const items = preRaceCheck(state, now).sort((a, b) => ORDER[a.result] - ORDER[b.result]);
  const count = (r: CheckItem['result']) => items.filter(i => i.result === r).length, fails = count('fail'), warns = count('warn');
  return <Modal title="Pre-race check" onClose={close} wide>
    <div className="scroll">
      <p className={'verdict ' + (fails ? 'critical' : warns ? 'warning' : 'ok')} role="status">{
        fails ? fails + (fails === 1 ? ' problem' : ' problems') + ' to fix before racing' : warns ? 'Ready to race, with ' + warns + (warns === 1 ? ' thing' : ' things') + ' worth a look' : 'Ready to race'}</p>
      <ul className="checks">{items.map(i => <li key={i.title} className={LOOK[i.result][0]}>
        <span title={LOOK[i.result][2]}><Icon name={LOOK[i.result][1]} /></span>
        <div><b>{i.title}</b>{i.detail && <p>{i.detail}</p>}</div>
        {i.fix === 'sync-password' && <button onClick={setSync}>Set it…</button>}
        {i.fix === 'update' && <button onClick={update}>Update…</button>}
      </li>)}</ul>
      <p className="note">This can’t see the track itself: run a test heat to check the start gate, lanes and displays.</p>
    </div>
  </Modal>;
}
