import { getDb, tx } from './db'
import { localDate, minutesBetween, presentMinutes, coverage, weekStart, median, minutesOfDay } from '../core/time'

type Row = Record<string, any>
const nowIso = () => new Date().toISOString()

const all = (sql: string, ...p: any[]) => getDb().prepare(sql).all(...p) as Row[]
const get = (sql: string, ...p: any[]) => getDb().prepare(sql).get(...p) as Row | undefined
const run = (sql: string, ...p: any[]) => getDb().prepare(sql).run(...p)

/** Target minutes per day; falls back to 8h if the setting is blank/invalid/<=0. */
function targetMinutes(): number {
  const h = Number(get("SELECT value FROM setting WHERE key='target_hours_per_day'")?.value)
  return (Number.isFinite(h) && h > 0 && h <= 24 ? h : 8) * 60
}

// ---------- lookups ----------
const LOOKUPS = { project: 'project', category: 'category', source: 'source' } as const
type Lookup = keyof typeof LOOKUPS
/** Table names are interpolated into SQL, so anything coming over IPC must be whitelisted first. */
function lookupTable(t: unknown): Lookup { if (typeof t === 'string' && Object.prototype.hasOwnProperty.call(LOOKUPS, t)) return t as Lookup; throw new Error('Bad table') }

export const PALETTE = ['#5aa2ff', '#3ecf8e', '#f5b84b', '#ff7a90', '#b48cff', '#4fd1c5', '#ff9f5a', '#8bc34a', '#e879f9', '#94a3b8']
const nextColor = (table: 'project' | 'category') => PALETTE[Number(get(`SELECT COUNT(*) c FROM ${table} WHERE color IS NOT NULL`)!.c) % PALETTE.length]

function lookupId(table: Lookup, name?: string | null): number | null {
  const n = name?.trim()
  if (!n) return null
  const r = get(`SELECT id FROM ${table} WHERE name = ?`, n)
  if (r) return r.id
  if (table === 'source') return Number(run('INSERT INTO source(name) VALUES (?)', n).lastInsertRowid)
  return Number(run(`INSERT INTO ${table}(name,color) VALUES (?,?)`, n, nextColor(table)).lastInsertRowid)
}

/** Give every project/category without a colour one from the palette (stable order). */
function ensureColors() {
  for (const t of ['project', 'category'] as const)
    for (const r of all(`SELECT id FROM ${t} WHERE color IS NULL ORDER BY id`)) run(`UPDATE ${t} SET color=? WHERE id=?`, nextColor(t), r.id)
}
export function setColor(table: 'project' | 'category', id: number, color: string) {
  if (table !== 'project' && table !== 'category') throw new Error('Bad table')   // (source has no colour column)
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Bad colour')
  run(`UPDATE ${table} SET color=? WHERE id=?`, color, id); return lists()
}

export function lists() {
  ensureColors()
  return {
    projects: all('SELECT id,name,client,color FROM project WHERE is_archived=0 ORDER BY name'),
    categories: all('SELECT id,name,color FROM category WHERE is_archived=0 ORDER BY name'),
    sources: all('SELECT id,name FROM source WHERE is_archived=0 ORDER BY name')
  }
}
export function addLookup(table: Lookup, name: string) { lookupId(lookupTable(table), name); return lists() }
export function archiveLookup(table: Lookup, id: number) { run(`UPDATE ${lookupTable(table)} SET is_archived=1 WHERE id=?`, id); return lists() }

// ---------- days ----------
function ensureDay(date: string): Row {
  const d = get('SELECT * FROM work_day WHERE local_date=?', date)
  if (d) return d
  run('INSERT INTO work_day(local_date) VALUES (?)', date)
  return get('SELECT * FROM work_day WHERE local_date=?', date)!
}

/** Close open breaks at `at`, never earlier than 1 ms after they started (schema requires end > start). */
function closeBreaks(dayId: number, at: string) {
  for (const b of all('SELECT id,start_at FROM day_break WHERE work_day_id=? AND end_at IS NULL', dayId)) {
    const end = Date.parse(at) > Date.parse(b.start_at) ? at : new Date(Date.parse(b.start_at) + 1).toISOString()
    run('UPDATE day_break SET end_at=? WHERE id=?', end, b.id)
  }
}

export function checkIn(note?: string, at?: string) {
  return tx(() => {
    const day = ensureDay(localDate())
    if (!day.checkin_at) {
      run('UPDATE work_day SET checkin_at=?, planned_note=COALESCE(?,planned_note), checkin_edited=? WHERE id=?',
        at ?? nowIso(), note ?? null, at ? 1 : 0, day.id)
    } else if (note) run('UPDATE work_day SET planned_note=? WHERE id=?', note, day.id)
    return today()
  })
}

export function checkOut(summary?: string, mood?: number | null, at?: string) {
  return tx(() => {
    const day = ensureDay(localDate())
    if (!day.checkin_at) throw new Error('Not checked in today')
    const end = at ?? nowIso()
    // stop running timer and open break first
    stopTimerInternal(end)
    closeBreaks(day.id, end)
    run('UPDATE work_day SET checkout_at=?, summary_note=COALESCE(?,summary_note), mood=COALESCE(?,mood), checkout_edited=? WHERE id=?',
      end, summary ?? null, mood ?? null, at ? 1 : 0, day.id)
    return today()
  })
}

export function reopenDay() {
  const day = ensureDay(localDate())
  run('UPDATE work_day SET checkout_at=NULL WHERE id=?', day.id)
  return today()
}

/** Past days that were checked in but never checked out. */
export function openDays() {
  return all('SELECT local_date, checkin_at FROM work_day WHERE checkin_at IS NOT NULL AND checkout_at IS NULL AND local_date < ? ORDER BY local_date', localDate())
}
/** Close a forgotten day at HH:MM (marked as manually edited). Also ends that day's timer/breaks at the same time. */
export function closeDay(date: string, hhmm: string) {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) throw new Error('Time must be HH:MM')
  const d = get('SELECT * FROM work_day WHERE local_date=?', date)
  if (!d?.checkin_at) throw new Error('That day has no check-in')
  const at = new Date(`${date}T${hhmm}`)
  if (Number.isNaN(+at) || at.toISOString() <= d.checkin_at) throw new Error('Check-out must be after check-in')
  const iso = at.toISOString()
  return tx(() => {
    for (const e of all('SELECT id,start_at FROM entry WHERE local_date=? AND start_at IS NOT NULL AND end_at IS NULL AND deleted_at IS NULL', date)) {
      const end = iso > e.start_at ? iso : new Date(Date.parse(e.start_at) + 60000).toISOString()
      run('UPDATE entry SET end_at=?, minutes=?, updated_at=? WHERE id=?', end, minutesBetween(e.start_at, end), nowIso(), e.id)
    }
    closeBreaks(d.id, iso)
    run('UPDATE work_day SET checkout_at=?, checkout_edited=1 WHERE id=?', iso, d.id)
    return openDays()
  })
}

export function setDayType(date: string, dayType: string) {
  ensureDay(date); run('UPDATE work_day SET day_type=? WHERE local_date=?', dayType, date); return day(date)
}

export function startBreak() {
  const d = ensureDay(localDate())
  if (!get('SELECT 1 x FROM day_break WHERE work_day_id=? AND end_at IS NULL', d.id))
    run('INSERT INTO day_break(work_day_id,start_at) VALUES (?,?)', d.id, nowIso())
  return today()
}
export function endBreak() {
  const d = ensureDay(localDate())
  closeBreaks(d.id, nowIso())
  return today()
}

export function day(date: string) {
  const d = get('SELECT * FROM work_day WHERE local_date=?', date)
  const entries = all(`SELECT e.*, p.name project, p.color project_color, c.name category, s.name source,
        (SELECT group_concat(t.name, ',') FROM entry_tag et JOIN tag t ON t.id=et.tag_id WHERE et.entry_id=e.id) tags
      FROM entry e LEFT JOIN project p ON p.id=e.project_id LEFT JOIN category c ON c.id=e.category_id
      LEFT JOIN source s ON s.id=e.source_id
      WHERE e.local_date=? AND e.deleted_at IS NULL ORDER BY COALESCE(e.start_at,e.created_at)`, date)
  const breaks = d ? all('SELECT * FROM day_break WHERE work_day_id=? ORDER BY start_at', d.id) : []
  const running = entries.find(e => e.start_at && !e.end_at) ?? null
  const loggedMin = entries.reduce((s, e) => s + (e.end_at || !e.start_at ? e.minutes : minutesBetween(e.start_at, nowIso())), 0)
  const present = presentMinutes(d?.checkin_at ?? null, d?.checkout_at ?? null, breaks as any)
  const target = targetMinutes()
  return { date, day: d ?? null, breaks, entries, running, loggedMin, presentMin: present, coverage: coverage(loggedMin, present), targetMin: target,
           onBreak: breaks.some(b => !b.end_at) }
}
export const today = () => day(localDate())

// ---------- entries ----------
export interface EntryInput {
  id?: number; title: string; minutes?: number; start_at?: string | null; end_at?: string | null
  details?: string | null; impact?: string | null; project?: string | null; category?: string | null; source?: string | null
  external_ref?: string | null; is_achievement?: boolean; local_date?: string; tags?: string[]
}

function setTags(entryId: number, tags?: string[]) {
  if (!tags) return
  run('DELETE FROM entry_tag WHERE entry_id=?', entryId)
  for (const t of tags.map(x => x.trim()).filter(Boolean)) {
    run('INSERT OR IGNORE INTO tag(name) VALUES (?)', t)
    run('INSERT OR IGNORE INTO entry_tag(entry_id,tag_id) SELECT ?, id FROM tag WHERE name=?', entryId, t)
  }
}

export function saveEntry(i: EntryInput) {
  if (!i.title?.trim()) throw new Error('Title is required')
  return tx(() => {
    const date = i.local_date ?? localDate()
    const d = ensureDay(date)
    let minutes = Math.max(0, Math.round(i.minutes ?? 0))
    if (i.start_at && i.end_at) minutes = minutesBetween(i.start_at, i.end_at)
    const vals = [i.title.trim(), minutes, i.start_at ?? null, i.end_at ?? null, i.details ?? null, i.impact ?? null,
      lookupId('project', i.project), lookupId('category', i.category), lookupId('source', i.source),
      i.external_ref ?? null, i.is_achievement ? 1 : 0]
    let id = i.id
    if (id) {
      run(`UPDATE entry SET title=?,minutes=?,start_at=?,end_at=?,details=?,impact=?,project_id=?,category_id=?,source_id=?,
           external_ref=?,is_achievement=?,updated_at=?,work_day_id=?,local_date=? WHERE id=?`, ...vals, nowIso(), d.id, date, id)
    } else {
      id = Number(run(`INSERT INTO entry(title,minutes,start_at,end_at,details,impact,project_id,category_id,source_id,external_ref,is_achievement,work_day_id,local_date)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...vals, d.id, date).lastInsertRowid)
    }
    setTags(id, i.tags)
    return get('SELECT * FROM entry WHERE id=?', id)!
  })
}

export function deleteEntry(id: number) { run('UPDATE entry SET deleted_at=? WHERE id=?', nowIso(), id); return true }
export function restoreEntry(id: number) { run('UPDATE entry SET deleted_at=NULL WHERE id=?', id); return true }
export function purgeTrash(olderThanDays = 30) {
  const cutoff = new Date(Date.now() - olderThanDays * 864e5).toISOString()
  return Number(run('DELETE FROM entry WHERE deleted_at IS NOT NULL AND deleted_at < ?', cutoff).changes)
}
export function toggleStar(id: number) { run('UPDATE entry SET is_achievement = 1 - is_achievement WHERE id=?', id); return true }

// ---------- timer ----------
function stopTimerInternal(at = nowIso()) {
  const r = get('SELECT * FROM entry WHERE start_at IS NOT NULL AND end_at IS NULL AND deleted_at IS NULL')
  if (!r) return
  // A timer left running overnight must not swallow the next day: cap it at the end of the day it started on.
  const cap = new Date(`${r.local_date}T23:59:59`).toISOString()
  const end = at > cap ? cap : at
  run('UPDATE entry SET end_at=?, minutes=?, updated_at=? WHERE id=?', end, minutesBetween(r.start_at, end), nowIso(), r.id)
}
export function startTimer(i: Omit<EntryInput, 'minutes' | 'start_at' | 'end_at'>) {
  return tx(() => {
    stopTimerInternal()
    const day = ensureDay(localDate())
    if (!day.checkin_at) checkIn()
    saveEntry({ ...i, start_at: nowIso(), end_at: null, minutes: 0 })
    return today()
  })
}
export function stopTimer() { tx(() => stopTimerInternal()); return today() }

// ---------- browse ----------
export interface Filter { from?: string; to?: string; project?: string; category?: string; source?: string; starred?: boolean; q?: string; trash?: boolean; limit?: number }
export function listEntries(f: Filter = {}) {
  const w: string[] = [f.trash ? 'e.deleted_at IS NOT NULL' : 'e.deleted_at IS NULL']; const p: any[] = []
  if (f.from) { w.push('e.local_date >= ?'); p.push(f.from) }
  if (f.to) { w.push('e.local_date <= ?'); p.push(f.to) }
  if (f.project) { w.push('p.name = ?'); p.push(f.project) }
  if (f.category) { w.push('c.name = ?'); p.push(f.category) }
  if (f.source) { w.push('s.name = ?'); p.push(f.source) }
  if (f.starred) w.push('e.is_achievement = 1')
  if (f.q?.trim()) {
    w.push('e.id IN (SELECT rowid FROM entry_fts WHERE entry_fts MATCH ?)')
    p.push(f.q.trim().split(/\s+/).map(t => `"${t.replace(/"/g, '')}"*`).join(' '))
  }
  return all(`SELECT e.*, p.name project, p.color project_color, c.name category, s.name source,
      (SELECT group_concat(t.name, ',') FROM entry_tag et JOIN tag t ON t.id=et.tag_id WHERE et.entry_id=e.id) tags
    FROM entry e LEFT JOIN project p ON p.id=e.project_id LEFT JOIN category c ON c.id=e.category_id LEFT JOIN source s ON s.id=e.source_id
    WHERE ${w.join(' AND ')} ORDER BY e.local_date DESC, COALESCE(e.start_at,e.created_at) DESC LIMIT ?`, ...p, f.limit ?? 500)
}

// ---------- insights ----------
export function insights(from: string, to: string) {
  const todayStr = localDate()
  const days = all(`SELECT d.*, (SELECT SUM(minutes) FROM entry e WHERE e.work_day_id=d.id AND e.deleted_at IS NULL) logged
                    FROM work_day d WHERE local_date BETWEEN ? AND ? AND day_type IN ('work','wfh','travel') ORDER BY local_date`, from, to)
  // Exact days: checked in AND out. Estimated days: past days with logged time but no check-out (presence := logged time).
  const counted: Row[] = []
  for (const d of days) {
    const logged = d.logged ?? 0
    if (d.checkin_at && d.checkout_at) {
      const br = all('SELECT * FROM day_break WHERE work_day_id=?', d.id)
      counted.push({ ...d, present: presentMinutes(d.checkin_at, d.checkout_at, br as any), logged, estimated: false })
    } else if (d.local_date < todayStr && logged > 0) counted.push({ ...d, present: logged, logged, estimated: true })
  }
  const exact = counted.filter(d => !d.estimated)
  const sum = (xs: Row[], k: string) => xs.reduce((s, d) => s + d[k], 0)
  const totalPresent = sum(counted, 'present'), totalLogged = sum(counted, 'logged')
  const by = (join: string, color: string) => all(`SELECT COALESCE(x.name,'(none)') name, ${color} color, SUM(e.minutes) minutes, COUNT(*) n
      FROM entry e ${join} WHERE e.deleted_at IS NULL AND e.local_date BETWEEN ? AND ? GROUP BY x.id ORDER BY minutes DESC`, from, to)
  const wk = new Map<number, number[]>()
  for (const d of counted) { const k = (new Date(d.local_date + 'T00:00').getDay() + 6) % 7; wk.set(k, [...(wk.get(k) ?? []), d.present]) }
  const target = targetMinutes()
  // this week vs last week (by logged-or-present minutes of counted days)
  const thisWk = weekStart(todayStr); const lastWk = weekStart(new Date(new Date(thisWk + 'T00:00').getTime() - 864e5).toISOString().slice(0, 10))
  // compare like with like: last week only up to the same weekday as today's position in this week
  const idx = (new Date().getDay() + 6) % 7
  const lastCut = localDate(new Date(new Date(lastWk + 'T00:00').getTime() + idx * 864e5 + 3600e3))
  const wkTotal = (w: string, before?: string) => counted.filter(d => weekStart(d.local_date) === w && (!before || d.local_date < before)).reduce((s, d) => s + d.present, 0)
  const workdaysPerWeek = String(get("SELECT value FROM setting WHERE key='workdays'")?.value ?? '1,2,3,4,5').split(',').filter(Boolean).length
  return {
    from, to, daysClosed: exact.length, daysCounted: counted.length, estimatedDays: counted.length - exact.length,
    totalPresentMin: totalPresent, totalLoggedMin: totalLogged,
    avgPresentPerDayMin: counted.length ? totalPresent / counted.length : null,
    avgPresentPerWeekMin: counted.length ? (totalPresent / counted.length) * workdaysPerWeek : null,   // typical full week = avg day x workdays
    coverage: coverage(sum(exact, 'logged'), sum(exact, 'present')), targetMin: target,
    deltaVsTargetMin: counted.length ? totalPresent - target * counted.length : null,
    thisWeekMin: wkTotal(thisWk), lastWeekMin: wkTotal(lastWk, lastCut),
    medianStartMin: median(exact.map(d => minutesOfDay(new Date(d.checkin_at)))),
    medianEndMin: median(exact.map(d => minutesOfDay(new Date(d.checkout_at)))),
    byWeekday: [0, 1, 2, 3, 4, 5, 6].map(k => ({ weekday: k, avgMin: wk.get(k) ? wk.get(k)!.reduce((a, b) => a + b, 0) / wk.get(k)!.length : null })),
    byProject: by('LEFT JOIN project x ON x.id=e.project_id', 'x.color'),
    byCategory: by('LEFT JOIN category x ON x.id=e.category_id', 'x.color'),
    bySource: by('LEFT JOIN source x ON x.id=e.source_id', 'NULL'),
    daily: counted.map(d => ({ date: d.local_date, presentMin: d.present, loggedMin: d.logged, estimated: d.estimated })),
    missingDays: missingDays(from, to)
  }
}

/** Week grid: rows = projects, columns = 7 days starting at `start` (a Monday). */
export function weekGrid(start: string) {
  const dates: string[] = []
  for (let i = 0; i < 7; i++) { const d = new Date(start + 'T00:00'); d.setDate(d.getDate() + i); dates.push(localDate(d)) }
  const raw = all(`SELECT p.id pid, COALESCE(p.name,'(none)') project, p.color color, e.local_date d, SUM(e.minutes) m
      FROM entry e LEFT JOIN project p ON p.id=e.project_id
      WHERE e.deleted_at IS NULL AND e.local_date BETWEEN ? AND ? GROUP BY p.id, e.local_date`, dates[0], dates[6])
  const rows = new Map<string, { project: string; color: string | null; cells: number[]; total: number }>()
  for (const r of raw) {
    const row = rows.get(r.project) ?? { project: r.project, color: r.color, cells: Array(7).fill(0), total: 0 }
    row.cells[dates.indexOf(r.d)] += r.m; row.total += r.m; rows.set(r.project, row)
  }
  const list = [...rows.values()].sort((a, b) => b.total - a.total)
  const dayTotals = dates.map((_, i) => list.reduce((s, r) => s + r.cells[i], 0))
  const target = targetMinutes()
  const wd = String(get("SELECT value FROM setting WHERE key='workdays'")?.value ?? '1,2,3,4,5').split(',').map(Number)
  return { start, dates, rows: list, dayTotals, grandTotal: dayTotals.reduce((a, b) => a + b, 0), targetMin: target,
           workdays: dates.map(d => wd.includes(new Date(d + 'T00:00').getDay() || 7)) }
}

/** Workdays in range (not future) with no check-in and no entries. */
export function missingDays(from: string, to: string): string[] {
  const wd = String(get("SELECT value FROM setting WHERE key='workdays'")?.value ?? '1,2,3,4,5').split(',').map(Number)
  const have = new Set(all(`SELECT local_date d FROM work_day w WHERE local_date BETWEEN ? AND ?
      AND (checkin_at IS NOT NULL OR day_type!='work' OR EXISTS(SELECT 1 FROM entry e WHERE e.work_day_id=w.id AND e.deleted_at IS NULL))`, from, to).map(r => r.d))
  const out: string[] = []; const last = localDate()
  const first = get('SELECT MIN(local_date) m FROM work_day')?.m as string | undefined
  if (!first) return out                       // nothing ever logged: nothing can be "missing"
  if (first > from) from = first               // only count days since I started using the app
  for (let d = new Date(from + 'T00:00'); localDate(d) <= to && localDate(d) < last; d.setDate(d.getDate() + 1)) {
    const iso = d.getDay() === 0 ? 7 : d.getDay()
    if (wd.includes(iso) && !have.has(localDate(d))) out.push(localDate(d))
  }
  return out
}

// ---------- settings / reminders / reviews ----------
const PROTECTED = /^pin_/   // security keys are managed only by lock.ts, never via the generic settings API
export function getSettings() { return Object.fromEntries(all('SELECT key,value FROM setting').filter(r => !PROTECTED.test(r.key)).map(r => [r.key, r.value])) }
export function setSetting(key: string, value: string) {
  if (PROTECTED.test(key)) throw new Error('Protected setting')
  run('INSERT INTO setting(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, value); return getSettings()
}
export const listReminders = () => all('SELECT * FROM reminder ORDER BY id')
export function saveReminder(r: Row) {
  run('UPDATE reminder SET label=?,time_local=?,interval_min=?,weekdays=?,is_enabled=?,snooze_min=? WHERE id=?',
    r.label ?? null, r.time_local ?? null, r.interval_min ?? null, r.weekdays, r.is_enabled ? 1 : 0, r.snooze_min ?? 10, r.id)
  return listReminders()
}
export function saveReview(period: string, v: { wins?: string; challenges?: string; learned?: string; next_goals?: string }) {
  run(`INSERT INTO review_note(period,wins,challenges,learned,next_goals) VALUES (?,?,?,?,?)
       ON CONFLICT(period) DO UPDATE SET wins=excluded.wins,challenges=excluded.challenges,learned=excluded.learned,next_goals=excluded.next_goals`,
    period, v.wins ?? null, v.challenges ?? null, v.learned ?? null, v.next_goals ?? null)
  return get('SELECT * FROM review_note WHERE period=?', period)
}
export const getReview = (period: string) => get('SELECT * FROM review_note WHERE period=?', period) ?? null
export const listReviews = () => all('SELECT * FROM review_note ORDER BY period DESC')

// ---------- reports ----------
export function reportMarkdown(from: string, to: string): string {
  const ins = insights(from, to); const h = (m: number | null) => m == null ? '-' : (m / 60).toFixed(1) + ' h'
  const L: string[] = [`# Work summary ${from} to ${to}`, '',
    `- Days counted: **${ins.daysCounted}**${ins.estimatedDays ? ` (${ins.estimatedDays} estimated from logged time, no check-out)` : ''}`, `- Average present: **${h(ins.avgPresentPerDayMin)}/day**, **${h(ins.avgPresentPerWeekMin)}/week**`,
    `- Total logged: ${h(ins.totalLoggedMin)} of ${h(ins.totalPresentMin)} present (coverage ${ins.coverage == null ? '-' : Math.round(ins.coverage * 100) + '%'})`, '']
  for (const [t, rows] of [['By project', ins.byProject], ['By category', ins.byCategory], ['By source', ins.bySource]] as const) {
    L.push(`## ${t}`, '', '| Name | Hours | Entries |', '|---|---|---|', ...rows.map(r => `| ${r.name} | ${(r.minutes / 60).toFixed(1)} | ${r.n} |`), '')
  }
  const ach = listEntries({ from, to, starred: true, limit: 2000 }).reverse()
  L.push('## Achievements', '', ...(ach.length ? ach.map(e => `- **${e.local_date}** [${e.project ?? '-'}] ${e.title}${e.impact ? ` — _${e.impact}_` : ''}`) : ['_None starred._']), '')
  const imp = listEntries({ from, to, limit: 5000 }).filter(e => e.impact && !e.is_achievement).reverse()
  if (imp.length) L.push('## Other outcomes', '', ...imp.map(e => `- ${e.local_date} ${e.title} — ${e.impact}`), '')
  return L.join('\n')
}

export function entriesCsv(from: string, to: string): string {
  const q = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const rows = listEntries({ from, to, limit: 100000 }).reverse()
  return ['date,hours,source,project,category,title,details,impact,starred,ref',
    ...rows.map(e => [e.local_date, (e.minutes / 60).toFixed(2), e.source, e.project, e.category, e.title, e.details, e.impact, e.is_achievement, e.external_ref].map(q).join(','))].join('\n')
}

/** One-time import of the legacy PowerShell log.csv (date,hours,source,project,category,description,impact). */
export function importLegacyCsv(text: string): number {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
  const parse = (l: string) => { const out: string[] = []; let cur = '', q = false
    for (let i = 0; i < l.length; i++) { const c = l[i]
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false; else cur += c }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = '' } else cur += c }
    out.push(cur); return out }
  let n = 0
  tx(() => { for (const l of lines.slice(1)) {
    const [date, hours, source, project, category, description, impact] = parse(l)
    if (!date || !description) continue
    saveEntry({ local_date: date, minutes: Math.round(Number(hours) * 60), source, project, category, title: description, impact: impact || null }); n++
  } })
  return n
}
