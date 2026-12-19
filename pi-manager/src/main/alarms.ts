// Turns the current problems into alarms: when each began, whether it's been
// acknowledged, and a history of those that cleared.

import type { Alarm, Problem } from '../shared/types.ts';

const HISTORY = 200;

// An issue has to stay away this long to count as resolved, so that one that
// comes and goes is announced once, not every time
export const RESOLVED_MS = 120_000;

// Alarms that are degrees of the same issue
const SAME_ISSUE: Record<string, string> = {
  'power-past': 'power', 'warm': 'hot', 'disk-warn': 'disk', 'memory-warn': 'memory', 'missed': 'offline',
};

function issueOf(p: Problem): string {
  const prefix = p.piId === null ? '' : p.piId + ':';
  const what = p.key.slice(prefix.length);
  return prefix + (SAME_ISSUE[what] ?? what);
}

interface Issue { piId: string | null; severity: Problem['severity']; began: number; announced: number; seen: number; acknowledged: boolean }

export class AlarmBook {
  private active = new Map<string, Alarm>();
  private issues = new Map<string, Issue>();
  private history: Alarm[] = [];

  activeKeys(): ReadonlySet<string> {
    return new Set(this.active.keys());
  }

  /**
   * Returns the alarms to announce: one for each new issue, and one more if it
   * goes from a warning to critical.  unknown: Pis we have no current reading
   * of, whose issues can't be assumed to be resolved.
   */
  update(problems: Problem[], now: number, unknown: ReadonlySet<string> = new Set()): Alarm[] {
    for (const [key, issue] of this.issues) {
      if (issue.piId !== null && unknown.has(issue.piId)) issue.seen = now;
      else if (now - issue.seen >= RESOLVED_MS && !problems.some(p => issueOf(p) === key)) this.issues.delete(key);
    }
    const fresh: Alarm[] = [];
    const current = new Set(problems.map(p => p.key));
    for (const p of problems) {
      const key = issueOf(p);
      let issue = this.issues.get(key);
      const announce = !issue || (issue.severity === 'warning' && p.severity === 'critical');
      if (!issue) {
        issue = { piId: p.piId, severity: p.severity, began: now, announced: now, seen: now, acknowledged: false };
        this.issues.set(key, issue);
      } else if (announce) {
        Object.assign(issue, { severity: p.severity, announced: now, acknowledged: false });
      }
      issue.seen = now;
      const shared = { announced: issue.announced, acknowledged: issue.acknowledged };
      let alarm = this.active.get(p.key);
      if (alarm) {
        Object.assign(alarm, p, shared);
      } else {
        // Back before it was resolved: the same alarm, not another one in the history
        const began = issue.began;
        const back = this.history.findIndex(a => a.key === p.key && a.since >= began);
        const since = back < 0 ? now : this.history.splice(back, 1)[0]!.since;
        alarm = { ...p, since, cleared: null, ...shared };
        this.active.set(p.key, alarm);
      }
      if (announce) fresh.push(alarm);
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
      if (key !== null && a.key !== key) continue;
      a.acknowledged = true;
      const issue = this.issues.get(issueOf(a));
      if (issue) issue.acknowledged = true;
    }
  }

  list(): Alarm[] {
    const rank = (a: Alarm) => (a.severity === 'critical' ? 0 : 1);
    return [...[...this.active.values()].sort((a, b) => rank(a) - rank(b) || b.since - a.since), ...this.history]
      .map(a => ({ ...a }));
  }
}
