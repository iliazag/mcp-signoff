import { chmodSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

/** Opens the file shared by the gateway and the approval page. Only its owner can read it. */
export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  if (path !== ':memory:') chmodSync(path, 0o600);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL,
      before REAL, after REAL, rule TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'refused', 'used')),
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS approvals_fingerprint ON approvals (fingerprint);
    CREATE TABLE IF NOT EXISTS decisions (
      id INTEGER PRIMARY KEY, at INTEGER NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL,
      before REAL, after REAL, outcome TEXT NOT NULL, rule TEXT NOT NULL, approval_id TEXT, result TEXT
    ) STRICT;
  `);
  return db;
}
