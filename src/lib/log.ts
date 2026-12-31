import type { DatabaseSync } from 'node:sqlite';
import type { Args, Change } from '../policy/decide.js';
import { mask } from './mask.js';

export type Outcome = 'allowed' | 'approved' | 'waiting' | 'refused' | 'blocked';
export type LogEntry = {
  id: number; at: number; tool: string; args: string; before: number | null; after: number | null;
  outcome: Outcome; rule: string; approval_id: string | null; result: string | null;
};

export class DecisionLog {
  constructor(private db: DatabaseSync, private now: () => number = Date.now) {}

  /** Written before a call is forwarded, so a call that cannot be logged does not run. */
  add(entry: { tool: string; args: Args; change?: Change | undefined; outcome: Outcome; rule: string; approvalId?: string }): number {
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO decisions (at, tool, args, before, after, outcome, rule, approval_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(this.now(), entry.tool, JSON.stringify(mask(entry.args)), entry.change?.before ?? null, entry.change?.after ?? null, entry.outcome, entry.rule, entry.approvalId ?? null);
    return Number(lastInsertRowid);
  }

  finish(id: number, result: 'ok' | 'tool error' | 'no answer'): void {
    this.db.prepare('UPDATE decisions SET result = ? WHERE id = ?').run(result, id);
  }

  recent(limit = 50): LogEntry[] {
    return this.db.prepare('SELECT * FROM decisions ORDER BY id DESC LIMIT ?').all(limit) as unknown as LogEntry[];
  }
}
