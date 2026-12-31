import type { DatabaseSync } from 'node:sqlite';

/** Keeps what has to be remembered through a day: first values seen and amounts already spent. */
export class DailyLimits {
  private day: Intl.DateTimeFormat;

  constructor(private db: DatabaseSync, timeZone?: string, private now: () => number = Date.now) {
    this.day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  }

  private today(): string {
    return this.day.format(this.now());
  }

  /** The first value seen today for one record. Later calls return that same value. */
  firstValueToday(record: string, current: number): number {
    const day = this.today();
    this.db.prepare('INSERT OR IGNORE INTO first_values (day, record, value) VALUES (?, ?, ?)').run(day, record, current);
    return (this.db.prepare('SELECT value FROM first_values WHERE day = ? AND record = ?').get(day, record) as { value: number }).value;
  }

  spentToday(tool: string): number {
    return (this.db.prepare('SELECT total(amount) AS spent FROM spending WHERE day = ? AND tool = ?').get(this.today(), tool) as { spent: number }).spent;
  }

  /** Books an amount before the call is sent. Checking and booking are one step, so parallel calls can't both use the last of the limit. */
  reserve(tool: string, amount: number, max: number): number | undefined {
    const { changes, lastInsertRowid } = this.db
      .prepare(`INSERT INTO spending (day, tool, amount) SELECT ?1, ?2, ?3
        WHERE (SELECT total(amount) FROM spending WHERE day = ?1 AND tool = ?2) + ?3 <= ?4 + 1e-9`)
      .run(this.today(), tool, amount, max);
    return changes === 1 ? Number(lastInsertRowid) : undefined;
  }

  release(id: number): void {
    this.db.prepare('DELETE FROM spending WHERE id = ?').run(id);
  }
}
