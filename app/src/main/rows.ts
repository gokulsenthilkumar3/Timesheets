import { getDb } from './db'

/** Small database helpers shared by api.ts and tasks.ts (not callable from the screens). */
export type Row = Record<string, any>
export const nowIso = () => new Date().toISOString()

export const all = (sql: string, ...p: any[]) => getDb().prepare(sql).all(...p) as Row[]
export const get = (sql: string, ...p: any[]) => getDb().prepare(sql).get(...p) as Row | undefined
/** Tables whose rows are exchanged between devices: their ids come from the range of the device that makes them (sync.ts). */
const NUMBERED = /^(INSERT (?:OR IGNORE )?INTO (project|category|source|tag|task_status|work_day|day_break|task|subtask|task_comment|task_file|entry|entry_span|review_note|plan_block|goal)\()([^)]*\)\s*(?:VALUES \(|SELECT ))/
function nextId(table: string): number {
  const s = Object.fromEntries(getDb().prepare("SELECT key,value FROM sync_state WHERE key IN ('device','seq')").all().map((r: any) => [r.key, r.value])); const lo = s.device * 2 ** 32
  const id = Math.max(lo + s.seq, (getDb().prepare(`SELECT MAX(id) m FROM ${table} WHERE id>? AND id<?`).get(lo, lo + 2 ** 32) as any).m ?? 0) + 1
  getDb().prepare("UPDATE sync_state SET value=? WHERE key='seq'").run(id - lo); return id
}
/** Write one row (or change some). New rows get their id here, so an INSERT ... SELECT may add only one row at a time. */
export function run(sql: string, ...p: any[]) {
  const m = NUMBERED.exec(sql); if (!m) return getDb().prepare(sql).run(...p)
  return getDb().prepare(`${m[1]}id,${m[3]}?,${sql.slice(m[0].length)}`).run(nextId(m[2]), ...p)
}

/** Set the tags of a task or entry, touching only the ones that differ (another device may be changing the others). */
export function putTags(kind: 'task' | 'entry', id: number, tags: string[]) {
  const ids = new Set<number>()
  for (const t of tags.map(x => String(x).trim().replace(kind === 'task' ? /^#/ : '', '')).filter(Boolean)) { const at = () => get('SELECT id FROM tag WHERE name=?', t)?.id; ids.add(at() ?? (run('INSERT INTO tag(name) VALUES (?)', t), at())) }
  for (const o of all(`SELECT tag_id FROM ${kind}_tag WHERE ${kind}_id=?`, id)) if (!ids.delete(o.tag_id)) run(`DELETE FROM ${kind}_tag WHERE ${kind}_id=? AND tag_id=?`, id, o.tag_id)
  for (const x of ids) run(`INSERT INTO ${kind}_tag(${kind}_id,tag_id) VALUES (?,?)`, id, x)
}

// ---------- lookups ----------
const LOOKUPS = { project: 'project', category: 'category', source: 'source' } as const
export type Lookup = keyof typeof LOOKUPS
/** Table names are interpolated into SQL, so anything coming over IPC must be whitelisted first. */
export function lookupTable(t: unknown): Lookup { if (typeof t === 'string' && Object.prototype.hasOwnProperty.call(LOOKUPS, t)) return t as Lookup; throw new Error('Bad table') }

export const PALETTE = ['#5aa2ff', '#3ecf8e', '#f5b84b', '#ff7a90', '#b48cff', '#4fd1c5', '#ff9f5a', '#8bc34a', '#e879f9', '#94a3b8']
export const nextColor = (table: 'project' | 'category') => PALETTE[Number(get(`SELECT COUNT(*) c FROM ${table} WHERE color IS NOT NULL`)!.c) % PALETTE.length]

export function lookupId(table: Lookup, name?: string | null): number | null {
  const n = name?.trim()
  if (!n) return null
  const r = get(`SELECT id FROM ${table} WHERE name = ?`, n)
  if (r) return r.id
  if (table === 'source') return Number(run('INSERT INTO source(name) VALUES (?)', n).lastInsertRowid)
  return Number(run(`INSERT INTO ${table}(name,color) VALUES (?,?)`, n, nextColor(table)).lastInsertRowid)
}

