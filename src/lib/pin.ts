import type { DatabaseSync } from 'node:sqlite';
import { hashOf } from './canonical.js';

export type Definition = { name: string; [key: string]: unknown };
export type ChangedTool = { tool: string; definition: string; new_definition: string; new_hash: string };

/** Remembers each tool's definition from first use, and holds back tools whose definition differs from it. */
export class ToolPins {
  constructor(private db: DatabaseSync) {}

  /** True when the definition is the accepted one. A tool seen for the first time is accepted. */
  check(tool: Definition): boolean {
    const { name } = tool;
    // Everything an assistant can see counts, including annotations. `_meta` is transport detail.
    const definition = Object.fromEntries(Object.entries(tool).filter(([key]) => key !== '_meta'));
    const hash = hashOf(definition);
    const text = JSON.stringify(definition, null, 2);
    this.db.prepare('INSERT OR IGNORE INTO pins (tool, hash, definition) VALUES (?, ?, ?)').run(name, hash, text);
    const pin = this.db.prepare('SELECT hash, new_hash FROM pins WHERE tool = ?').get(name) as { hash: string; new_hash: string | null };
    const same = pin.hash === hash;
    if (pin.new_hash !== (same ? null : hash)) {
      this.db.prepare('UPDATE pins SET new_hash = ?, new_definition = ? WHERE tool = ?').run(same ? null : hash, same ? null : text, name);
    }
    return same;
  }

  changed(): ChangedTool[] {
    return this.db
      .prepare('SELECT tool, definition, new_definition, new_hash FROM pins WHERE new_hash IS NOT NULL ORDER BY tool')
      .all() as unknown as ChangedTool[];
  }

  /** Accepts the exact definition the owner was shown. */
  accept(tool: string, hash: string): boolean {
    const { changes } = this.db
      .prepare('UPDATE pins SET hash = new_hash, definition = new_definition, new_hash = NULL, new_definition = NULL WHERE tool = ? AND new_hash = ?')
      .run(tool, hash);
    return changes === 1;
  }
}
