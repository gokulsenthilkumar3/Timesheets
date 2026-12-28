import { getDb, tx } from './db'
import { all, get, Lookup, lookupId, lookupTable, nextColor, nowIso, Row, run, putTags } from './rows'
import { dayShares, recomputeDay, refreshEntry } from './credit'
import { addDays } from '../core/tasks'
import { dayLoad, listGoals, listPlan } from './plan'
import { localDate, presentMinutes, coverage, weekStart, median, minutesOfDay, secondsBetween, splitAtMidnight } from '../core/time'

export * from './tasks'
export * from './plan'
export * from './library'

/** Target minutes per day; falls back to 8h if the setting is blank/invalid/<=0. */
export function targetMinutes(): number {
  const h = Number(get("SELECT value FROM setting WHERE key='target_hours_per_day'")?.value)
  return (Number.isFinite(h) && h > 0 && h <= 24 ? h : 8) * 60
}

// ---------- lookups ----------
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
    sources: all('SELECT id,name,url_pattern FROM source WHERE is_archived=0 ORDER BY name'),
    tags: all('SELECT id,name FROM tag ORDER BY name COLLATE NOCASE')
  }
}
export function addLookup(table: Lookup, name: string) { lookupId(lookupTable(table), name); return lists() }
export function archiveLookup(table: Lookup, id: number) { run(`UPDATE ${lookupTable(table)} SET is_archived=1 WHERE id=?`, id); return lists() }
export function unarchiveLookup(table: Lookup, id: number) { run(`UPDATE ${lookupTable(table)} SET is_archived=0 WHERE id=?`, id); return lists() }

// ---------- days ----------
/** A real calendar date as YYYY-MM-DD (rejects 2026-02-30, 2025-13-45, garbage). */
export function isRealDate(d: unknown): d is string {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false
  const [y, m, dd] = d.split('-').map(Number); const x = new Date(y, m - 1, dd)
  return y >= 1970 && y <= 2100 && x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === dd
}
function ensureDay(date: string): Row {
  if (!isRealDate(date)) throw new Error(`Not a valid date: ${String(date).slice(0, 20)}`)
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
    closeBreaks(day.id, end); run("DELETE FROM setting WHERE key='break_paused'")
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

/** Get today ready for work: check in, come back after a check-out (the time off becomes a break), and end any open break. */
function resumeDay(day: Row) {
  const now = nowIso()
  if (!day.checkin_at) checkIn()
  else if (day.checkout_at) {
    if (now > day.checkout_at) run("INSERT INTO day_break(work_day_id,start_at,end_at,label) VALUES (?,?,?,'Off work')", day.id, day.checkout_at, now)
    run('UPDATE work_day SET checkout_at=NULL, checkout_edited=0 WHERE id=?', day.id)
  }
  closeBreaks(day.id, now); run("DELETE FROM setting WHERE key='break_paused'")
}

/** Past days that were checked in but never checked out. */
export function openDays() {
  return all('SELECT local_date, checkin_at FROM work_day WHERE checkin_at IS NOT NULL AND checkout_at IS NULL AND local_date < ? ORDER BY local_date', localDate())
}
/** Close a forgotten day at HH:MM (marked as manually edited). A time up to 05:00 that is before the check-in means the next morning. Also ends that day's timer/breaks at the same time. */
export function closeDay(date: string, hhmm: string) {
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(hhmm)) throw new Error('Time must be HH:MM or HH:MM:SS')
  const d = get('SELECT * FROM work_day WHERE local_date=?', date)
  if (!d?.checkin_at) throw new Error('That day has no check-in')
  const at = new Date(`${date}T${hhmm}`)
  if (hhmm <= '05:00' && !Number.isNaN(+at) && at.toISOString() <= d.checkin_at) at.setDate(at.getDate() + 1)
  if (+at > Date.now()) throw new Error('Check-out cannot be in the future')
  if (Number.isNaN(+at) || at.toISOString() <= d.checkin_at) throw new Error('Check-out must be after check-in')
  const iso = at.toISOString()
  return tx(() => {
    for (const r of all('SELECT s.*, e.local_date FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.end_at IS NULL AND s.is_background=0 AND e.local_date=?', date)) closeSpan(r, iso)
    closeBreaks(d.id, iso)
    run('UPDATE work_day SET checkout_at=?, checkout_edited=1 WHERE id=?', iso, d.id)
    return openDays()
  })
}

export function setDayType(date: string, dayType: string) {
  ensureDay(date); run('UPDATE work_day SET day_type=? WHERE local_date=?', dayType, date); return day(date)
}

export function startBreak(label?: string) {
  return tx(() => {
    const d = ensureDay(localDate())
    if (!get('SELECT 1 x FROM day_break WHERE work_day_id=? AND end_at IS NULL', d.id)) {
      // a break must not count as work: pause the timer, and remember the task so ending the break carries on with it
      const r = get('SELECT entry_id FROM entry_span WHERE end_at IS NULL AND is_background=0'); stopTimerInternal()
      if (r) run("INSERT INTO setting(key,value) VALUES ('break_paused',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", String(r.entry_id))
      run('INSERT INTO day_break(work_day_id,start_at,label) VALUES (?,?,?)', d.id, nowIso(), typeof label === 'string' && label.trim() ? label.trim().slice(0, 60) : null)
    }
    return today()
  })
}
export function endBreak() {
  return tx(() => {
    const d = ensureDay(localDate()); const wasOnBreak = !!get('SELECT 1 x FROM day_break WHERE work_day_id=? AND end_at IS NULL', d.id)
    closeBreaks(d.id, nowIso())
    const paused = Number(get("SELECT value FROM setting WHERE key='break_paused'")?.value ?? 0)
    run("DELETE FROM setting WHERE key='break_paused'")
    if (wasOnBreak && !d.checkout_at && paused && get('SELECT 1 x FROM entry WHERE id=? AND local_date=? AND deleted_at IS NULL', paused, d.local_date)) return continueEntry(paused)
    return today()
  })
}

/** Attach each entry's sessions, and (for a task that continues on other days) the total over all its days. */
function decorate(rows: Row[]): Row[] {
  if (!rows.length) return rows
  const ph = (n: number) => Array(n).fill('?').join(',')
  const ids = rows.map(r => r.id)
  const spans = all(`SELECT id, entry_id, start_at, end_at, seconds FROM entry_span WHERE entry_id IN (${ph(ids.length)}) ORDER BY start_at`, ...ids)
  const sids = [...new Set(rows.map(r => r.series_id).filter(Boolean))]
  const ser = sids.length ? all(`SELECT series_id, COUNT(*) days, SUM(seconds) seconds FROM entry WHERE deleted_at IS NULL AND series_id IN (${ph(sids.length)}) GROUP BY series_id`, ...sids) : []
  return rows.map(r => {
    const mine = spans.filter(x => x.entry_id === r.id); const sr = ser.find(x => x.series_id === r.series_id)
    const run = mine.find(x => !x.end_at)
    const wall = mine.reduce((t, x) => t + (x.end_at ? x.seconds : elapsedSec(x.start_at)), 0)
    // wall_sec = time on the clock; live_sec = what counts as work right now (background: nothing; shared time: only its part)
    return { ...r, spans: mine, running_since: run?.start_at ?? null, wall_sec: mine.length ? wall : r.seconds, live_sec: r.is_background ? 0 : r.seconds + (run ? elapsedSec(run.start_at) : 0), series_days: sr?.days ?? 1, series_seconds: sr?.seconds ?? r.seconds }
  })
}
const elapsedSec = (startIso: string) => secondsBetween(startIso, nowIso())

export function day(date: string) {
  const d = get('SELECT * FROM work_day WHERE local_date=?', date)
  const entries = decorate(all(`SELECT e.*, p.name project, p.color project_color, c.name category, s.name source, s.url_pattern source_url,
        (SELECT group_concat(t.name, ',') FROM entry_tag et JOIN tag t ON t.id=et.tag_id WHERE et.entry_id=e.id) tags
      FROM entry e LEFT JOIN project p ON p.id=e.project_id LEFT JOIN category c ON c.id=e.category_id
      LEFT JOIN source s ON s.id=e.source_id
      WHERE e.local_date=? AND e.deleted_at IS NULL ORDER BY COALESCE(e.start_at,e.created_at)`, date))
  const breaks = d ? all('SELECT * FROM day_break WHERE work_day_id=? ORDER BY start_at', d.id) : []
  const shares = dayShares(getDb(), date, Date.now()).entry
  for (const e of entries) if (shares.has(e.id)) e.live_sec = shares.get(e.id)
  const runEntry = entries.find(e => e.running_since && !e.is_background) ?? null
  const running: Row | null = runEntry ? { ...runEntry, start_at: runEntry.running_since } : null   // "timer running since" = the live session, not the entry's first
  const loggedSec = entries.reduce((s, e) => s + e.live_sec, 0)
  const loggedMin = loggedSec / 60
  const present = presentMinutes(d?.checkin_at ?? null, d?.checkout_at ?? null, breaks as any)
  const target = targetMinutes()
  return { date, day: d ?? null, breaks, entries, running, loggedMin, loggedSec, presentMin: present, coverage: coverage(loggedMin, present), targetMin: target, background: runningBackground(),
           onBreak: breaks.some(b => !b.end_at) }
}
export const today = () => day(localDate())
/** Background tasks running now, whatever day they were started on. */
const runningBackground = () => all(`SELECT e.id, e.title, p.name project, p.color project_color, s.start_at FROM entry_span s JOIN entry e ON e.id=s.entry_id LEFT JOIN project p ON p.id=e.project_id
  WHERE s.end_at IS NULL AND s.is_background=1 AND e.deleted_at IS NULL ORDER BY s.start_at`)

// ---------- entries ----------
export interface SessionIn { start_at: string; end_at?: string | null }
export interface EntryInput {
  id?: number; title: string; minutes?: number; seconds?: number; start_at?: string | null; end_at?: string | null
  /** Sessions (each start/end to the second). undefined = leave timing alone / duration-only; [] = duration-only. They may be on different days. */
  sessions?: SessionIn[]
  details?: string | null; impact?: string | null; project?: string | null; category?: string | null; source?: string | null
  external_ref?: string | null; is_achievement?: boolean; local_date?: string; tags?: string[]
  /** Runs beside other work (build, test run, AI agent): on the day log, but adds no hours. undefined = leave as it is. */
  is_background?: boolean
  /** The planned task this time belongs to. undefined = leave as it is. */
  task_id?: number | null
}

const setTags = (entryId: number, tags?: string[]) => { if (tags) putTags('entry', entryId, tags) }

/** Recompute an entry's total and first-start/last-end from its sessions (a running session counts when it is stopped). */
function recompute(id: number) {
  if (!refreshEntry(getDb(), id)) return
  run('UPDATE entry SET updated_at=? WHERE id=?', nowIso(), id)
  recomputeDay(getDb(), get('SELECT local_date d FROM entry WHERE id=?', id)!.d)      // its time may be shared with other tasks of that day
}

interface Piece { date: string; start: string; end: string | null }
/** Validate sessions and cut any that cross midnight into one piece per day. */
function normalizeSessions(ss: SessionIn[]): Piece[] {
  const out: Piece[] = []
  for (const x of ss) {
    const st = Date.parse(x.start_at); if (!x.start_at || Number.isNaN(st)) throw new Error('Each session needs a start time')
    if (!x.end_at) { out.push({ date: localDate(new Date(st)), start: new Date(st).toISOString(), end: null }); continue }
    const en = Date.parse(x.end_at); if (Number.isNaN(en)) throw new Error('Bad end time')
    if (en <= st) throw new Error('A session must end after it starts')
    if (en - st > 24 * 3600e3) throw new Error('A single session cannot be longer than 24 hours')
    for (const p of splitAtMidnight(new Date(st).toISOString(), new Date(en).toISOString())) out.push({ date: p.date, start: p.start, end: p.end })
  }
  if (out.filter(p => !p.end).length > 1) throw new Error('Only one session can be running')
  const sorted = [...out].sort((a, b) => (a.start < b.start ? -1 : 1))
  for (let i = 1; i < sorted.length; i++) if (sorted[i].start < (sorted[i - 1].end ?? '9999')) throw new Error('Two sessions overlap in time')
  return out
}

function closeSpan(r: Row, at: string) {
  // A timer left running overnight must not swallow the next day: cap it at the end of the day it started on.
  const cap = new Date(`${r.local_date}T23:59:59`).toISOString()
  let end = at > cap && !r.is_background ? cap : at      // (a background task adds no hours, so it may run into the night)
  if (end <= r.start_at) end = new Date(Date.parse(r.start_at) + 1000).toISOString()
  run('UPDATE entry_span SET end_at=?, seconds=? WHERE id=?', end, secondsBetween(r.start_at, end), r.id)
  recompute(r.entry_id)
}
function endRunningSpansOf(entryId: number) {
  for (const r of all('SELECT s.*, e.local_date FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.entry_id=? AND s.end_at IS NULL', entryId)) closeSpan(r, nowIso())
}

export function saveEntry(i: EntryInput) {
  if (!i.title?.trim()) throw new Error('Title is required')
  return tx(() => {
    let sessions = i.sessions
    if (sessions === undefined && i.start_at) sessions = [{ start_at: i.start_at, end_at: i.end_at ?? null }]   // older single start/end callers
    const meta = () => [i.title.trim(), i.details ?? null, i.impact ?? null, lookupId('project', i.project), lookupId('category', i.category),
      lookupId('source', i.source), i.external_ref ?? null, i.is_achievement ? 1 : 0, bg] as const
    const base = i.id ? get('SELECT * FROM entry WHERE id=?', i.id) : undefined
    const task = i.task_id !== undefined ? i.task_id : base?.task_id ?? null
    const bg = (i.is_background ?? !!base?.is_background) ? 1 : 0
    if (i.id && !base) throw new Error('Entry not found')

    // ---- no sessions: a duration-only entry, or a metadata-only edit of a timed one ----
    if (sessions === undefined || sessions.length === 0) {
      const date = i.local_date ?? base?.local_date ?? localDate()
      const d = ensureDay(date)
      const hasSpans = !!base && !!get('SELECT 1 x FROM entry_span WHERE entry_id=?', base.id)
      const cleared = sessions !== undefined && sessions.length === 0          // explicit "no sessions": back to a plain duration
      if (bg && (cleared || !hasSpans)) throw new Error('A background task needs a start and an end time')
      const rawSecs = i.seconds ?? (i.minutes ?? 0) * 60
      if (!Number.isFinite(rawSecs) || rawSecs < 0) throw new Error('Duration must be a positive number')
      if (rawSecs > 86400) throw new Error('A single entry cannot be longer than 24 hours. Add sessions on separate days instead.')
      const secs = Math.round(rawSecs)
      let id = base?.id
      if (base) {
        const timingKept = hasSpans && !cleared
        if (cleared && hasSpans) { endRunningSpansOf(base.id); run('DELETE FROM entry_span WHERE entry_id=?', base.id) }
        run(`UPDATE entry SET title=?,details=?,impact=?,project_id=?,category_id=?,source_id=?,external_ref=?,is_achievement=?,is_background=?,updated_at=?,work_day_id=?,local_date=?
             ${timingKept ? '' : ',seconds=?,minutes=?,start_at=NULL,end_at=NULL'} WHERE id=?`,
          ...meta(), nowIso(), d.id, timingKept ? base.local_date : date, ...(timingKept ? [] : [secs, secs / 60]), base.id)
        if (timingKept && bg !== base.is_background) {
          if (!bg && get('SELECT 1 x FROM entry_span WHERE entry_id=? AND end_at IS NULL', base.id)) oneTimer([base.id])
          run('UPDATE entry_span SET is_background=? WHERE entry_id=?', bg, base.id); recompute(base.id)
        }
        if (cleared && base.series_id) for (const m of all('SELECT id FROM entry WHERE series_id=? AND id<>? AND deleted_at IS NULL', base.series_id, base.id)) { endRunningSpansOf(m.id); run('UPDATE entry SET deleted_at=? WHERE id=?', nowIso(), m.id) }
        if (cleared) run('UPDATE entry SET series_id=NULL WHERE id=?', base.id)
      } else {
        id = Number(run(`INSERT INTO entry(title,details,impact,project_id,category_id,source_id,external_ref,is_achievement,is_background,seconds,minutes,work_day_id,local_date)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, ...meta(), secs, secs / 60, d.id, date).lastInsertRowid)
      }
      run('UPDATE entry SET task_id=? WHERE id=?', task, id!); setTags(id!, i.tags); for (const x of new Set([date, base?.local_date ?? date])) recomputeDay(getDb(), x)
      return get('SELECT * FROM entry WHERE id=?', id)!
    }

    // ---- sessions (possibly on several days): one entry per day, linked as a series ----
    const pieces = normalizeSessions(sessions)
    const byDate = new Map<string, Piece[]>(); for (const p of pieces) byDate.set(p.date, [...(byDate.get(p.date) ?? []), p])
    const dates = [...byDate.keys()].sort()
    const members = base ? (base.series_id ? all('SELECT * FROM entry WHERE series_id=? AND deleted_at IS NULL ORDER BY local_date', base.series_id) : [base]) : []
    const existing = new Map<string, Row>(); for (const m of members) if (!existing.has(m.local_date)) existing.set(m.local_date, m)
    const kept: Row[] = []
    if (!bg && pieces.some(p => !p.end)) oneTimer(members.map(m => m.id))
    for (const date of dates) {
      const d = ensureDay(date); let m = existing.get(date)
      if (m) {
        run(`UPDATE entry SET title=?,details=?,impact=?,project_id=?,category_id=?,source_id=?,external_ref=?,is_achievement=?,is_background=?,updated_at=?,work_day_id=?,local_date=? WHERE id=?`, ...meta(), nowIso(), d.id, date, m.id)
      } else {
        const id = Number(run(`INSERT INTO entry(title,details,impact,project_id,category_id,source_id,external_ref,is_achievement,is_background,work_day_id,local_date)
             VALUES (?,?,?,?,?,?,?,?,?,?,?)`, ...meta(), d.id, date).lastInsertRowid)
        m = get('SELECT * FROM entry WHERE id=?', id)!
      }
      run('DELETE FROM entry_span WHERE entry_id=?', m.id)
      for (const p of byDate.get(date)!) run('INSERT INTO entry_span(entry_id,start_at,end_at,seconds,is_background) VALUES (?,?,?,?,?)', m.id, p.start, p.end, p.end ? secondsBetween(p.start, p.end) : 0, bg)
      run('UPDATE entry SET task_id=? WHERE id=?', task, m.id); recompute(m.id); setTags(m.id, i.tags); kept.push(m)
    }
    for (const m of members) if (!kept.some(k => k.id === m.id)) { endRunningSpansOf(m.id); run('UPDATE entry SET deleted_at=?, series_id=NULL WHERE id=?', nowIso(), m.id) }
    const sid = kept.length > 1 ? (base?.series_id ?? kept[0].id) : null
    for (const k of kept) run('UPDATE entry SET series_id=? WHERE id=?', sid, k.id)
    for (const x of new Set([...dates, ...members.map(m => m.local_date)])) recomputeDay(getDb(), x)
    const primary = kept.find(k => k.local_date === (i.local_date ?? base?.local_date)) ?? kept[0]
    return get('SELECT * FROM entry WHERE id=?', primary.id)!
  })
}

/** Every session of an entry's whole task (all days), for the edit form. */
export function entrySessions(id: number) {
  const e = get('SELECT * FROM entry WHERE id=?', id); if (!e) throw new Error('Entry not found')
  const ms = e.series_id ? all('SELECT id FROM entry WHERE series_id=? AND deleted_at IS NULL', e.series_id) : [{ id }]
  const ph = ms.map(() => '?').join(',')
  return all(`SELECT s.id, s.entry_id, e.local_date, s.start_at, s.end_at, s.seconds FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.entry_id IN (${ph}) ORDER BY s.start_at`, ...ms.map(m => m.id))
}

/** Drag a block on the calendar: a new start and end for one session. A running one keeps running (only its start changes). Returns the session's id, or null when it was rebuilt. */
export function moveSession(spanId: number, startAt: string, endAt: string | null): number | null {
  const s = get('SELECT * FROM entry_span WHERE id=?', spanId), e = s && get('SELECT * FROM entry WHERE id=? AND deleted_at IS NULL', s.entry_id); if (!s || !e) throw new Error('This work no longer exists')
  const a = new Date(startAt), b = s.end_at ? new Date(endAt ?? NaN) : new Date(); if (Number.isNaN(+a) || Number.isNaN(+b)) throw new Error('Bad time')
  if (+a > Date.now()) throw new Error('Work that is done cannot be in the future. Add it to your plan instead.')
  if (+b <= +a) throw new Error('A session must end after it starts'); if (splitAtMidnight(a.toISOString(), b.toISOString()).length > 1) throw new Error('Keep it within one day, or edit the entry to go past midnight')
  const date = localDate(a), start = a.toISOString(), end = s.end_at ? b.toISOString() : null
  return tx(() => {
    const own = all('SELECT x.id, x.start_at, x.end_at FROM entry_span x JOIN entry m ON m.id=x.entry_id WHERE m.deleted_at IS NULL AND (m.id=? OR m.series_id=?)', e.id, e.series_id)
    if (own.some(x => x.id !== spanId && Date.parse(x.start_at) < +b && (x.end_at ? Date.parse(x.end_at) : Date.now()) > +a)) throw new Error('This work already has another session at that time')
    if (date !== e.local_date && own.length > 1) {      // one day of a longer piece of work: let saveEntry sort the sessions into days
      const n = get('SELECT p.name project, c.name category, s.name source FROM entry e LEFT JOIN project p ON p.id=e.project_id LEFT JOIN category c ON c.id=e.category_id LEFT JOIN source s ON s.id=e.source_id WHERE e.id=?', e.id)!
      saveEntry({ ...e, ...n, id: e.id, title: e.title, is_achievement: !!e.is_achievement, is_background: !!e.is_background, sessions: own.map(x => (x.id === spanId ? { start_at: start, end_at: end } : x)) as SessionIn[],
        tags: all('SELECT g.name n FROM entry_tag x JOIN tag g ON g.id=x.tag_id WHERE x.entry_id=?', e.id).map(r => r.n) }); return null
    }
    if (date !== e.local_date) run('UPDATE entry SET local_date=?, work_day_id=? WHERE id=?', date, ensureDay(date).id, e.id)
    run('UPDATE entry_span SET start_at=?, end_at=?, seconds=? WHERE id=?', start, end, end ? secondsBetween(start, end) : 0, spanId)
    recompute(e.id); if (date !== e.local_date) recomputeDay(getDb(), e.local_date); return spanId
  })
}

const dateOf = (id: number): string => get('SELECT local_date d FROM entry WHERE id=?', id)?.d ?? localDate()
export function deleteEntry(id: number) { return tx(() => { endRunningSpansOf(id); run('UPDATE entry SET deleted_at=? WHERE id=?', nowIso(), id); recomputeDay(getDb(), dateOf(id)); return true }) }
export function restoreEntry(id: number) { return tx(() => { run('UPDATE entry SET deleted_at=NULL WHERE id=?', id); recomputeDay(getDb(), dateOf(id)); return true }) }
export function purgeTrash(olderThanDays = 30) {
  const cutoff = new Date(Date.now() - olderThanDays * 864e5).toISOString()
  run('DELETE FROM task WHERE deleted_at IS NOT NULL AND deleted_at < ?', cutoff)
  return Number(run('DELETE FROM entry WHERE deleted_at IS NOT NULL AND deleted_at < ?', cutoff).changes)
}
export function toggleStar(id: number) { run('UPDATE entry SET is_achievement = 1 - is_achievement WHERE id=?', id); return true }

// ---------- timer ----------
/** The one running focus session (background tasks run beside it and are left alone). */
const runningFocus = () => get('SELECT s.*, e.local_date, e.title FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.end_at IS NULL AND s.is_background=0')
/** Refuse a second focus timer with a message the user understands (the DB index would refuse it anyway). */
function oneTimer(own: number[]) { const r = runningFocus(); if (r && !own.includes(r.entry_id)) throw new Error(`A timer is already running: ${r.title}. Stop it first, or mark one of them as background.`) }
function stopTimerInternal(at = nowIso()) {
  const r = runningFocus()
  if (r) closeSpan(r, at)
}
export function startTimer(i: Omit<EntryInput, 'minutes' | 'seconds' | 'start_at' | 'end_at' | 'sessions'>) {
  return tx(() => {
    if (i.is_background) { saveEntry({ ...i, sessions: [{ start_at: nowIso(), end_at: null }] }); return today() }
    stopTimerInternal()
    resumeDay(ensureDay(localDate()))
    saveEntry({ ...i, sessions: [{ start_at: nowIso(), end_at: null }] })
    return today()
  })
}
export function stopTimer() { tx(() => stopTimerInternal()); return today() }
/** Stop one particular task (used for background tasks, of which several can run). */
export function stopEntry(id: number) { tx(() => endRunningSpansOf(id)); return today() }

/** Carry on with an earlier task: starts a new session today on the same task (linked to its earlier days). */
export function continueEntry(id: number) {
  return tx(() => {
    const e = get('SELECT * FROM entry WHERE id=? AND deleted_at IS NULL', id); if (!e) throw new Error('Entry not found')
    if (get('SELECT 1 x FROM entry_span WHERE entry_id=? AND end_at IS NULL', id)) return today()      // already running
    const date = localDate(); const day = ensureDay(date)
    if (!e.is_background) { stopTimerInternal(); resumeDay(day) }
    const sid = e.series_id ?? e.id
    let target = e.local_date === date ? e : get('SELECT * FROM entry WHERE series_id=? AND local_date=? AND deleted_at IS NULL', sid, date)
    if (!target) {
      const nid = Number(run(`INSERT INTO entry(title,details,impact,project_id,category_id,source_id,external_ref,is_achievement,is_background,task_id,work_day_id,local_date,series_id)
        SELECT title,details,impact,project_id,category_id,source_id,external_ref,is_achievement,is_background,task_id,?,?,? FROM entry WHERE id=?`, day.id, date, sid, e.id).lastInsertRowid)
      run('INSERT OR IGNORE INTO entry_tag(entry_id,tag_id) SELECT ?, tag_id FROM entry_tag WHERE entry_id=?', nid, e.id)
      target = get('SELECT * FROM entry WHERE id=?', nid)!
    }
    if (target.id !== e.id || e.series_id == null) { run('UPDATE entry SET series_id=? WHERE id IN (?,?)', sid, e.id, target.id) }
    run('INSERT INTO entry_span(entry_id,start_at,end_at,seconds,is_background) VALUES (?,?,NULL,0,?)', target.id, nowIso(), e.is_background)
    recompute(target.id)
    return today()
  })
}

// ---------- quick switch ----------
export interface QuickTask { id: number; title: string; project: string | null; color: string | null; pinned: boolean; running: boolean; todaySec: number; last: string }
const taskKey = (title: string, projectId: number | null) => `${title.trim().toLowerCase()}|${projectId ?? ''}`
/** Tasks to switch between: pinned first, then the most recent. The same task on several days (or typed again) appears once. */
export function quickTasks(limit = 9): QuickTask[] {
  const now = nowIso(), t = localDate(); const since = localDate(new Date(Date.now() - 60 * 864e5))
  const rows = all(`SELECT e.id, e.title, e.project_id, e.series_id, e.local_date, e.seconds, e.is_pinned, e.start_at, e.end_at, e.created_at, p.name project, p.color color
    FROM entry e LEFT JOIN project p ON p.id=e.project_id WHERE e.deleted_at IS NULL AND e.is_background=0 AND (e.local_date>=? OR e.is_pinned=1)`, since)
  const live = dayShares(getDb(), t, Date.now()).entry
  const byTask = new Map<string, QuickTask>(); const seriesKey = new Map<number, string>()
  const lastOf = (r: Row): string => (r.start_at && !r.end_at ? now : r.end_at ?? r.created_at)
  for (const r of rows.sort((a, b) => (lastOf(a) < lastOf(b) ? 1 : lastOf(a) > lastOf(b) ? -1 : b.id - a.id))) {      // newest first, so the newest wording wins
    const key = (r.series_id && seriesKey.get(r.series_id)) || taskKey(r.title, r.project_id); if (r.series_id) seriesKey.set(r.series_id, key)
    const q = byTask.get(key) ?? { id: r.id, title: r.title, project: r.project, color: r.color, pinned: false, running: false, todaySec: 0, last: lastOf(r) }
    q.pinned ||= !!r.is_pinned; q.running ||= !!(r.start_at && !r.end_at); if (r.local_date === t) q.todaySec += live.get(r.id) ?? r.seconds
    byTask.set(key, q)
  }
  const list = [...byTask.values()]; const pinned = list.filter(q => q.pinned)
  return [...pinned, ...list.filter(q => !q.pinned).slice(0, Math.max(0, limit - pinned.length))]
}
/** Pin or unpin a task (all its days). */
export function togglePin(id: number): boolean {
  return tx(() => {
    const e = get('SELECT * FROM entry WHERE id=?', id); if (!e) throw new Error('Entry not found')
    const same = all('SELECT id, title, project_id, series_id, is_pinned FROM entry WHERE deleted_at IS NULL AND (is_pinned=1 OR id=?)', id)
      .filter(r => r.is_pinned && ((e.series_id && r.series_id === e.series_id) || taskKey(r.title, r.project_id) === taskKey(e.title, e.project_id)))
    for (const r of same) run('UPDATE entry SET is_pinned=0 WHERE id=?', r.id)
    if (!same.length) run('UPDATE entry SET is_pinned=1 WHERE id=?', id)
    return !same.length
  })
}

/** Change how overlapping tasks share their time, e.g. 70 / 30. Shares are relative; the total time stays the same. */
export function setShares(shares: { id: number; share: number }[]) {
  if (!Array.isArray(shares) || shares.length < 2) throw new Error('Shared time needs at least two tasks')
  if (shares.some(s => !Number.isFinite(s.share) || s.share < 0)) throw new Error('A share must be 0 or more')
  const sum = shares.reduce((t, s) => t + s.share, 0); if (sum <= 0) throw new Error('At least one share must be more than 0')
  return tx(() => {
    for (const s of shares) run('UPDATE entry SET share_weight=? WHERE id=?', (s.share / sum) * 50 * shares.length, s.id)      // average stays 50, the default for new tasks
    for (const d of new Set(shares.map(s => dateOf(s.id)))) recomputeDay(getDb(), d)
    return true
  })
}

// ---------- away / idle ----------
export interface AwayItem { id: string; start: string; end: string; seconds: number; timer: { entry_id: number; title: string } | null }
const readPending = (): AwayItem[] => { try { const v = JSON.parse(get("SELECT value FROM setting WHERE key='idle_pending'")?.value ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const writePending = (x: AwayItem[]) => { run("INSERT INTO setting(key,value) VALUES ('idle_pending',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(x.slice(-5))) }
/** Away periods waiting for the user's answer (survives restarts). */
export function getIdlePending(): AwayItem[] { return readPending() }

/** Take [from,to) off the running timer: the session ends at `from` and carries on at `to` on the same task. */
function trimRunning(from: string, to: string): boolean {
  const r = get('SELECT s.*, e.local_date FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.end_at IS NULL AND s.is_background=0 AND e.deleted_at IS NULL')
  if (!r || r.start_at >= to) return false                              // no timer, or it started after the away period
  if (r.start_at >= from) {                                             // timer was started while away: it really begins when the user is back
    run('UPDATE entry_span SET start_at=? WHERE id=?', to, r.id); recompute(r.entry_id); return true
  }
  closeSpan(r, from)
  if (localDate(new Date(to)) === r.local_date) {                       // carry on today; if the away period crossed midnight the timer simply ends
    run('INSERT INTO entry_span(entry_id,start_at,end_at,seconds) VALUES (?,?,NULL,0)', r.entry_id, to); recompute(r.entry_id)
  }
  return true
}

export function recordAway(startMs: number, endMs: number): AwayItem[] {
  return tx(() => {
    const running = get('SELECT e.id entry_id, e.title FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.end_at IS NULL AND s.is_background=0 AND e.deleted_at IS NULL')
    const item: AwayItem = { id: String(startMs), start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(), seconds: Math.round((endMs - startMs) / 1000),
      timer: running ? { entry_id: running.entry_id, title: running.title } : null }
    // The same absence must never be asked about twice: an event that overlaps one still waiting is merged into it (widest span wins).
    let list = readPending().filter(x => x.id !== item.id)
    const hit = list.filter(x => Date.parse(x.start) <= endMs && startMs <= Date.parse(x.end))
    if (hit.length) {
      const s0 = Math.min(startMs, ...hit.map(x => Date.parse(x.start))), e0 = Math.max(endMs, ...hit.map(x => Date.parse(x.end)))
      list = list.filter(x => !hit.includes(x)); item.id = String(s0); item.start = new Date(s0).toISOString(); item.end = new Date(e0).toISOString(); item.seconds = Math.round((e0 - s0) / 1000)
    }
    list.push(item); writePending(list); return list
  })
}

/**
 * Answer an away question. keep = leave everything; discard = take the time off the running timer;
 * break = discard + record it as a break ("Away"). Time is only ever removed when the user chose to.
 */
export function resolveIdle(id: string, action: 'keep' | 'discard' | 'break') {
  if (!['keep', 'discard', 'break'].includes(action)) throw new Error('Bad action')
  return tx(() => {
    const list = readPending(); const it = list.find(x => x.id === id)
    if (it && action !== 'keep') {
      trimRunning(it.start, it.end)
      if (action === 'break') {
        const day = localDate(new Date(it.start))
        // a break lives inside one day: if the away time crossed midnight, keep the part up to the end of that day
        const eod = new Date(`${day}T23:59:59`).toISOString(); const end = it.end > eod ? eod : it.end
        if (end > it.start && get('SELECT 1 x FROM work_day WHERE local_date=? AND checkin_at IS NOT NULL', day)) saveBreak({ date: day, start_at: it.start, end_at: end, label: 'Away' })
      }
    }
    writePending(list.filter(x => x.id !== id)); return readPending()
  })
}

/** One key for the whole flow: stop the running timer, or start a new session on the most recent task. */
export function toggleTimer(): { action: 'started' | 'stopped' | 'none'; title?: string } {
  const run = get('SELECT e.title FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.end_at IS NULL AND s.is_background=0 AND e.deleted_at IS NULL')
  if (run) { stopTimer(); return { action: 'stopped', title: run.title } }
  const last = get('SELECT id, title FROM entry WHERE deleted_at IS NULL AND is_background=0 ORDER BY updated_at DESC, id DESC LIMIT 1')
  if (!last) return { action: 'none' }
  continueEntry(last.id); return { action: 'started', title: last.title }
}

// ---------- reminder snooze ----------
const readSnooze = (): Record<string, string> => { try { return JSON.parse(get("SELECT value FROM setting WHERE key='reminder_snooze'")?.value ?? '{}') } catch { return {} } }
/** reminder id -> time until which it stays quiet (expired entries are dropped). */
export function getSnoozes(): Record<number, string> {
  const now = nowIso(), out: Record<number, string> = {}
  for (const [k, v] of Object.entries(readSnooze())) if (v > now) out[+k] = v
  return out
}
export function snoozeReminders(ids: number[], minutes: number) {
  const m = Math.max(1, Math.min(240, Math.round(+minutes || 10))); const cur = getSnoozes() as Record<string, string>
  const until = new Date(Date.now() + m * 60000).toISOString()
  for (const id of ids) if (id < 0) run('UPDATE task SET remind_at=? WHERE id=?', until, -id); else cur[String(id)] = until      // negative = a task that is due (due.ts)
  run("INSERT INTO setting(key,value) VALUES ('reminder_snooze',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(cur)); return true
}

// ---------- the day, hour by hour ----------
export interface DayItem {
  kind: 'checkin' | 'checkout' | 'work' | 'background' | 'break' | 'gap'
  start: string; end: string | null; seconds: number; running?: boolean
  entry_id?: number; span_id?: number; break_id?: number; title?: string; project?: string | null; color?: string | null; label?: string | null; starred?: boolean
  series_days?: number
  /** overlaps another task or a break; clash = it overlaps a break */
  overlap?: boolean; clash?: boolean
  /** seconds that count as work when the time is shared with other tasks (seconds = time on the clock) */
  counted?: number
}
/** Everything that happened on one date, in time order, to the second: work sessions, breaks (lunch...), unlogged gaps, check-in/out. */
export function dayLog(date: string) {
  const d = get('SELECT * FROM work_day WHERE local_date=?', date)
  const now = new Date(); const nowI = now.toISOString(); const isToday = date === localDate(now)
  const spans = all(`SELECT s.id span_id, s.entry_id, s.start_at, s.end_at, s.seconds, s.is_background, e.title, e.is_achievement, e.series_id, p.name project, p.color color
      FROM entry_span s JOIN entry e ON e.id=s.entry_id LEFT JOIN project p ON p.id=e.project_id
      WHERE e.local_date=? AND e.deleted_at IS NULL ORDER BY s.start_at`, date)
  const sdays = new Map(all(`SELECT series_id, COUNT(*) n FROM entry WHERE deleted_at IS NULL AND series_id IS NOT NULL GROUP BY series_id`).map(r => [r.series_id, r.n]))
  const manual = all(`SELECT e.id entry_id, e.title, e.seconds, e.is_achievement, p.name project, p.color color FROM entry e LEFT JOIN project p ON p.id=e.project_id
      WHERE e.local_date=? AND e.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM entry_span s WHERE s.entry_id=e.id) ORDER BY e.created_at`, date)
  const breaks = d ? all('SELECT * FROM day_break WHERE work_day_id=? ORDER BY start_at', d.id) : []
  const items: DayItem[] = []
  for (const s of spans) items.push({ kind: s.is_background ? 'background' : 'work', start: s.start_at, end: s.end_at, running: !s.end_at, seconds: s.end_at ? s.seconds : secondsBetween(s.start_at, nowI),
    entry_id: s.entry_id, span_id: s.span_id, title: s.title, project: s.project, color: s.color, starred: !!s.is_achievement, series_days: sdays.get(s.series_id) ?? 1 })
  for (const b of breaks) items.push({ kind: 'break', start: b.start_at, end: b.end_at, running: !b.end_at, seconds: secondsBetween(b.start_at, b.end_at ?? nowI), break_id: b.id, label: b.label })

  // unlogged gaps between check-in and check-out (or now / the last thing that happened)
  if (d?.checkin_at) {
    const busy = items.filter(x => x.kind !== 'background').map(x => ({ s: Date.parse(x.start), e: Date.parse(x.end ?? nowI) })).sort((a, b) => a.s - b.s)
    const lastEnd = busy.reduce((m, x) => Math.max(m, x.e), Date.parse(d.checkin_at))
    const winEnd = d.checkout_at ? Date.parse(d.checkout_at) : isToday ? now.getTime() : lastEnd
    let cur = Date.parse(d.checkin_at)
    const addGap = (a: number, b: number) => { if (b - a >= 5_000) items.push({ kind: 'gap', start: new Date(a).toISOString(), end: new Date(b).toISOString(), seconds: Math.round((b - a) / 1000) }) }
    for (const b of busy) { if (b.s > cur) addGap(cur, Math.min(b.s, winEnd)); cur = Math.max(cur, b.e); if (cur >= winEnd) break }
    if (cur < winEnd) addGap(cur, winEnd)
    items.push({ kind: 'checkin', start: d.checkin_at, end: null, seconds: 0 })
    if (d.checkout_at) items.push({ kind: 'checkout', start: d.checkout_at, end: null, seconds: 0 })
  }
  // flag anything that overlaps another work session or break (double-counted time)
  const timed = items.filter(x => x.kind === 'work' || x.kind === 'break')
  for (let a = 0; a < timed.length; a++) for (let b = a + 1; b < timed.length; b++) {
    const A = timed[a], B = timed[b]
    if (Date.parse(A.start) < Date.parse(B.end ?? nowI) && Date.parse(B.start) < Date.parse(A.end ?? nowI)) { A.overlap = B.overlap = true; if (A.kind !== B.kind) A.clash = B.clash = true }
  }
  const sh = dayShares(getDb(), date, now.getTime())
  for (const x of items) if (x.kind === 'work') x.counted = Math.round(sh.span.get(x.span_id!) ?? x.seconds)
  const meta = new Map(all('SELECT e.id, e.title, e.share_weight w, p.name project, p.color color FROM entry e LEFT JOIN project p ON p.id=e.project_id WHERE e.local_date=?', date).map(r => [r.id, r]))
  const shared = sh.groups.map(g => { const total = g.entries.reduce((t, id) => t + meta.get(id)!.w, 0)
    return { seconds: g.seconds, tasks: g.entries.map(id => { const m = meta.get(id)!; return { id, title: m.title as string, project: m.project as string | null, color: m.color as string | null, share: total > 0 ? Math.round((m.w / total) * 100) : Math.round(100 / g.entries.length), counted: sh.entry.get(id)! } }) } })
  const order = { checkin: 0, work: 1, background: 1, break: 1, gap: 1, checkout: 2 } as const
  items.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : order[a.kind] - order[b.kind]))
  const sum = (k: DayItem['kind']) => items.filter(x => x.kind === k).reduce((t, x) => t + x.seconds, 0)
  const manualSec = manual.reduce((t, m) => t + m.seconds, 0)
  const present = d?.checkin_at ? Math.max(0, secondsBetween(d.checkin_at, d.checkout_at ?? (isToday ? nowI : new Date(Math.max(...items.filter(x => x.kind !== 'background').map(x => Date.parse(x.end ?? x.start)))).toISOString())) - sum('break')) : 0
  return { date, day: d ?? null, items, manual, isToday, overlaps: items.filter(x => x.overlap).length, clashes: items.filter(x => x.clash).length, shared,
    totals: { workedSec: [...sh.entry.values()].reduce((a, b) => a + b, 0), manualSec, breakSec: sum('break'), gapSec: sum('gap'), presentSec: present } }
}

export interface BreakInput { id?: number; date: string; start_at: string; end_at?: string | null; label?: string | null }
export function saveBreak(b: BreakInput) {
  const st = Date.parse(b.start_at); if (Number.isNaN(st)) throw new Error('Break needs a start time')
  if (b.end_at && Date.parse(b.end_at) <= st) throw new Error('A break must end after it starts')
  const d = ensureDay(b.date); const label = b.label?.trim() ? b.label.trim().slice(0, 60) : null
  const end = b.end_at ? new Date(b.end_at).toISOString() : null
  if (b.id) run('UPDATE day_break SET start_at=?, end_at=?, label=? WHERE id=?', new Date(st).toISOString(), end, label, b.id)
  else run('INSERT INTO day_break(work_day_id,start_at,end_at,label) VALUES (?,?,?,?)', d.id, new Date(st).toISOString(), end, label)
  return dayLog(b.date)
}
export function deleteBreak(id: number) {
  const r = get('SELECT d.local_date FROM day_break b JOIN work_day d ON d.id=b.work_day_id WHERE b.id=?', id)
  run('DELETE FROM day_break WHERE id=?', id); return r ? dayLog(r.local_date) : null
}
/** Correct a day's check-in / check-out ('HH:MM[:SS]' local; null leaves it as is, '' clears check-out). */
export function setDayTimes(date: string, checkin: string | null, checkout: string | null) {
  const d = ensureDay(date); const re = /^\d{2}:\d{2}(:\d{2})?$/
  const at = (t: string) => { if (!re.test(t)) throw new Error('Time must be HH:MM or HH:MM:SS'); const x = new Date(`${date}T${t.length === 5 ? t + ':00' : t}`); if (Number.isNaN(+x)) throw new Error('Bad time'); return x.toISOString() }
  const ci = checkin ? at(checkin) : d.checkin_at; const co = checkout === '' ? null : checkout ? at(checkout) : d.checkout_at
  if (ci && co && co <= ci) throw new Error('Check-out must be after check-in')
  run('UPDATE work_day SET checkin_at=?, checkout_at=?, checkin_edited=?, checkout_edited=? WHERE id=?', ci, co, checkin ? 1 : d.checkin_edited, checkout !== null ? 1 : d.checkout_edited, d.id)
  return dayLog(date)
}

// ---------- browse ----------
export interface Filter { from?: string; to?: string; project?: string; category?: string; source?: string; tag?: string; starred?: boolean; q?: string; trash?: boolean; limit?: number }
export function listEntries(f: Filter = {}) {
  const w: string[] = [f.trash ? 'e.deleted_at IS NOT NULL' : 'e.deleted_at IS NULL']; const p: any[] = []
  if (f.from) { w.push('e.local_date >= ?'); p.push(f.from) }
  if (f.to) { w.push('e.local_date <= ?'); p.push(f.to) }
  if (f.project) { w.push('p.name = ?'); p.push(f.project) }
  if (f.category) { w.push('c.name = ?'); p.push(f.category) }
  if (f.source) { w.push('s.name = ?'); p.push(f.source) }
  if (f.tag) { w.push('e.id IN (SELECT x.entry_id FROM entry_tag x JOIN tag g ON g.id=x.tag_id WHERE g.name=?)'); p.push(f.tag) }
  if (f.starred) w.push('e.is_achievement = 1')
  if (f.q?.trim()) {
    w.push('e.id IN (SELECT rowid FROM entry_fts WHERE entry_fts MATCH ?)')
    p.push(f.q.trim().split(/\s+/).map(t => `"${t.replace(/"/g, '')}"*`).join(' '))
  }
  return decorate(all(`SELECT e.*, p.name project, p.color project_color, c.name category, s.name source, s.url_pattern source_url,
      (SELECT group_concat(t.name, ',') FROM entry_tag et JOIN tag t ON t.id=et.tag_id WHERE et.entry_id=e.id) tags
    FROM entry e LEFT JOIN project p ON p.id=e.project_id LEFT JOIN category c ON c.id=e.category_id LEFT JOIN source s ON s.id=e.source_id
    WHERE ${w.join(' AND ')} ORDER BY e.local_date DESC, COALESCE(e.start_at,e.created_at) DESC LIMIT ?`, ...p, f.limit ?? 500))
}

/** Minutes logged per day, for the dots in the date picker. */
export function listLoggedDays(from: string, to: string): Record<string, number> { return Object.fromEntries(all('SELECT local_date d, SUM(minutes) m FROM entry WHERE deleted_at IS NULL AND is_background=0 AND local_date BETWEEN ? AND ? GROUP BY local_date HAVING SUM(minutes)>0', from, to).map(r => [r.d, r.m])) }
/** Several days side by side for the calendar: what happened, what is planned, and how full each day is. */
export function listCalendar(from: string, days: number) {
  if (!isRealDate(from)) throw new Error('Not a valid date')
  const s = getSettings(), hour = (k: string, d: number) => { const m = /^(\d\d):(\d\d)$/.exec(s[k] ?? ''); return m ? +m[1] * 60 + +m[2] : d }, start = hour('day_start', 540), end = hour('day_end', 1080)
  return { start, end: end > start ? end : 1080, days: Array.from({ length: Math.max(1, Math.min(7, days)) }, (_, i) => { const date = addDays(from, i), { items, isToday, totals, manual } = dayLog(date), { items: _x, ...load } = dayLoad(date); return { date, isToday, items, workedMin: (totals.workedSec + totals.manualSec) / 60, manual: manual.length, plan: listPlan(date, date), load } }) }
}

// ---------- insights ----------
export function insights(from: string, to: string) {
  const todayStr = localDate()
  const days = all(`SELECT d.*, (SELECT SUM(minutes) FROM entry e WHERE e.work_day_id=d.id AND e.deleted_at IS NULL) logged
                    FROM work_day d WHERE local_date BETWEEN ? AND ? AND day_type IN ('work','wfh','travel') ORDER BY local_date`, from, to)
  // Exact days: checked in AND out. Estimated days: past days with logged time but no check-out (presence := logged time).
  const counted: Row[] = []
  const brByDay = new Map<number, Row[]>()            // one query for every break in range, not one per day
  for (const b of all(`SELECT b.* FROM day_break b JOIN work_day d ON d.id=b.work_day_id WHERE d.local_date BETWEEN ? AND ?`, from, to)) (brByDay.get(b.work_day_id) ?? brByDay.set(b.work_day_id, []).get(b.work_day_id)!).push(b)
  for (const d of days) {
    const logged = d.logged ?? 0
    if (d.checkin_at && d.checkout_at) {
      const br = brByDay.get(d.id) ?? []
      counted.push({ ...d, present: presentMinutes(d.checkin_at, d.checkout_at, br as any), logged, estimated: false })
    } else if (d.local_date < todayStr && logged > 0) counted.push({ ...d, present: logged, logged, estimated: true })
  }
  const exact = counted.filter(d => !d.estimated)
  const sum = (xs: Row[], k: string) => xs.reduce((s, d) => s + d[k], 0)
  const totalPresent = sum(counted, 'present'), totalLogged = Number(get('SELECT SUM(minutes) m FROM entry WHERE deleted_at IS NULL AND local_date BETWEEN ? AND ?', from, to)?.m ?? 0)   // every entry, so it matches the project/category tables
  const by = (join: string, color: string) => all(`SELECT COALESCE(x.name,'(none)') name, ${color} color, SUM(e.minutes) minutes, COUNT(*) n
      FROM entry e ${join} WHERE e.deleted_at IS NULL AND e.is_background=0 AND e.local_date BETWEEN ? AND ? GROUP BY x.id ORDER BY minutes DESC`, from, to)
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

/** The extra views of Insights: tags, projects per day, and when in the week the work happens. */
export function insightsMore(from: string, to: string) {
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0) as number[])
  for (const s of all('SELECT s.start_at, s.end_at FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE e.deleted_at IS NULL AND s.is_background=0 AND s.end_at IS NOT NULL AND e.local_date BETWEEN ? AND ?', from, to)) {
    let a = Date.parse(s.start_at); const z = Date.parse(s.end_at)
    while (a < z) { const d = new Date(a), next = Math.min(z, +new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1)); heat[(d.getDay() + 6) % 7][d.getHours()] += (next - a) / 60000; a = next > a ? next : z }
  }
  const t = localDate(), w0 = weekStart(t), sum = (a: string, b: string) => Number(get('SELECT COALESCE(SUM(minutes),0) m FROM entry WHERE deleted_at IS NULL AND is_background=0 AND local_date BETWEEN ? AND ?', a, b)!.m)
  const run = get('SELECT s.start_at a FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.end_at IS NULL AND s.is_background=0 AND e.deleted_at IS NULL AND e.local_date=?', t)
  return { heat, week: { now: sum(w0, t) + (run ? secondsBetween(run.a, nowIso()) / 60 : 0), last: sum(addDays(w0, -7), addDays(w0, -1)), target: targetMinutes() * String(get("SELECT value FROM setting WHERE key='workdays'")?.value ?? '1,2,3,4,5').split(',').filter(Boolean).length },
    tasksDone: Number(get('SELECT COUNT(*) n FROM task WHERE deleted_at IS NULL AND is_personal=0 AND completed_at IS NOT NULL AND completed_at BETWEEN ? AND ?', dayStartIso(from), dayStartIso(addDays(to, 1)))!.n),
    byTag: all(`SELECT g.name name, SUM(e.minutes) minutes, COUNT(*) n FROM entry e JOIN entry_tag x ON x.entry_id=e.id JOIN tag g ON g.id=x.tag_id WHERE e.deleted_at IS NULL AND e.is_background=0 AND e.local_date BETWEEN ? AND ? GROUP BY g.id ORDER BY minutes DESC`, from, to),
    daily: all(`SELECT e.local_date date, COALESCE(p.name,'No project') project, p.color color, SUM(e.minutes) minutes FROM entry e LEFT JOIN project p ON p.id=e.project_id WHERE e.deleted_at IS NULL AND e.is_background=0 AND e.local_date BETWEEN ? AND ? GROUP BY e.local_date, p.id HAVING SUM(e.minutes)>0 ORDER BY e.local_date`, from, to) }
}
const dayStartIso = (d: string) => new Date(d + 'T00:00').toISOString()

interface WeekRow { project: string; color: string | null; cells: number[]; total: number; work: { title: string; cells: number[]; total: number }[] }
/** Week grid: rows = projects, columns = 7 days starting at `start` (a Monday). */
export function weekGrid(start: string) {
  const dates: string[] = []
  for (let i = 0; i < 7; i++) { const d = new Date(start + 'T00:00'); d.setDate(d.getDate() + i); dates.push(localDate(d)) }
  const raw = all(`SELECT p.id pid, COALESCE(p.name,'(none)') project, p.color color, e.title title, e.local_date d, SUM(e.minutes) m
      FROM entry e LEFT JOIN project p ON p.id=e.project_id
      WHERE e.deleted_at IS NULL AND e.is_background=0 AND e.local_date BETWEEN ? AND ? GROUP BY p.id, e.local_date, e.title`, dates[0], dates[6])
  const rows = new Map<string, WeekRow>()
  for (const r of raw) {
    const row: WeekRow = rows.get(r.project) ?? { project: r.project, color: r.color, cells: Array(7).fill(0), total: 0, work: [] }
    const i = dates.indexOf(r.d); row.cells[i] += r.m; row.total += r.m; rows.set(r.project, row)
    const w = row.work.find(x => x.title.toLowerCase() === r.title.trim().toLowerCase()) ?? row.work[row.work.push({ title: r.title.trim(), cells: Array(7).fill(0), total: 0 }) - 1]; w.cells[i] += r.m; w.total += r.m
  }
  for (const r of rows.values()) r.work.sort((a, b) => b.total - a.total)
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
      AND (checkin_at IS NOT NULL OR day_type!='work' OR EXISTS(SELECT 1 FROM entry e WHERE e.work_day_id=w.id AND e.deleted_at IS NULL AND e.is_background=0))`, from, to).map(r => r.d))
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
/** Anything logged or planned yet? */
export function hasWork(): boolean { return !!get('SELECT 1 x FROM entry UNION ALL SELECT 1 FROM task LIMIT 1') }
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
export interface ReportOptions { project?: string | null; entries?: boolean }
/** Everything a report or a weekly review shows about a period. */
export function reportData(from: string, to: string, o: ReportOptions = {}) {
  const pr = o.project || null, W = "e.deleted_at IS NULL AND e.is_background=0 AND e.local_date BETWEEN ? AND ? AND (? IS NULL OR p.name=?)", A = [from, to, pr, pr], J = 'FROM entry e LEFT JOIN project p ON p.id=e.project_id'
  const days = all(`SELECT e.local_date date, SUM(e.minutes) minutes ${J} WHERE ${W} GROUP BY e.local_date HAVING SUM(e.minutes)>0 ORDER BY e.local_date`, ...A), total = days.reduce((s, d) => s + d.minutes, 0)
  const weeks = new Map<string, number>(); for (let w = weekStart(from); w <= to; w = addDays(w, 7)) weeks.set(w, 0); for (const d of days) weeks.set(weekStart(d.date), (weeks.get(weekStart(d.date)) ?? 0) + d.minutes)
  const projects = all(`SELECT p.id id, COALESCE(p.name,'No project') name, p.color color, p.client client, SUM(e.minutes) minutes, COUNT(*) n ${J} WHERE ${W} GROUP BY p.id ORDER BY minutes DESC`, ...A).map((p): Row => ({ ...p,
    work: all(`SELECT e.title title, SUM(e.minutes) minutes ${J} WHERE ${W} AND e.project_id IS ? GROUP BY lower(trim(e.title)) ORDER BY minutes DESC LIMIT 5`, ...A, p.id) }))
  const full = listEntries({ from, to, project: pr ?? undefined, limit: 100000 }).reverse(), line = (e: Row) => ({ id: e.id, date: e.local_date, title: e.title, impact: e.impact, details: e.details, project: e.project, color: e.project_color })
  const once = (xs: Row[]) => { const seen = new Set(); return xs.filter(e => { const k = e.series_id ?? e.id; return seen.has(k) ? false : !!seen.add(k) }) }      // work spread over days is one result
  return { from, to, project: pr, totalMin: total, days, targetMin: targetMinutes(), weeks: [...weeks].map(([start, minutes]) => ({ start, minutes })), projects,
    categories: all(`SELECT COALESCE(c.name,'No category') name, SUM(e.minutes) minutes, COUNT(*) n ${J} LEFT JOIN category c ON c.id=e.category_id WHERE ${W} GROUP BY c.id ORDER BY minutes DESC`, ...A),
    achievements: once(full.filter(e => e.is_achievement)).map(line), outcomes: once(full.filter(e => e.impact && !e.is_achievement)).map(line),
    tasks: all(`SELECT t.id, t.title, t.completed_at, p.name project, p.color color FROM task t LEFT JOIN project p ON p.id=t.project_id WHERE t.deleted_at IS NULL AND t.is_personal=0 AND t.assignee IS NULL AND t.completed_at>=? AND t.completed_at<? AND (? IS NULL OR p.name=?) ORDER BY t.completed_at`, dayStartIso(from), dayStartIso(addDays(to, 1)), pr, pr).map((t): Row => ({ ...t, date: localDate(new Date(t.completed_at)) })),
    goals: listGoals(+to.slice(0, 4)), entries: o.entries ? full.filter(e => !e.is_background).map(e => ({ ...line(e), minutes: e.minutes, category: e.category, ref: e.external_ref, start: e.start_at, end: e.end_at })) : [] }
}
export function reportMarkdown(from: string, to: string, project?: string): string {
  if (project) return projectMarkdown(from, to, project)
  const ins = insights(from, to); const h = (m: number | null) => m == null ? '-' : (m / 60).toFixed(1) + ' h'
  const L: string[] = [`# Work summary ${from} to ${to}`, '',
    `- Days counted: **${ins.daysCounted}**${ins.estimatedDays ? ` (${ins.estimatedDays} estimated from logged time, no check-out)` : ''}`, `- Average present: **${h(ins.avgPresentPerDayMin)}/day**, **${h(ins.avgPresentPerWeekMin)}/week**`,
    `- Total logged: **${h(ins.totalLoggedMin)}**`, `- Total present: ${h(ins.totalPresentMin)} (${ins.coverage == null ? '-' : Math.round(ins.coverage * 100) + '%'} of checked-out days logged)`, '']
  for (const [t, rows] of [['By project', ins.byProject], ['By category', ins.byCategory], ['By source', ins.bySource]] as const) {
    L.push(`## ${t}`, '', '| Name | Hours | Entries |', '|---|---|---|', ...rows.map(r => `| ${r.name} | ${(r.minutes / 60).toFixed(1)} | ${r.n} |`), '')
  }
  const ach = listEntries({ from, to, starred: true, limit: 2000 }).reverse()
  L.push('## Achievements', '', ...(ach.length ? ach.map(e => `- **${e.local_date}** [${e.project ?? '-'}] ${e.title}${e.impact ? ` — _${e.impact}_` : ''}`) : ['_None starred._']), '')
  const imp = listEntries({ from, to, limit: 5000 }).filter(e => e.impact && !e.is_achievement).reverse()
  if (imp.length) L.push('## Other outcomes', '', ...imp.map(e => `- ${e.local_date} ${e.title} — ${e.impact}`), '')
  const tasks = reportData(from, to).tasks; if (tasks.length) L.push('## Finished tasks', '', ...tasks.map(t => `- ${t.date} ${t.title}${t.project ? ` [${t.project}]` : ''}`), '')
  const goals = listGoals(+to.slice(0, 4)); if (goals.length) L.push(`## Goals ${to.slice(0, 4)}`, '', ...goals.map(g => `- ${g.title}: ${Math.round(g.part * 100)}%`), '')
  return L.join('\n')
}
function projectMarkdown(from: string, to: string, project: string) {
  const r = reportData(from, to, { project }), h = (m: number) => (m / 60).toFixed(1) + ' h'
  return [`# ${project}, ${from} to ${to}`, '', `- Total logged: **${h(r.totalMin)}** on ${r.days.length} days`, '', '## Work', '', ...(r.projects[0]?.work ?? []).map((w: Row) => `- ${w.title}: ${h(w.minutes)}`), '',
    ...([['Achievements', r.achievements], ['Other outcomes', r.outcomes], ['Finished tasks', r.tasks]] as [string, Row[]][]).flatMap(([t, xs]) => (xs.length ? [`## ${t}`, '', ...xs.map(x => `- ${x.date} ${x.title}${x.impact ? ` — ${x.impact}` : ''}`), ''] : []))].join('\n')
}

export function entriesCsv(from: string, to: string, project?: string): string {
  // text that starts with = + - @ (or tab / CR) would run as a formula when the CSV is opened in Excel: prefix an apostrophe
  const q = (v: any) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"` }
  const rows = listEntries({ from, to, project, limit: 100000 }).reverse()
  return ['date,hours,source,project,category,title,details,impact,starred,ref,background',
    ...rows.map(e => [e.local_date, (e.minutes / 60).toFixed(2), e.source, e.project, e.category, e.title, e.details, e.impact, e.is_achievement, e.external_ref, e.is_background].map(q).join(','))].join('\n')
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
    if (!isRealDate(date) || !description || !Number.isFinite(Number(hours)) || Number(hours) < 0 || Number(hours) > 24) continue
    saveEntry({ local_date: date, minutes: Math.round(Number(hours) * 60), source, project, category, title: description, impact: impact || null }); n++
  } })
  return n
}
