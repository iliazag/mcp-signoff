import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Args, Change } from '../policy/decide.js';

export type Approval = {
  id: string; fingerprint: string; tool: string; args: string; before: number | null; after: number | null;
  rule: string; status: 'pending' | 'approved' | 'refused' | 'used'; created_at: number; expires_at: number;
};
export type Request = { tool: string; args: Args; change?: Change | undefined; rule: string };

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return ['list', ...value.map(canonical)];
  if (typeof value !== 'object' || value === null) return value;
  return ['object', ...Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, canonical(item)])];
};

/** Identifies one exact change. A different argument or a moved current value gives a different fingerprint. */
export const fingerprint = ({ tool, args, change }: Omit<Request, 'rule'>): string =>
  createHash('sha256').update(JSON.stringify([tool, canonical(args), change?.before ?? null])).digest('hex');

export class ApprovalStore {
  constructor(private db: DatabaseSync, private lifetimeMs: number, private now: () => number = Date.now) {}

  /** Returns the live request for this exact change, or opens a new one. */
  request(request: Request): Approval {
    this.db.prepare('DELETE FROM approvals WHERE expires_at <= ?').run(this.now());
    const print = fingerprint(request);
    const live = this.db
      .prepare("SELECT * FROM approvals WHERE fingerprint = ? AND status != 'used' ORDER BY created_at DESC LIMIT 1")
      .get(print) as unknown as Approval | undefined;
    if (live) return live;
    const id = randomUUID();
    this.db
      .prepare("INSERT INTO approvals VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)")
      .run(id, print, request.tool, JSON.stringify(request.args), request.change?.before ?? null, request.change?.after ?? null, request.rule, this.now(), this.now() + this.lifetimeMs);
    return this.get(id)!;
  }

  get(id: string): Approval | undefined {
    return this.db.prepare('SELECT * FROM approvals WHERE id = ? AND expires_at > ?').get(id, this.now()) as unknown as Approval | undefined;
  }

  pending(): Approval[] {
    return this.db
      .prepare("SELECT * FROM approvals WHERE status = 'pending' AND expires_at > ? ORDER BY created_at")
      .all(this.now()) as unknown as Approval[];
  }

  /** Records the person's answer. Returns false when the request was already answered or has expired. */
  answer(id: string, status: 'approved' | 'refused'): boolean {
    const { changes } = this.db
      .prepare("UPDATE approvals SET status = ?, expires_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?")
      .run(status, this.now() + this.lifetimeMs, id, this.now());
    return changes === 1;
  }

  /** Spends an approval. Only one caller can succeed, and only once. */
  spend(id: string): boolean {
    const { changes } = this.db
      .prepare("UPDATE approvals SET status = 'used', args = '{}' WHERE id = ? AND status = 'approved' AND expires_at > ?")
      .run(id, this.now());
    return changes === 1;
  }
}
