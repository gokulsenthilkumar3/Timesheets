import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync } from 'node:fs'
import schema from '../../../docs/schema.sql?raw'
import schemaV2 from '../../../docs/schema-v2.sql?raw'
import schemaV3 from '../../../docs/schema-v3.sql?raw'
import schemaV4 from '../../../docs/schema-v4.sql?raw'
import schemaV5 from '../../../docs/schema-v5.sql?raw'
import schemaV6 from '../../../docs/schema-v6.sql?raw'
import schemaV7 from '../../../docs/schema-v7.sql?raw'
import { installTriggers, seedRows } from './sync'
import { recomputeDay } from './credit'

let db: DatabaseSync | null = null
export const SCHEMA_VERSION = 7

/** Open (and migrate) the DB and make it the current one. `file` can be ':memory:' for tests. */
export function openDb(file: string): DatabaseSync { return (db = connect(file)) }

/** Run synchronous work against another database (the web server has one per account), then switch back. */
export function withDb<T>(d: DatabaseSync, fn: () => T): T {
  if (depth > 0) throw new Error('withDb inside a transaction')
  const prev = db; db = d
  try { const r = fn(); if (r instanceof Promise) throw new Error('withDb needs synchronous work'); return r } finally { db = prev }
}

/** Open and migrate a database without making it the current one. */
export function connect(file: string): DatabaseSync {
  const d = new DatabaseSync(file)
  d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  const ver = () => (d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  if (ver() > SCHEMA_VERSION) { d.close(); throw new Error('This data was saved by a newer version of Timesheets. Please update the app.') }
  if (ver() === 0) d.exec(schema)                      // v1 baseline
  if (ver() < SCHEMA_VERSION) {                        // v2: sessions, series, break labels; v3: pins, background tasks, shared time; v4: tasks; v5: comments and files; v6: sync; v7: plan and goals
    // Existing data: keep a safety copy of the old file first (checkpoint so the copy holds everything).
    if (file !== ':memory:' && existsSync(file) && ['entry', ...(ver() >= 4 ? ['task'] : [])].some(t => (d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c > 0)) {
      d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); copyFileSync(file, `${file}.v${ver()}.bak`)
    }
    d.exec('BEGIN')
    try {
      if (ver() < 2) d.exec(schemaV2)
      if (ver() < 3) { d.exec(schemaV3); for (const r of d.prepare('SELECT DISTINCT local_date d FROM entry').all() as { d: string }[]) recomputeDay(d, r.d) }   // older overlaps were counted twice
      if (ver() < 4) d.exec(schemaV4)
      if (ver() < 5) d.exec(schemaV5)
      const seed = ver() < 6; if (seed) d.exec(schemaV6)
      if (ver() < 7) d.exec(schemaV7)
      if (seed) seedRows(d)      // last: it reads every table
      installTriggers(d)
      d.exec('COMMIT')
    } catch (e) { d.exec('ROLLBACK'); throw e }
  }
  // Speed-only indexes (idempotent, no schema-version change): per-day totals, breaks per day, and the one-running-timer lookups.
  d.exec(`CREATE INDEX IF NOT EXISTS idx_entry_day ON entry(work_day_id) WHERE deleted_at IS NULL;
          CREATE INDEX IF NOT EXISTS idx_break_day ON day_break(work_day_id);`)
  return d
}

export function closeDb() { db?.close(); db = null }

export function getDb(): DatabaseSync {
  if (!db) throw new Error('DB not open')
  return db
}

let depth = 0
/** Run fn inside a transaction; nested calls join the outer one. */
export function tx<T>(fn: () => T): T {
  const d = getDb()
  if (depth > 0) return fn()
  d.exec('BEGIN'); depth++
  try { const r = fn(); d.exec('COMMIT'); return r } catch (e) { d.exec('ROLLBACK'); throw e } finally { depth-- }
}
