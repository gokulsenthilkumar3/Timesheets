import { DatabaseSync } from 'node:sqlite'
import { app } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import schema from '../../../docs/schema.sql?raw'

let db: DatabaseSync | null = null

export function dbPath(): string {
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  return join(dir, 'timesheets.db')
}

/** Open (and migrate) the DB. `file` can be ':memory:' for tests. */
export function openDb(file: string = dbPath()): DatabaseSync {
  const d = new DatabaseSync(file)
  d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  const v = (d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  if (v === 0) d.exec(schema) // v1 baseline. Future versions: add `if (v < 2) {...}` blocks.
  db = d
  return d
}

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
