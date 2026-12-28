import { getDb, tx } from './db'
import { dayShares } from './credit'
import { all, get, lookupId, nowIso, Row, run } from './rows'
import { isRealDate, saveEntry, startTimer, targetMinutes } from './api'
import { saveTask, startTask } from './tasks'
import { atLocal, localDate, median, minutesOfDay, pad } from '../core/time'
import { addDays } from '../core/tasks'

/** Planning: time set aside on the calendar, how full a day is, copying a week, and goals. Nothing here counts as worked time. */

const minOf = (iso: string) => minutesOfDay(new Date(iso))
const dayOk = (d: string) => { if (!isRealDate(d)) throw new Error('Not a valid date'); return d }

// ---------- plan blocks ----------
export interface PlanInput { id?: number; local_date?: string; start_min?: number; end_min?: number; title?: string; task_id?: number | null; project?: string | null; category?: string | null }
export function listPlan(from: string, to: string) {
  return all(`SELECT b.id, b.local_date, b.start_min, b.end_min, b.task_id, COALESCE(t.title,b.title) title, t.completed_at, p.name project, p.color color, c.name category
    FROM plan_block b LEFT JOIN task t ON t.id=b.task_id LEFT JOIN project p ON p.id=COALESCE(t.project_id,b.project_id) LEFT JOIN category c ON c.id=COALESCE(t.category_id,b.category_id)
    WHERE b.local_date BETWEEN ? AND ? AND t.deleted_at IS NULL ORDER BY b.local_date, b.start_min, b.id`, from, to)
}
/** Create a block, or change only the given fields of one. */
export function savePlan(i: PlanInput) {
  return tx(() => {
    const old = i.id ? get('SELECT * FROM plan_block WHERE id=?', i.id) : undefined; if (i.id && !old) throw new Error('This plan no longer exists')
    const task = i.task_id !== undefined ? i.task_id : old?.task_id ?? null, t = task ? get('SELECT * FROM task WHERE id=? AND deleted_at IS NULL', task) : undefined
    if (task && !t) throw new Error('Task not found'); if (t?.is_personal) throw new Error('Personal tasks stay out of your work plan')
    const title = String(t?.title ?? i.title ?? old?.title ?? '').trim().slice(0, 500); if (!title) throw new Error('What do you plan to do? Add a short title.')
    const date = dayOk(i.local_date ?? old?.local_date ?? localDate()), a = Math.round(i.start_min ?? old?.start_min ?? NaN), b = Math.round(i.end_min ?? old?.end_min ?? NaN)
    if (!(a >= 0 && b <= 1440 && b > a)) throw new Error('A plan must end after it starts, on the same day')
    const project = i.project !== undefined ? lookupId('project', i.project) : old?.project_id ?? t?.project_id ?? null, category = i.category !== undefined ? lookupId('category', i.category) : old?.category_id ?? t?.category_id ?? null
    if (old) { run('UPDATE plan_block SET local_date=?,start_min=?,end_min=?,title=?,task_id=?,project_id=?,category_id=? WHERE id=?', date, a, b, title, task, project, category, old.id); return old.id as number }
    return Number(run('INSERT INTO plan_block(local_date,start_min,end_min,title,task_id,project_id,category_id,created_at) VALUES (?,?,?,?,?,?,?,?)', date, a, b, title, task, project, category, nowIso()).lastInsertRowid)
  })
}
export function deletePlan(id: number) { run('DELETE FROM plan_block WHERE id=?', id); return true }
const planned = (id: number): Row => { const b = get('SELECT * FROM plan_block WHERE id=?', id); if (!b) throw new Error('This plan no longer exists'); const [r] = listPlan(b.local_date, b.local_date).filter(x => x.id === id); return r ?? b }
/** Put a task on a day's calendar in the first free time long enough (today: from now on), as long as what is left of its estimate, or an hour. */
export function planTask(taskId: number, date: string) {
  const t = get('SELECT t.*, COALESCE((SELECT SUM(seconds) FROM entry e WHERE e.task_id=t.id AND e.deleted_at IS NULL),0) spent FROM task t WHERE id=?', taskId); if (!t) throw new Error('Task not found')
  const len = t.estimate_min ? Math.max(15, Math.min(240, Math.ceil((t.estimate_min - t.spent / 60) / 15) * 15)) : 60; let a = startOfDay(); if (dayOk(date) === localDate()) a = Math.max(a, Math.ceil(minutesOfDay(new Date()) / 15) * 15)
  const busy = listPlan(date, date).filter(b => b.end_min > a); for (const b of busy) { if (b.start_min - a >= len) break; a = Math.max(a, b.end_min) }
  a = Math.ceil(a / 5) * 5; if (a + 15 > 1440) throw new Error('No free time is left on this day'); const end = Math.min(1440, a + len)
  return { id: savePlan({ task_id: taskId, local_date: date, start_min: a, end_min: end }), start_min: a, end_min: end }
}
/** Not on this day after all: the task and the time planned for it go to the next day. */
export function postponeTask(taskId: number, date: string) {
  const to = addDays(dayOk(date), 1); return tx(() => { const t = get('SELECT due_date FROM task WHERE id=?', taskId); if (!t) throw new Error('Task not found')
    saveTask({ id: taskId, my_day: false, ...(!t.due_date || t.due_date < to ? { due_date: to } : {}) }); run('UPDATE plan_block SET local_date=? WHERE task_id=? AND local_date=?', to, taskId, date); return true })
}
/** Begin what was planned: the timer runs from now. */
export function startPlan(id: number) { const b = planned(id); return b.task_id ? startTask(b.task_id) : startTimer({ title: b.title, project: b.project, category: b.category }) }
/** It went as planned: log exactly the planned time. The plan stays, so plan and result can be compared. */
export function logPlan(id: number) {
  const b = planned(id), start = atLocal(b.local_date, b.start_min * 60), end = atLocal(b.local_date, b.end_min * 60)
  if (+end > Date.now()) throw new Error('This plan is not over yet. Start the timer instead.')
  return saveEntry({ title: b.title, project: b.project, category: b.category, task_id: b.task_id, sessions: [{ start_at: start.toISOString(), end_at: end.toISOString() }] }).id as number
}

// ---------- is the day too full? ----------
/**
 * Work still waiting on a date against the hours left up to the daily target. A task counts with the time planned for it that day, or else with what is left of its estimate.
 * Tasks with neither cannot be counted; `unknown` says how many there are.
 */
export function dayLoad(date: string) {
  dayOk(date); const today = localDate(), isToday = date === today, now = new Date(), nowMin = minutesOfDay(now), target = targetMinutes()
  const logged = [...dayShares(getDb(), date, isToday ? +now : null).entry.values()].reduce((a, b) => a + b, 0) / 60 + Number(get(`SELECT COALESCE(SUM(seconds),0) s FROM entry e WHERE local_date=? AND deleted_at IS NULL AND is_background=0 AND NOT EXISTS (SELECT 1 FROM entry_span s WHERE s.entry_id=e.id)`, date)!.s) / 60
  const blocks = listPlan(date, date).filter(b => !b.completed_at), left = (b: Row) => Math.max(0, b.end_min - (isToday ? Math.max(b.start_min, nowMin) : b.start_min))
  const ids = [...new Set(blocks.map(b => b.task_id).filter(Boolean))] as number[]
  const tasks = all(`SELECT t.id, t.title, t.estimate_min, t.due_date, COALESCE((SELECT SUM(seconds) FROM entry e WHERE e.task_id=t.id AND e.deleted_at IS NULL),0) spent,
      (SELECT s.start_at FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE e.task_id=t.id AND s.end_at IS NULL AND s.is_background=0 AND e.deleted_at IS NULL) live
    FROM task t WHERE t.deleted_at IS NULL AND t.completed_at IS NULL AND t.is_personal=0 AND t.assignee IS NULL AND (${isToday ? 't.due_date<=? OR t.my_day IS NOT NULL' : 't.due_date=?'}${ids.length ? ` OR t.id IN (${ids.join(',')})` : ''})`, date)
  let unknown = 0; const items: { task_id: number | null; title: string; minutes: number }[] = []
  for (const t of tasks) {
    const own = blocks.filter(b => b.task_id === t.id), plan = own.reduce((s, b) => s + left(b), 0), rest = t.estimate_min ? Math.max(0, t.estimate_min - (t.spent + (t.live ? (+now - Date.parse(t.live)) / 1000 : 0)) / 60) : null
    if (own.length) items.push({ task_id: t.id, title: t.title, minutes: rest === null ? plan : Math.min(plan, rest) }); else if (rest === null) unknown++; else items.push({ task_id: t.id, title: t.title, minutes: rest })
  }
  for (const b of blocks) if (!b.task_id) items.push({ task_id: null, title: b.title, minutes: left(b) })
  const need = Math.round(items.reduce((s, x) => s + x.minutes, 0)), free = Math.max(0, Math.round(target - logged))
  return { date, needMin: need, freeMin: free, loggedMin: Math.round(logged), targetMin: target, overMin: Math.max(0, need - free), full: date >= today && need > free + 5, unknown, items: items.filter(x => x.minutes >= 1).sort((a, b) => b.minutes - a.minutes) }
}
/** The same for several days, without the details (the Week calendar). */
export function listLoad(from: string, days = 7) { return Array.from({ length: Math.min(31, days) }, (_, i) => { const { items, ...x } = dayLoad(addDays(from, i)); return x }) }

// ---------- copy a week ----------
/** What was logged in a week, one line per entry, for choosing what to repeat. */
export function listWeekWork(start: string) {
  dayOk(start)
  return all(`SELECT e.id, e.title, e.local_date, e.seconds, e.start_at, e.end_at, p.name project, p.color color FROM entry e LEFT JOIN project p ON p.id=e.project_id
    WHERE e.deleted_at IS NULL AND e.is_background=0 AND e.seconds>0 AND e.local_date BETWEEN ? AND ? ORDER BY e.local_date, COALESCE(e.start_at,e.created_at)`, start, addDays(start, 6))
}
/** Repeat entries on the same weekdays of another week: as a plan (any day), or as logged time (never in the future). Copying twice adds nothing. */
export function copyWeek(ids: number[], toStart: string, as: 'plan' | 'log') {
  dayOk(toStart); if (!Array.isArray(ids) || !ids.length || ids.length > 1000) throw new Error('Choose at least one line'); if (as !== 'plan' && as !== 'log') throw new Error('Bad choice')
  return tx(() => {
    let added = 0, skipped = 0
    for (const id of ids) {
      const e = get('SELECT e.*, p.name project, c.name category, s.name source FROM entry e LEFT JOIN project p ON p.id=e.project_id LEFT JOIN category c ON c.id=e.category_id LEFT JOIN source s ON s.id=e.source_id WHERE e.id=? AND e.deleted_at IS NULL', id); if (!e) { skipped++; continue }
      const wd = (atLocal(e.local_date, 43200).getDay() + 6) % 7, date = addDays(toStart, wd), spans = all('SELECT start_at,end_at FROM entry_span WHERE entry_id=? AND end_at IS NOT NULL ORDER BY start_at', id)
      const task = e.task_id && get('SELECT 1 x FROM task WHERE id=? AND deleted_at IS NULL AND completed_at IS NULL AND is_personal=0', e.task_id) ? e.task_id : null
      if (as === 'log') {
        const at = (iso: string) => { const d = new Date(iso); return atLocal(date, d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) }
        const sessions = spans.map(s => { const a = at(s.start_at), b = at(s.end_at); if (+b <= +a) b.setDate(b.getDate() + 1); return { start_at: a.toISOString(), end_at: b.toISOString() } })
        if (date > localDate() || sessions.some(s => Date.parse(s.end_at) > Date.now()) || get('SELECT 1 x FROM entry WHERE local_date=? AND title=? AND project_id IS ? AND deleted_at IS NULL', date, e.title, e.project_id)) { skipped++; continue }
        const tags = all('SELECT g.name n FROM entry_tag x JOIN tag g ON g.id=x.tag_id WHERE x.entry_id=?', id).map(r => r.n)
        saveEntry({ title: e.title, project: e.project, category: e.category, source: e.source, external_ref: e.external_ref, tags, task_id: task, local_date: date, ...(sessions.length ? { sessions } : { seconds: e.seconds }) }); added++
      } else {
        const five = (m: number) => Math.round(m / 5) * 5
        const blocks = spans.length ? spans.map(s => { const a = Math.min(1425, five(minOf(s.start_at))), z = five(minOf(s.end_at)); return [a, z > a ? Math.max(a + 15, z) : z === a ? a + 15 : 1440] })
          : (() => { const a = Math.max(startOfDay(), Number(get('SELECT MAX(end_min) m FROM plan_block WHERE local_date=?', date)?.m ?? 0)); return a < 1425 ? [[a, Math.min(1440, a + Math.max(15, five(e.seconds / 60)))]] : [] })()
        let n = 0; for (const [a, b] of blocks) if (!get('SELECT 1 x FROM plan_block WHERE local_date=? AND title=? AND ' + (spans.length ? 'start_min=?' : '?>=0'), date, e.title, a)) { savePlan({ local_date: date, start_min: a, end_min: b, title: e.title, project: e.project, category: e.category, task_id: task }); n++ }
        if (n) added++; else skipped++
      }
    }
    return { added, skipped }
  })
}
const startOfDay = () => { const m = /^(\d\d):(\d\d)$/.exec(String(get("SELECT value v FROM setting WHERE key='day_start'")?.v ?? '')); return m ? +m[1] * 60 + +m[2] : 540 }

// ---------- planned against actual ----------
export function insightsPlan(from: string, to: string) {
  const end = to < localDate() ? to : localDate(); const rows = new Map<string, { name: string; color: string | null; planned: number; logged: number }>()
  const row = (name: string | null, color: string | null) => { const k = name ?? 'No project'; if (!rows.has(k)) rows.set(k, { name: k, color, planned: 0, logged: 0 }); return rows.get(k)! }
  const blocks = listPlan(from, end); for (const b of blocks) row(b.project, b.color).planned += b.end_min - b.start_min
  // compare only days that had a plan; the others would always look like "too much work"
  if (blocks.length) for (const r of all(`SELECT p.name name, p.color color, SUM(e.minutes) m FROM entry e LEFT JOIN project p ON p.id=e.project_id WHERE e.deleted_at IS NULL AND e.is_background=0 AND e.local_date BETWEEN ? AND ? AND e.local_date IN (SELECT local_date FROM plan_block) GROUP BY p.id`, from, end)) row(r.name, r.color).logged += r.m
  const tasks = all(`SELECT t.id, t.title, t.estimate_min, t.completed_at, p.name project, p.color color, (SELECT SUM(minutes) FROM entry e WHERE e.task_id=t.id AND e.deleted_at IS NULL) spent
    FROM task t LEFT JOIN project p ON p.id=t.project_id WHERE t.deleted_at IS NULL AND t.is_personal=0 AND t.estimate_min>0 AND EXISTS (SELECT 1 FROM entry e WHERE e.task_id=t.id AND e.deleted_at IS NULL AND e.minutes>0 AND e.local_date BETWEEN ? AND ?)
    ORDER BY t.completed_at IS NULL, t.completed_at DESC, t.id DESC LIMIT 200`, from, to)
  const done = tasks.filter(t => t.completed_at)
  return { days: new Set(blocks.map(b => b.local_date)).size, projects: [...rows.values()].sort((a, b) => b.planned + b.logged - a.planned - a.logged), tasks: tasks.slice(0, 12), finished: done.length, factor: done.length >= 3 ? median(done.map(t => t.spent / t.estimate_min)) : null }
}

// ---------- goals ----------
export interface GoalInput { id?: number; year: number; title: string; kind: 'hours' | 'achievements' | 'percent'; target?: number; progress?: number; project?: string | null; category?: string | null }
export function listGoals(year: number) {
  const now = new Date(), y0 = +new Date(year, 0, 1), y1 = +new Date(year + 1, 0, 1), pace = Math.min(1, Math.max(0, (+now - y0) / (y1 - y0)))
  return all('SELECT g.*, p.name project, p.color color, c.name category FROM goal g LEFT JOIN project p ON p.id=g.project_id LEFT JOIN category c ON c.id=g.category_id WHERE g.year=? ORDER BY g.created_at, g.id', year).map((g): Row => {
    const w = `deleted_at IS NULL AND local_date BETWEEN '${pad(year)}-01-01' AND '${pad(year)}-12-31' AND (? IS NULL OR project_id=?) AND (? IS NULL OR category_id=?)`, a = [g.project_id, g.project_id, g.category_id, g.category_id]
    const now = g.kind === 'percent' ? g.progress : g.kind === 'hours' ? Number(get(`SELECT COALESCE(SUM(minutes),0) n FROM entry WHERE ${w} AND is_background=0`, ...a)!.n) / 60 : Number(get(`SELECT COUNT(DISTINCT COALESCE(series_id,id)) n FROM entry WHERE ${w} AND is_achievement=1`, ...a)!.n)
    const part = now / g.target; return { ...g, now, part, pace, state: part >= 1 ? 'done' : part >= pace - 0.05 ? 'on' : 'behind' }
  })
}
export function saveGoal(i: GoalInput) {
  const title = String(i.title ?? '').trim().slice(0, 300); if (!title) throw new Error('A goal needs a title'); if (!Number.isInteger(i.year) || i.year < 1970 || i.year > 2100) throw new Error('Bad year')
  if (!['hours', 'achievements', 'percent'].includes(i.kind)) throw new Error('Bad kind of goal'); const target = i.kind === 'percent' ? 100 : Number(i.target); if (!Number.isFinite(target) || target <= 0 || target > 100000) throw new Error('How much do you want to reach? Enter a number.')
  const progress = i.kind === 'percent' ? Math.max(0, Math.min(100, Math.round(Number(i.progress) || 0))) : 0, own = i.kind !== 'percent'
  return tx(() => {
    const v = [i.year, title, i.kind, target, progress, own ? lookupId('project', i.project) : null, own ? lookupId('category', i.category) : null]
    if (i.id) { run('UPDATE goal SET year=?,title=?,kind=?,target=?,progress=?,project_id=?,category_id=? WHERE id=?', ...v, i.id); return i.id }
    return Number(run('INSERT INTO goal(year,title,kind,target,progress,project_id,category_id,created_at) VALUES (?,?,?,?,?,?,?,?)', ...v, nowIso()).lastInsertRowid)
  })
}
export function deleteGoal(id: number) { run('DELETE FROM goal WHERE id=?', id); return true }
