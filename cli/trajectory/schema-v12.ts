import type { Database } from 'bun:sqlite'

/** version 12: a short hash of each call's arguments, so that a repeated call can be told from a different one.
    Steps stored before have none (''). Safe to run on a table that already has the column. */
export class SchemaV12 {
  static apply(db: Database): void {
    const cols = (db.query('PRAGMA table_info(step)').all() as { name: string }[]).map((c) => c.name)
    if (!cols.includes('call_hash')) db.run("ALTER TABLE step ADD COLUMN call_hash TEXT NOT NULL DEFAULT ''")
  }
}
