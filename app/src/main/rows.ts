import { getDb } from './db'

/** Small database helpers shared by api.ts and tasks.ts (not callable from the screens). */
export type Row = Record<string, any>
export const nowIso = () => new Date().toISOString()

export const all = (sql: string, ...p: any[]) => getDb().prepare(sql).all(...p) as Row[]
export const get = (sql: string, ...p: any[]) => getDb().prepare(sql).get(...p) as Row | undefined
export const run = (sql: string, ...p: any[]) => getDb().prepare(sql).run(...p)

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

