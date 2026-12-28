import type { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { connect, withDb } from '../main/db'
import { backupTo, checkBackup } from '../main/backup'
import { purgeTrash } from '../main/api'
import { HttpError, User } from './accounts'

const TABLES = ['project', 'category', 'source', 'task_status', 'task', 'subtask', 'task_comment', 'task_file', 'work_day', 'day_break', 'entry', 'entry_span', 'tag', 'entry_tag', 'task_tag', 'reminder', 'reminder_fire', 'review_note', 'setting']
const DEVICE_SETTINGS = /^(pin_|lock_|backup_|hotkey_|voice_|idle_pending|reminder_snooze|break_paused)/      // belong to one PC, not to the account
const MAX_OPEN = 50

/** One SQLite file per account, so no query can ever reach another account's work. */
export class Store {
  private open = new Map<string, DatabaseSync>()
  private dirty = new Set<string>()
  constructor(private dir: string) { mkdirSync(join(dir, 'users'), { recursive: true }) }
  private folder(id: string) { if (!/^[0-9a-f]{24}$/.test(id)) throw new Error('Bad user id'); return join(this.dir, 'users', id) }
  private file(id: string) { return join(this.folder(id), 'timesheets.db') }

  private db(id: string): DatabaseSync {
    let d = this.open.get(id)
    if (d) { this.open.delete(id); this.open.set(id, d); return d }      // most recently used goes last
    mkdirSync(this.folder(id), { recursive: true })
    d = connect(this.file(id)); d.exec('PRAGMA busy_timeout = 3000'); this.open.set(id, d); withDb(d, () => purgeTrash(30))
    if (this.open.size > MAX_OPEN) this.close(this.open.keys().next().value!)
    return d
  }
  private close(id: string) { this.backup(id); this.open.get(id)?.close(); this.open.delete(id) }

  /**
   * Run the (synchronous) app logic for one account, in that account's time zone.
   * Switching TZ is safe because nothing else can run until fn returns; it takes about 0.05 ms.
   */
  run<T>(u: User, fn: () => T, write = false): T {
    const d = this.db(u.id); const prev = process.env.TZ
    if (prev !== u.timezone) process.env.TZ = u.timezone
    try { return withDb(d, fn) } finally { if (write) this.dirty.add(u.id); if (prev !== u.timezone) { if (prev === undefined) delete process.env.TZ; else process.env.TZ = prev } }
  }

  /** Daily backup file per account (14 kept); only for accounts that changed. */
  private backup(id: string) {
    const d = this.open.get(id); if (!d || !this.dirty.has(id)) return
    try { withDb(d, () => backupTo(join(this.dir, 'backups', id))); this.dirty.delete(id) } catch (e) { console.error('backup failed for', id, e) }
  }
  backupAll() { for (const id of [...this.dirty]) this.backup(id) }
  shutdown() { for (const id of [...this.open.keys()]) this.close(id) }

  private temp<T>(fn: (dir: string) => T): T { const t = mkdtempSync(join(this.dir, 'tmp-')); try { return fn(t) } finally { rmSync(t, { recursive: true, force: true }) } }

  /** A complete copy of the account's data; the desktop app opens it with "Restore a backup". */
  export(u: User): Buffer { return this.temp(t => { const f = join(t, 'x.db'); this.db(u.id).exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`); return readFileSync(f) }) }

  /** Replace the account's data with an uploaded backup. Rows are copied into a fresh database, so nothing else in the uploaded file is ever used. */
  import(u: User, data: Buffer): number {
    return this.temp(t => {
      const up = join(t, 'up.db'), fresh = join(t, 'new.db'); writeFileSync(up, data)
      try { checkBackup(up) } catch (e: any) { throw new HttpError(400, e.message) }
      let s: DatabaseSync | null = null, n: DatabaseSync | null = null, count = 0
      try {
        s = connect(up); n = connect(fresh); n.exec('PRAGMA foreign_keys = OFF; BEGIN')
        for (const x of [...TABLES].reverse()) n.exec(`DELETE FROM ${x}`)
        for (const x of TABLES) {
          const cols = (d: DatabaseSync) => (d.prepare(`PRAGMA table_info(${x})`).all() as any[]).map(c => c.name as string)
          const have = new Set(cols(s)), use = cols(n).filter(c => have.has(c))
          const ins = n.prepare(`INSERT INTO ${x}(${use.join(',')}) VALUES (${use.map(() => '?').join(',')})`)
          for (const r of s.prepare(`SELECT ${use.join(',')} FROM ${x}`).iterate() as Iterable<any>) { if (x === 'setting' && DEVICE_SETTINGS.test(r.key)) continue; ins.run(...use.map(c => r[c])); if (x === 'entry') count++ }
        }
        if (n.prepare('PRAGMA foreign_key_check').all().length) throw new Error('broken links between rows')
        n.exec('COMMIT; PRAGMA foreign_keys = ON; PRAGMA wal_checkpoint(TRUNCATE)')
      } catch (e: any) { console.error('import', e); throw new HttpError(400, 'This backup file could not be read') } finally { s?.close(); n?.close() }

      const safe = join(this.dir, 'backups', u.id); mkdirSync(safe, { recursive: true })
      this.db(u.id).exec(`VACUUM INTO '${join(safe, `before-import-${Date.now()}.db`).replace(/'/g, "''")}'`)      // what is being replaced
      this.open.get(u.id)?.close(); this.open.delete(u.id)
      const live = this.file(u.id); for (const x of ['-wal', '-shm']) if (existsSync(live + x)) rmSync(live + x)
      renameSync(fresh, live); this.db(u.id); this.dirty.add(u.id)
      return count
    })
  }
}
