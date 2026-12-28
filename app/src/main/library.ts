import { tx } from './db'
import { all, get, Row, run } from './rows'
import { TABLES } from './sync'
import { localDate } from '../core/time'

/** Projects, categories, tags and the tools work is tracked in: how much each is used, renaming, joining two, and removing unused ones. */
export type Kind = 'project' | 'category' | 'source' | 'tag'
const KINDS: Kind[] = ['project', 'category', 'source', 'tag']
const kind = (k: unknown): Kind => { if (!KINDS.includes(k as Kind)) throw new Error('Bad list'); return k as Kind }      // it becomes part of the SQL
/** Every table and column that points at one of these lists, taken from the sync definition so a new one is not forgotten. */
const users = (k: Kind) => Object.entries(TABLES).flatMap(([t, d]) => Object.entries(d.refs ?? {}).filter(([, to]) => to === k).map(([c]) => [t, c] as const))
const row = (k: Kind, id: number): Row => { const r = get(`SELECT * FROM ${k} WHERE id=?`, id); if (!r) throw new Error('It no longer exists'); return r }

export function listLibrary(k: Kind) {
  kind(k); const month = localDate().slice(0, 7) + '-01', tag = k === 'tag'
  const e = `FROM entry e ${tag ? 'JOIN entry_tag x ON x.entry_id=e.id' : ''} WHERE ${tag ? 'x.tag_id' : `e.${k}_id`}=k.id AND e.deleted_at IS NULL`
  const tasks = k === 'source' ? '0' : `(SELECT COUNT(*) FROM task t ${tag ? 'JOIN task_tag x ON x.task_id=t.id' : ''} WHERE ${tag ? 'x.tag_id' : `t.${k}_id`}=k.id AND t.deleted_at IS NULL AND t.completed_at IS NULL)`
  return all(`SELECT k.*, (SELECT COUNT(*) ${e}) entries, (SELECT COALESCE(SUM(e.minutes),0) ${e} AND e.is_background=0) minutes, (SELECT COALESCE(SUM(e.minutes),0) ${e} AND e.is_background=0 AND e.local_date>=?) month, (SELECT MAX(e.local_date) ${e}) last, ${tasks} tasks
    FROM ${k} k ORDER BY k.name COLLATE NOCASE`, month).map((r): Row => ({ ...r, used: users(k).some(([t, c]) => get(`SELECT 1 x FROM ${t} WHERE ${c}=? LIMIT 1`, r.id)) }))
}
export interface LookupInput { name?: string; color?: string; client?: string | null; url_pattern?: string | null }
export function saveLookup(k: Kind, id: number, i: LookupInput) {
  kind(k); const old = row(k, id), set: Row = {}
  if (i.name !== undefined) { const n = String(i.name).trim().replace(k === 'tag' ? /^#/ : '', '').slice(0, 80); if (!n) throw new Error('It needs a name'); if (/,/.test(n) && k === 'tag') throw new Error('A tag cannot contain a comma')
    const same = get(`SELECT id FROM ${k} WHERE name=? COLLATE NOCASE AND id<>?`, n, id); if (same) throw new Error(`“${n}” already exists. Use “Join with” to make them one.`); set.name = n }
  if (i.color !== undefined && (k === 'project' || k === 'category')) { if (!/^#[0-9a-f]{6}$/i.test(i.color)) throw new Error('Bad colour'); set.color = i.color }
  if (i.client !== undefined && k === 'project') set.client = String(i.client ?? '').trim().slice(0, 80) || null
  if (i.url_pattern !== undefined && k === 'source') { const u = String(i.url_pattern ?? '').trim(); if (u && (!/^https:\/\/[^\s"'<>]+$/.test(u) || !/\{(ref|number)\}/.test(u))) throw new Error('The link must start with https:// and contain {ref} or {number}'); set.url_pattern = u || null }
  const c = Object.keys(set).filter(x => set[x] !== old[x]); if (c.length) run(`UPDATE ${k} SET ${c.map(x => x + '=?').join(',')} WHERE id=?`, ...c.map(x => set[x]), id)
  return true
}
/** Make two into one: everything of `from` moves to `to`, and `from` is gone. */
export function mergeLookup(k: Kind, from: number, to: number) {
  kind(k); if (from === to) throw new Error('Choose another one'); row(k, from); row(k, to)
  return tx(() => {
    for (const [t, c] of users(k)) {
      const own = t.endsWith('_tag') ? t.replace('_tag', '_id') : null
      if (own) run(`INSERT OR IGNORE INTO ${t}(${own},${c}) SELECT ${own},? FROM ${t} WHERE ${c}=?`, to, from), run(`DELETE FROM ${t} WHERE ${c}=?`, from); else run(`UPDATE ${t} SET ${c}=? WHERE ${c}=?`, to, from)
    }
    run(`DELETE FROM ${k} WHERE id=?`, from); return true
  })
}
/** Only something nothing points at can be deleted (deleted entries count too: they can be restored). A tag may always go: it is taken off. */
export function deleteLookup(k: Kind, id: number) {
  kind(k); row(k, id); if (k !== 'tag' && users(k).some(([t, c]) => get(`SELECT 1 x FROM ${t} WHERE ${c}=? LIMIT 1`, id))) throw new Error('It is still used. Archive it, or join it with another one.')
  return tx(() => { if (k === 'tag') for (const [t, c] of users(k)) run(`DELETE FROM ${t} WHERE ${c}=?`, id); run(`DELETE FROM ${k} WHERE id=?`, id); return true })
}
