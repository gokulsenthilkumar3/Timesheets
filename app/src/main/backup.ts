import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { closeDb, getDb, openDb, SCHEMA_VERSION } from './db'
import { localDate, pad } from '../core/time'

const DAILY = /^timesheets-\d{4}-\d\d-\d\d\.db$/
const KEEP = 14

/** Write today's snapshot (replacing an earlier one from today) and keep the last 14 days. */
export function backupTo(dir: string, name?: string): string {
  mkdirSync(dir, { recursive: true })
  const out = join(dir, name ? `${name}-${localDate()}-${Date.now()}.db` : `timesheets-${localDate()}.db`); const tmp = out + '.tmp'
  rmSync(tmp, { force: true })
  getDb().exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`)   // consistent snapshot, safe while the app is open
  renameSync(tmp, out)                                       // only replaces today's older copy once the new one is complete
  readdirSync(dir).filter(f => DAILY.test(f)).sort().slice(0, -KEEP).forEach(f => rmSync(join(dir, f)))
  return out
}

/** Time of the newest daily backup, or null when there is none. */
export function lastBackup(dir: string): string | null {
  if (!existsSync(dir)) return null
  const f = readdirSync(dir).filter(x => DAILY.test(x)).sort().pop()
  return f ? statSync(join(dir, f)).mtime.toISOString() : null
}

/** Throws unless `file` is an undamaged Timesheets database this version can open. */
export function checkBackup(file: string): void {
  let d: DatabaseSync | null = null
  try {
    d = new DatabaseSync(file, { readOnly: true })
    const ver = Number((d.prepare('PRAGMA user_version').get() as any).user_version)
    const tables = new Set((d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(r => r.name))
    if (ver < 1 || !['work_day', 'entry', 'setting', 'reminder'].every(t => tables.has(t))) throw new Error('This is not a Timesheets backup')
    if (ver > SCHEMA_VERSION) throw new Error('This backup was made by a newer version of Timesheets')
    if ((d.prepare('PRAGMA integrity_check').get() as any).integrity_check !== 'ok') throw new Error('This backup file is damaged')
  } catch (e: any) {
    if (/not a database|malformed|unable to open/i.test(e.message)) throw new Error('This is not a Timesheets backup')
    throw e
  } finally { d?.close() }
}

/** Replace the live database with a backup. The current data is saved in `dir` first; returns that safety copy's path. */
export function restoreFrom(file: string, live: string, dir: string): string {
  checkBackup(file)
  mkdirSync(dir, { recursive: true })
  const n = new Date(); const stamp = `${localDate(n)}-${pad(n.getHours())}${pad(n.getMinutes())}${pad(n.getSeconds())}`
  const safety = join(dir, `before-restore-${stamp}.db`)
  rmSync(safety, { force: true })
  getDb().exec(`VACUUM INTO '${safety.replace(/'/g, "''")}'`)
  const put = (from: string) => { for (const x of ['-wal', '-shm']) rmSync(live + x, { force: true }); copyFileSync(from, live) }
  closeDb()
  try { put(file); openDb(live) } catch (e) { closeDb(); put(safety); openDb(live); throw e }
  return safety
}
