// Turns the current problems into alarms: when each began, whether it's been
// acknowledged, and a history of those that cleared.

import type { Alarm, Problem } from '../shared/types.ts';

const HISTORY = 200;

export class AlarmBook {
  private active = new Map<string, Alarm>();
  private history: Alarm[] = [];

  activeKeys(): ReadonlySet<string> {
    return new Set(this.active.keys());
  }

  /** Returns the alarms that are new. */
  update(problems: Problem[], now: number): Alarm[] {
    const fresh: Alarm[] = [];
    const current = new Set(problems.map(p => p.key));
    for (const p of problems) {
      const was = this.active.get(p.key);
      if (was) {
        Object.assign(was, p);
      } else {
        const alarm: Alarm = { ...p, since: now, cleared: null, acknowledged: false };
        this.active.set(p.key, alarm);
        fresh.push(alarm);
      }
    }
    for (const [key, alarm] of this.active) {
      if (!current.has(key)) {
        this.active.delete(key);
        this.history.unshift({ ...alarm, cleared: now });
      }
    }
    this.history.length = Math.min(this.history.length, HISTORY);
    return fresh;
  }

  acknowledge(key: string | null): void {
    for (const a of this.active.values()) {
      if (key === null || a.key === key) a.acknowledged = true;
    }
  }

  list(): Alarm[] {
    const rank = (a: Alarm) => (a.severity === 'critical' ? 0 : 1);
    return [...[...this.active.values()].sort((a, b) => rank(a) - rank(b) || b.since - a.since), ...this.history]
      .map(a => ({ ...a }));
  }
}
