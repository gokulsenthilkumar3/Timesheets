import type { DatabaseSync } from 'node:sqlite'
import { getDb, tx } from './db'
import { all, get, Row, run } from './rows'
import { recomputeDay, refreshEntry } from './credit'

/** Exchanging rows between the server and a PC. The same merge code runs on both sides; nothing here knows about the network. */

interface Def { pk?: string[]; refs?: Record<string, string>; soft?: Record<string, string>; nat?: string }
/** Parents before children. nat = a value that may exist only once, so the same one made on two devices is one row. */
export const TABLES: Record<string, Def> = {
  project: { nat: 'name' }, category: { nat: 'name' }, source: { nat: 'name' }, tag: { nat: 'name' }, task_status: {}, reminder: {}, work_day: { nat: 'local_date' },
  task: { refs: { status_id: 'task_status', project_id: 'project', category_id: 'category' }, soft: { next_id: 'task' } },
  subtask: { refs: { task_id: 'task' } }, task_comment: { refs: { task_id: 'task' } }, task_file: { refs: { task_id: 'task' } },
  entry: { refs: { work_day_id: 'work_day', project_id: 'project', category_id: 'category', source_id: 'source', task_id: 'task' }, soft: { series_id: 'entry' } },
  entry_span: { refs: { entry_id: 'entry' } }, day_break: { refs: { work_day_id: 'work_day' } },
  task_tag: { pk: ['task_id', 'tag_id'], refs: { task_id: 'task', tag_id: 'tag' } }, entry_tag: { pk: ['entry_id', 'tag_id'], refs: { entry_id: 'entry', tag_id: 'tag' } },
  plan_block: { refs: { task_id: 'task', project_id: 'project', category_id: 'category' } }, goal: { refs: { project_id: 'project', category_id: 'category' } },
  review_note: { nat: 'period' }, setting: { pk: ['key'] }
}
const NAMES = Object.keys(TABLES), RANGE = 2 ** 32
/** Settings that belong to one PC and never leave it. */
export const DEVICE_SETTINGS = /^(pin_|lock_|backup_|hotkey_|voice_|idle_pending|reminder_snooze|break_paused)/
/** Parts that are replaced together with their task or entry when two copies of it are joined. */
const PARTS: Record<string, string[]> = { task: ['subtask', 'task_tag'], entry: ['entry_span', 'entry_tag'] }

export type Value = string | number | null | { $b: string }
/** row = the whole row; set = only the changed columns; neither = deleted. */
export interface Change { t: string; k: string; row?: Record<string, Value>; set?: Record<string, Value> }
export interface Remap { t: string; from: number; to: number }

export const state = (key: string): any => get('SELECT value v FROM sync_state WHERE key=?', key)?.v
export const setState = (key: string, v: string | number) => run('UPDATE sync_state SET value=? WHERE key=?', v, key)
const pkOf = (t: string) => TABLES[t].pk ?? ['id']
const cols = (d: DatabaseSync, t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as any[]).map(c => c.name as string)
const colCache = new Map<string, string[]>()
const colsOf = (t: string) => { let c = colCache.get(t); if (!c) colCache.set(t, (c = cols(getDb(), t))); return c }
const keyVals = (t: string, k: string): (string | number)[] => (t === 'setting' ? [k] : k.split(':').map(Number))
const where = (t: string) => pkOf(t).map(c => `${c}=?`).join(' AND ')
const rowAt = (t: string, k: string) => get(`SELECT * FROM ${t} WHERE ${where(t)}`, ...keyVals(t, k))
const keyOf = (t: string, r: Row) => pkOf(t).map(c => r[c]).join(':')

/** Record every insert, update (with the changed columns) and delete. Generated, so a new column can not be forgotten. */
export function installTriggers(d: DatabaseSync) {
  const rev = "UPDATE sync_state SET value=value+1 WHERE key='rev';", cur = "(SELECT value FROM sync_state WHERE key='rev')", loud = "(SELECT value FROM sync_state WHERE key='quiet')=0"
  for (const t of NAMES) {
    const k = (x: string) => pkOf(t).map(c => `${x}.${c}`).join(" || ':' || "), put = (x: string) => `DELETE FROM sync_row WHERE tbl='${t}' AND k=CAST(${k(x)} AS TEXT); INSERT INTO sync_row(tbl,k,rev,cols) VALUES ('${t}',${k(x)},${cur},'*');`
    const c = cols(d, t).filter(x => !pkOf(t).includes(x)); for (const e of 'iud') d.exec(`DROP TRIGGER IF EXISTS sync_${t}_${e}`)
    d.exec(`CREATE TRIGGER sync_${t}_i AFTER INSERT ON ${t} WHEN ${loud} BEGIN ${rev} ${put('NEW')} END;
      CREATE TRIGGER sync_${t}_d AFTER DELETE ON ${t} WHEN ${loud} BEGIN ${rev} ${put('OLD')} END;`)
    if (c.length) d.exec(`CREATE TRIGGER sync_${t}_u AFTER UPDATE ON ${t} WHEN ${loud} AND (${c.map(x => `OLD.${x} IS NOT NEW.${x}`).join(' OR ')}) BEGIN ${rev}
      INSERT INTO sync_row(tbl,k,rev,cols) SELECT '${t}',${k('NEW')},0,'' WHERE NOT EXISTS (SELECT 1 FROM sync_row WHERE tbl='${t}' AND k=CAST(${k('NEW')} AS TEXT));
      UPDATE sync_row SET rev=${cur}, cols=CASE WHEN cols='*' THEN '*' ELSE cols ${c.map(x => `|| CASE WHEN OLD.${x} IS NOT NEW.${x} AND instr(cols,',${x},')=0 THEN ',${x},' ELSE '' END`).join(' ')} END WHERE tbl='${t}' AND k=CAST(${k('NEW')} AS TEXT); END;`)
  }
  colCache.clear()
}
/** Existing rows count as changed once, so a first full read finds them. */
export function seedRows(d: DatabaseSync) { for (const t of NAMES) d.exec(`INSERT OR IGNORE INTO sync_row(tbl,k,rev,cols) SELECT '${t}', ${pkOf(t).join(" || ':' || ")}, 1, '*' FROM ${t}`) }

const wire = (v: any): Value => (v instanceof Uint8Array ? { $b: Buffer.from(v).toString('base64') } : v)
const pack = (r: Row, only?: string[]) => Object.fromEntries(Object.entries(r).filter(([c]) => !only || only.includes(c)).map(([c, v]) => [c, wire(v)]))
const unwire = (v: any) => { if (v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) return v; if (v && typeof v.$b === 'string') return Buffer.from(v.$b, 'base64'); throw new Error('Bad value') }

/** Rows changed after `since`, oldest change first. `max` limits the size of one answer. */
export function collect(since: number, max = 4_000_000, skip?: Set<string>): { changes: Change[]; cursor: number; more: boolean } {
  const changes: Change[] = []; let size = 0, cursor = since
  for (const s of getDb().prepare('SELECT tbl,k,rev FROM sync_row WHERE rev>? ORDER BY rev, tbl, k').iterate(since) as Iterable<any>) {
    if (size > max && s.rev > cursor) return { changes, cursor, more: true }      // never split rows of one rev
    cursor = s.rev; if (skip?.has(`${s.tbl}:${s.k}`) || (s.tbl === 'setting' && DEVICE_SETTINGS.test(s.k))) continue
    const r = rowAt(s.tbl, s.k); const c: Change = r ? { t: s.tbl, k: s.k, row: pack(r) } : { t: s.tbl, k: s.k }; changes.push(c); size += JSON.stringify(c).length
  }
  return { changes, cursor: Math.max(cursor, state('rev')), more: false }
}
/** What this PC still has to send. */
export function pending(): number { return get('SELECT COUNT(*) c FROM sync_row')!.c }
export function gather(max = 2_000_000): { changes: Change[]; revs: Map<string, number>; more: boolean } {
  for (const s of all("SELECT k FROM sync_row WHERE tbl='setting'")) if (DEVICE_SETTINGS.test(s.k)) run("DELETE FROM sync_row WHERE tbl='setting' AND k=?", s.k)
  const changes: Change[] = [], revs = new Map<string, number>(); let size = 0
  for (const s of all('SELECT * FROM sync_row').sort((a, b) => NAMES.indexOf(a.tbl) - NAMES.indexOf(b.tbl) || a.rev - b.rev)) {
    if (size > max) return { changes, revs, more: true }
    const r = rowAt(s.tbl, s.k); const c: Change = !r ? { t: s.tbl, k: s.k } : s.cols === '*' ? { t: s.tbl, k: s.k, row: pack(r) } : { t: s.tbl, k: s.k, set: pack(r, s.cols.split(',').filter(Boolean)) }
    changes.push(c); revs.set(`${s.tbl}:${s.k}`, s.rev); size += JSON.stringify(c).length
  }
  return { changes, revs, more: false }
}
/** Every row of this PC, table by table, for the first connection. */
export function* everything(max = 1_500_000): Generator<Change[]> {
  for (const t of NAMES) { let part: Change[] = [], size = 0
    for (const r of all(`SELECT ${pkOf(t).join(',')} FROM ${t} ORDER BY ${pkOf(t).join(',')}`)) { const k = keyOf(t, r); if (t === 'setting' && DEVICE_SETTINGS.test(k)) continue
      const c = { t, k, row: pack(rowAt(t, k)!) }; part.push(c); size += JSON.stringify(c).length; if (size > max) { yield part; part = []; size = 0 } }
    if (part.length) yield part }
}

export type IdMap = Map<string, Map<number, number>>
export const addMap = (m: IdMap, r: Remap) => { if (!m.has(r.t)) m.set(r.t, new Map()); m.get(r.t)!.set(r.from, r.to) }
/** Point a change at the ids the server uses. */
export function translate(c: Change, m: IdMap): Change {
  const def = TABLES[c.t]; const links = { ...def.refs, ...def.soft }; const id = (t: string, v: any) => m.get(t)?.get(v) ?? v
  const fix = (r?: Record<string, Value>) => r && Object.fromEntries(Object.entries(r).map(([col, v]) => [col, links[col] ? id(links[col], v) : col === 'id' ? id(c.t, v) : v]))
  const k = c.t === 'setting' ? c.k : def.pk ? def.pk.map((col, i) => id(links[col], Number(c.k.split(':')[i]))).join(':') : String(id(c.t, Number(c.k)))
  return { t: c.t, k, ...(c.row && { row: fix(c.row)! }), ...(c.set && { set: fix(c.set)! }) }
}
function check(c: Change): Row {
  if (!c || !Object.hasOwn(TABLES, c.t) || typeof c.k !== 'string') throw new Error('Bad change')
  if (c.t !== 'setting') { const p = c.k.split(':'); if (p.length !== pkOf(c.t).length || !p.every(x => /^\d+$/.test(x) && Number.isSafeInteger(+x))) throw new Error('Bad key') }
  const known = colsOf(c.t); const out: Row = {}; for (const [col, v] of Object.entries(c.row ?? c.set ?? {})) if (known.includes(col) && !pkOf(c.t).includes(col)) out[col] = unwire(v)
  return out
}
const sorted = (cs: Change[]) => { const run_ = (c: Change) => +(c.t === 'entry_span' && !!(c.row ?? c.set) && (c.row ?? c.set)!.end_at === null); return [...cs].sort((a, b) => NAMES.indexOf(a.t) - NAMES.indexOf(b.t) || run_(a) - run_(b)) }
function insert(t: string, k: string, v: Row) { const r: Row = { ...Object.fromEntries(pkOf(t).map((c, i) => [c, keyVals(t, k)[i]])), ...v }; const c = Object.keys(r); getDb().prepare(`INSERT INTO ${t}(${c.join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...c.map(x => r[x])) }
function update(t: string, k: string, v: Row) { const c = Object.keys(v); if (c.length) run(`UPDATE ${t} SET ${c.map(x => x + '=?').join(',')} WHERE ${where(t)}`, ...c.map(x => v[x]), ...keyVals(t, k)) }

/** Only one focus timer can run. When two devices each started one, the later start wins and the earlier timer ends there. */
function oneFocus(id: number, start: string, touched: Set<number>): { end_at: string; seconds: number } | null {
  const o = get('SELECT * FROM entry_span WHERE end_at IS NULL AND is_background=0 AND id<>?', id); if (!o) return null
  const [a, b] = o.start_at <= start ? [o.start_at, start] : [start, o.start_at]; const end = new Date(Math.max(Date.parse(b), Date.parse(a) + 1000)).toISOString(); const seconds = Math.round((Date.parse(end) - Date.parse(a)) / 1000)
  touched.add(o.entry_id); if (o.start_at > start) return { end_at: end, seconds }
  run('UPDATE entry_span SET end_at=?, seconds=? WHERE id=?', end, seconds, o.id); return null
}
/** Rows that point at something the other side deleted: clear the link where that is allowed, else drop the row. */
function repairLinks() {
  for (let i = 0; i < 5; i++) {
    const bad = getDb().prepare('PRAGMA foreign_key_check').all() as { table: string; rowid: number; fkid: number }[]; if (!bad.length) return
    for (const b of bad) {
      const fk = (getDb().prepare(`PRAGMA foreign_key_list(${b.table})`).all() as any[]).find(x => x.id === b.fkid); const must = (getDb().prepare(`PRAGMA table_info(${b.table})`).all() as any[]).find(x => x.name === fk.from)?.notnull
      if (fk.table === 'task_status') run("UPDATE task SET status_id=(SELECT id FROM task_status WHERE kind='todo' ORDER BY position LIMIT 1), completed_at=NULL WHERE rowid=?", b.rowid)
      else run(must ? `DELETE FROM ${b.table} WHERE rowid=?` : `UPDATE ${b.table} SET ${fk.from}=NULL WHERE rowid=?`, b.rowid)
    }
  }
}
function finishEntries(touched: Set<number>, sent?: Set<string>) {
  const days = new Set<string>()
  for (const id of touched) {
    const e = get('SELECT local_date FROM entry WHERE id=?', id); if (!e) continue; days.add(e.local_date)
    // the same entry's sessions edited on two devices: where they overlap, the ones sent last stay
    const sp = all('SELECT id,start_at,end_at FROM entry_span WHERE entry_id=? ORDER BY start_at', id)
    for (let i = 1, last = sp[0]; sent && i < sp.length; i++) { const x = sp[i]; if (x.start_at < (last.end_at ?? '9999')) { const a = sent.has(String(last.id)), b = sent.has(String(x.id)); if (a !== b) { run('DELETE FROM entry_span WHERE id=?', a ? x.id : last.id); if (a) continue } } last = x }
    refreshEntry(getDb(), id)
  }
  for (const x of days) recomputeDay(getDb(), x)
}

/** Belongs to a task or entry whose other copy was newer. */
export const partOf = (c: Change, skipped: Set<string>) => Object.entries(PARTS).some(([p, kids]) => kids.includes(c.t) && skipped.has(`${p}:${c.k.includes(':') ? c.k.split(':')[0] : (c.row ?? c.set)?.[p + '_id']}`))

// ---------- server ----------
const TWIN: Record<string, string[]> = { reminder: ['kind'], task_status: ['name'], entry: ['created_at', 'title'], task: ['created_at', 'title'], day_break: ['work_day_id', 'start_at'], task_comment: ['task_id', 'created_at', 'body'], task_file: ['task_id', 'created_at', 'name'] }
/** Merge a PC's changes into the account. `first` = that PC joins with data of its own, which may partly be the same data; `mine` = the account is still empty, so that PC's settings count. */
export function mergeIn(changes: Change[], first = false, mine = false): { remap: Remap[]; skipped: string[]; rejected: number } {
  const remap: Remap[] = [], map: IdMap = new Map(), skipped = new Set<string>(), touched = new Set<number>(), sent = new Set<string>(); let rejected = 0
  tx(() => {
    getDb().exec('PRAGMA defer_foreign_keys = ON')
    const step = (fn: () => void) => { getDb().exec('SAVEPOINT s'); try { fn() } catch (e) { rejected++; console.error('sync: a change was refused', String((e as any)?.message ?? e)); getDb().exec('ROLLBACK TO s') } getDb().exec('RELEASE s') }
    for (const raw of sorted(changes.filter(c => c?.row || c?.set))) step(() => {
      check(raw); const c = translate(raw, map); const v = check(c), t = c.t; if (t === 'setting' && DEVICE_SETTINGS.test(c.k)) return
      if (partOf(c, skipped)) return
      const old = rowAt(t, c.k); const eid = t === 'entry' ? +c.k : t === 'entry_span' ? v.entry_id ?? old?.entry_id : null; if (eid) touched.add(eid); if (t === 'entry_span') sent.add(c.k)
      if (t === 'entry_span' && (old || c.row)) { const s = { ...old, ...v }; if (s.end_at === null && !s.is_background) Object.assign(v, oneFocus(+c.k, s.start_at, touched)) }
      if (old) { if (!(first && !mine && t === 'setting')) update(t, c.k, v); return }
      if (!c.row) return      // changed there, deleted here: stays deleted
      const by = TABLES[t].nat ? [TABLES[t].nat!] : first ? TWIN[t] : undefined; const twin = by && get(`SELECT * FROM ${t} WHERE ${by.map(x => x + '=?').join(' AND ')}`, ...by.map(x => v[x]))
      if (!twin) return insert(t, c.k, v)
      const r = { t, from: +c.k, to: twin.id as number }; remap.push(r); addMap(map, r)
      if (t === 'work_day') { const pick = (f: string, max: boolean) => { const a = twin[f], b = v[f]; return !a || !b ? a ?? b : (a > b) === max ? a : b }
        update(t, String(twin.id), { checkin_at: pick('checkin_at', false), checkout_at: pick('checkout_at', true), planned_note: twin.planned_note ?? v.planned_note ?? null, summary_note: twin.summary_note ?? v.summary_note ?? null, mood: twin.mood ?? v.mood ?? null, day_type: twin.day_type !== 'work' ? twin.day_type : v.day_type }) }
      else if (mine && ['reminder', 'project', 'category'].includes(t)) update(t, String(twin.id), v)
      else if (PARTS[t]) { if (t === 'entry') touched.add(twin.id)
        if (v.updated_at >= twin.updated_at) { update(t, String(twin.id), v); for (const p of PARTS[t]) run(`DELETE FROM ${p} WHERE ${t}_id=?`, twin.id) } else skipped.add(`${t}:${twin.id}`) }
    })
    for (const c of sorted(changes.filter(x => x && !x.row && !x.set)).reverse()) step(() => { check(c); if (c.t === 'setting' && DEVICE_SETTINGS.test(c.k)) return; const o = rowAt(c.t, c.k); if (!o) return; if (c.t === 'entry_span') touched.add(o.entry_id); run(`DELETE FROM ${c.t} WHERE ${where(c.t)}`, ...keyVals(c.t, c.k)) })
    repairLinks(); finishEntries(touched, sent)
  })
  return { remap, skipped: [...skipped], rejected }
}
/** A number for a PC that joins. Higher than any used in the data, so its new ids are free. */
export function newDevice(): { device: number; epoch: string } {
  return tx(() => { let n = state('devices'); for (const t of NAMES) if (!TABLES[t].pk) n = Math.max(n, Math.floor((get(`SELECT MAX(id) m FROM ${t}`)!.m ?? 0) / RANGE)); setState('devices', ++n); return { device: n, epoch: state('epoch') } })
}

// ---------- PC ----------
const quietly = <T>(fn: () => T): T => { setState('quiet', 1); try { return fn() } finally { setState('quiet', 0) } }
/** Replace one id by another in this PC's data. */
function remapLocal(r: Remap) {
  for (const [t, def] of Object.entries(TABLES)) for (const [col, target] of Object.entries({ ...def.refs, ...def.soft })) if (target === r.t) {
    if (!def.pk) { run(`UPDATE ${t} SET ${col}=? WHERE ${col}=?`, r.to, r.from); continue }
    for (const row of all(`SELECT * FROM ${t} WHERE ${col}=?`, r.from)) { const from = keyOf(t, row), to = keyOf(t, { ...row, [col]: r.to }); if (rowAt(t, to)) run(`DELETE FROM ${t} WHERE ${where(t)}`, ...keyVals(t, from)); else run(`UPDATE ${t} SET ${col}=? WHERE ${where(t)}`, r.to, ...keyVals(t, from))
      const s = get('SELECT * FROM sync_row WHERE tbl=? AND k=?', t, from); if (s) { run('DELETE FROM sync_row WHERE tbl=? AND k IN (?,?)', t, from, to); run('INSERT INTO sync_row(tbl,k,rev,cols) VALUES (?,?,?,?)', t, to, s.rev, s.cols) } }
  }
  run(`DELETE FROM ${r.t} WHERE id=?`, r.from); run('DELETE FROM sync_row WHERE tbl=? AND k=?', r.t, String(r.from))
}
/** These changes have arrived; what was changed again since stays marked. */
export function collectSent(sent: Map<string, number>) { for (const [k, rev] of sent) { const i = k.indexOf(':'); run('DELETE FROM sync_row WHERE tbl=? AND k=? AND rev=?', k.slice(0, i), k.slice(i + 1), rev) } }
/** Write what the server sent. Fields changed here since the last send are kept; they go out next time. Returns whether anything came in. */
export function takeIn(a: { sent?: Map<string, number>; remap?: Remap[]; changes: Change[]; cursor: number; replace?: { device: number; epoch: string } }): boolean {
  return tx(() => {
    getDb().exec('PRAGMA defer_foreign_keys = ON'); const touched = new Set<number>(); let came = false
    quietly(() => {
      const fired = a.replace ? all('SELECT f.fired_at, f.outcome, r.kind FROM reminder_fire f JOIN reminder r ON r.id=f.reminder_id') : []
      if (a.replace) { for (const t of [...NAMES].reverse()) if (t === 'setting') for (const s of all('SELECT key FROM setting')) { if (!DEVICE_SETTINGS.test(s.key) || /^(idle_pending|break_paused|reminder_snooze)$/.test(s.key)) run('DELETE FROM setting WHERE key=?', s.key) } else run(`DELETE FROM ${t}`)
        run('DELETE FROM sync_row'); setState('device', a.replace.device); setState('epoch', a.replace.epoch); setState('seq', 0) }
      if (a.sent) collectSent(a.sent)
      for (const r of a.remap ?? []) remapLocal(r)
      const dirty = (t: string, k: string) => get('SELECT cols FROM sync_row WHERE tbl=? AND k=?', t, k)?.cols as string | undefined
      const news = a.replace ? a.changes : a.changes.filter(c => { const o = rowAt(c.t, c.k); return c.row ? !o || JSON.stringify(pack(o)) !== JSON.stringify(c.row) : !!o || !!dirty(c.t, c.k) }); came = news.length > 0      // our own changes come back too
      const ups = sorted(news.filter(c => c.row && !(c.t === 'setting' && DEVICE_SETTINGS.test(c.k))))
      for (const c of ups) { const n = TABLES[c.t].nat; if (n && rowAt(c.t, c.k)) run(`UPDATE ${c.t} SET ${n}=? WHERE id=?`, `\u0001${c.k}`, +c.k) }      // two names may have been swapped
      for (const c of ups) {
        const v = check(c), n = TABLES[c.t].nat, own = dirty(c.t, c.k), old = rowAt(c.t, c.k)
        if (n) { const o = get(`SELECT id FROM ${c.t} WHERE ${n}=? AND id<>?`, v[n], +c.k); if (o) { run(`UPDATE ${c.t} SET ${n}=? WHERE id=?`, `\u0001${o.id}`, o.id); if (old) update(c.t, c.k, v); else insert(c.t, c.k, v); remapLocal({ t: c.t, from: o.id, to: +c.k }); continue } }
        if (own === '*' || (own !== undefined && !old)) { if (n && old) update(c.t, c.k, { [n]: v[n] }); continue }
        if (own) for (const x of own.split(',').filter(Boolean)) if (x !== n) delete v[x]
        if (c.t === 'entry_span' && { ...old, ...v }.end_at === null && !v.is_background) { setState('quiet', 0); const end = oneFocus(+c.k, v.start_at ?? old?.start_at, touched); setState('quiet', 1); if (end) { Object.assign(v, end); touched.add(v.entry_id) } if (old) update(c.t, c.k, v); else insert(c.t, c.k, v)
          if (end) run("INSERT OR REPLACE INTO sync_row(tbl,k,rev,cols) VALUES ('entry_span',?,(SELECT value FROM sync_state WHERE key='rev'),',end_at,,seconds,')", c.k); continue }
        if (old) update(c.t, c.k, v); else insert(c.t, c.k, v)
      }
      for (const c of sorted(news.filter(x => !x.row && !x.set)).reverse()) { if (dirty(c.t, c.k) === '*' || (c.t === 'setting' && DEVICE_SETTINGS.test(c.k))) continue; run(`DELETE FROM ${c.t} WHERE ${where(c.t)}`, ...keyVals(c.t, c.k)); run('DELETE FROM sync_row WHERE tbl=? AND k=?', c.t, c.k) }
      repairLinks()
      for (const f of fired) run('INSERT INTO reminder_fire(reminder_id,fired_at,outcome) SELECT id,?,? FROM reminder WHERE kind=? LIMIT 1', f.fired_at, f.outcome, f.kind)
      setState('cursor', a.cursor)
    })
    if (touched.size) finishEntries(touched)
    return came || !!a.remap?.length
  })
}
/** Before joining an account: move every id into this PC's own range, so nothing can be confused with the account's rows. */
export function renumber(device: number) {
  tx(() => quietly(() => {
    getDb().exec('PRAGMA defer_foreign_keys = ON'); const map: IdMap = new Map(); setState('device', device); let n = 0
    for (const t of NAMES) if (!TABLES[t].pk) n = Math.max(n, (get(`SELECT MAX(id) m FROM ${t} WHERE id>? AND id<?`, device * RANGE, (device + 1) * RANGE)!.m ?? 0) - device * RANGE)
    for (const t of NAMES) if (!TABLES[t].pk) for (const r of all(`SELECT id FROM ${t} ORDER BY id`)) { const to = device * RANGE + ++n; addMap(map, { t, from: r.id, to }); run(`UPDATE ${t} SET id=? WHERE id=?`, to, r.id) }
    const fix = (t: string, col: string, target: string) => { for (const r of all(`SELECT DISTINCT ${col} v FROM ${t} WHERE ${col} IS NOT NULL`)) { const to = map.get(target)?.get(r.v); if (to) run(`UPDATE ${t} SET ${col}=? WHERE ${col}=?`, to, r.v) } }
    for (const [t, def] of Object.entries(TABLES)) for (const [col, target] of Object.entries({ ...def.refs, ...def.soft })) fix(t, col, target)
    fix('reminder_fire', 'reminder_id', 'reminder'); run("DELETE FROM setting WHERE key IN ('break_paused','idle_pending','reminder_snooze')"); setState('seq', n); run('DELETE FROM sync_row')
  }))
}
