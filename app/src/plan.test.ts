import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import * as api from './main/api'
import { closeDb, getDb, openDb } from './main/db'
import { TABLES } from './main/sync'

const T = '2026-12-28'      // a Monday
const at = (s: string) => new Date(s), iso = (s: string) => at(s).toISOString()
const spans = (id: number) => getDb().prepare('SELECT * FROM entry_span WHERE entry_id=? ORDER BY start_at').all(id) as any[]
const log = (title: string, a: string, b: string, x: object = {}) => api.saveEntry({ title, sessions: [{ start_at: iso(a), end_at: iso(b) }], ...x })
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(at(`${T}T14:00:00`)); openDb(':memory:') }); afterEach(() => { closeDb(); vi.useRealTimers() })

describe('moving work on the calendar', () => {
  it('moves and stretches within the day, and can be undone', () => {
    const e = log('A', `${T}T09:00`, `${T}T10:00`), s = spans(e.id)[0].id
    expect(api.moveSession(s, iso(`${T}T09:30`), iso(`${T}T11:00`))).toBe(s)
    let r = api.day(T).entries[0]; expect([r.seconds, r.start_at]).toEqual([5400, iso(`${T}T09:30`)])
    api.moveSession(s, iso(`${T}T09:00`), iso(`${T}T10:00`)); r = api.day(T).entries[0]; expect(r.seconds).toBe(3600)
  })
  it('to another day: the same entry moves with its hours, star and pin', () => {
    const e = log('A', `${T}T09:00`, `${T}T10:00`, { is_achievement: true, impact: 'x' }); api.togglePin(e.id); log('B', '2026-12-25T09:30', '2026-12-25T10:30')
    api.moveSession(spans(e.id)[0].id, iso('2026-12-25T09:30'), iso('2026-12-25T10:30'))
    expect(api.day(T).entries).toHaveLength(0); const d = api.day('2026-12-25').entries; const m = d.find(x => x.id === e.id)!
    expect([m.is_achievement, m.is_pinned, m.impact]).toEqual([1, 1, 'x']); expect(d.reduce((s, x) => s + x.seconds, 0)).toBe(3600)      // it overlaps B completely: counted once
  })
  it('one session of a longer entry can go to another day', () => {
    const e = api.saveEntry({ title: 'A', project: 'P', tags: ['x'], sessions: [{ start_at: iso(`${T}T09:00`), end_at: iso(`${T}T10:00`) }, { start_at: iso(`${T}T11:00`), end_at: iso(`${T}T12:00`) }] })
    expect(api.moveSession(spans(e.id)[1].id, iso('2026-12-24T11:00'), iso('2026-12-24T12:00'))).toBeNull()
    const o = api.day('2026-12-24').entries[0]; expect([o.title, o.project, o.tags, o.seconds, api.day(T).entries[0].seconds]).toEqual(['A', 'P', 'x', 3600, 3600])
  })
  it('refuses the future, midnight, backwards and its own other session', () => {
    const e = api.saveEntry({ title: 'A', sessions: [{ start_at: iso(`${T}T09:00`), end_at: iso(`${T}T10:00`) }, { start_at: iso(`${T}T11:00`), end_at: iso(`${T}T12:00`) }] }), s = spans(e.id)[0].id
    expect(() => api.moveSession(s, iso('2026-12-29T09:00'), iso('2026-12-29T10:00'))).toThrow('future'); expect(() => api.moveSession(s, iso(`${T}T10:00`), iso(`${T}T09:00`))).toThrow('end after')
    expect(() => api.moveSession(s, iso('2026-12-27T23:30'), iso(`${T}T00:30`))).toThrow('one day'); expect(() => api.moveSession(s, iso(`${T}T10:30`), iso(`${T}T11:30`))).toThrow('another session'); expect(() => api.moveSession(999, iso(`${T}T10:30`), null)).toThrow('no longer')
    expect(spans(e.id)[0].start_at).toBe(iso(`${T}T09:00`))
  })
  it('a running timer keeps running', () => { api.startTimer({ title: 'A' }); const r = api.today().running!; api.moveSession(spans(r.id)[0].id, iso(`${T}T13:00`), null); expect(api.today().running!.start_at).toBe(iso(`${T}T13:00`)) })
})

describe('plan', () => {
  const task = (x: object = {}) => api.saveTask({ title: 'Fix login', project: 'P', estimate_min: 120, ...x })
  it('a block follows its task, never counts as work, and can be logged once it is over', () => {
    const t = task(), id = api.savePlan({ task_id: t.id, local_date: T, start_min: 600, end_min: 660 }); api.saveTask({ id: t.id, title: 'Fix sign-in' })
    expect(api.listPlan(T, T)[0]).toMatchObject({ id, title: 'Fix sign-in', project: 'P', start_min: 600 }); expect(api.today().loggedMin).toBe(0)
    api.savePlan({ id, start_min: 630, end_min: 690 }); const e = api.logPlan(id); expect(api.day(T).entries[0]).toMatchObject({ id: e, seconds: 3600, task_id: t.id, project: 'P' })
    api.savePlan({ id, start_min: 900, end_min: 960 }); expect(() => api.logPlan(id)).toThrow('not over'); api.startPlan(id); expect(api.today().running!.task_id).toBe(t.id)
    api.deleteTask(t.id); expect(api.listPlan(T, T)).toEqual([]); api.restoreTask(t.id); expect(api.listPlan(T, T)).toHaveLength(1)
  })
  it('planning a task takes the first free time, as long as its estimate', () => {
    api.savePlan({ title: 'Call', local_date: T, start_min: 870, end_min: 900 }); expect(api.planTask(task().id, T)).toMatchObject({ start_min: 900, end_min: 1020 }); expect(api.planTask(task({ title: 'S', estimate_min: 20 }).id, T)).toMatchObject({ start_min: 840, end_min: 870 })
    expect(api.planTask(task({ title: 'N', estimate_min: null }).id, '2026-12-29')).toMatchObject({ start_min: 540, end_min: 600 }); const c = api.listCalendar(T, 2); const n = c.days[0].plan.find(b => b.title === 'S')!; expect([c.days.map(d => d.plan.length), c.start, c.days[0].load.needMin]).toEqual([[3, 1], 540, 170]); api.postponeTask(n.task_id, T); expect(api.listPlan('2026-12-29', '2026-12-29').map(b => b.title).sort()).toEqual(['N', 'S'])
  })
  it('refuses bad blocks and personal tasks', () => {
    expect(() => api.savePlan({ title: 'A', local_date: T, start_min: 60, end_min: 60 })).toThrow('end after'); expect(() => api.savePlan({ title: ' ', local_date: T, start_min: 60, end_min: 90 })).toThrow('title'); expect(() => api.savePlan({ title: 'A', local_date: '2026-02-31', start_min: 60, end_min: 90 })).toThrow('valid date')
    expect(() => api.savePlan({ task_id: task({ is_personal: true }).id, local_date: T, start_min: 60, end_min: 90 })).toThrow('Personal')
  })
  it('day too full: what is left of the work against the hours left', () => {
    const a = task({ due_date: T }); expect(api.dayLoad(T)).toMatchObject({ needMin: 120, freeMin: 480, full: false }); task({ title: 'B', due_date: T, estimate_min: 400 }); task({ title: 'No idea', due_date: T, estimate_min: null }); task({ title: 'Theirs', due_date: T, assignee: 'Ravi' }); task({ title: 'Mine', due_date: T, is_personal: true })
    expect(api.dayLoad(T)).toMatchObject({ needMin: 520, freeMin: 480, overMin: 40, unknown: 1, full: true })
    log('Fix login', `${T}T09:00`, `${T}T10:00`, { task_id: a.id }); expect(api.dayLoad(T)).toMatchObject({ needMin: 460, freeMin: 420, full: true })      // an hour done: less to do, less time
    const b = api.listTasks().tasks.find(t => t.title === 'B')!; api.savePlan({ task_id: b.id, local_date: T, start_min: 900, end_min: 960 }); expect(api.dayLoad(T)).toMatchObject({ needMin: 120, full: false })      // only an hour of B is meant for today
    api.savePlan({ title: 'Call', local_date: T, start_min: 810, end_min: 870 }); expect(api.dayLoad(T).needMin).toBe(150)      // half of it is over at 14:00
    expect(api.listLoad(T)).toHaveLength(7); vi.setSystemTime(at('2026-12-30T09:00')); expect(api.dayLoad(T).full).toBe(false)
  })
  it('copies a week as a plan or as logged time, only once', () => {
    const e = log('Stand-up', '2026-12-21T09:02', '2026-12-21T09:17', { project: 'P', tags: ['x'], impact: 'no' }), f = log('Call', '2026-12-23T09:00', '2026-12-23T10:00'), g = api.saveEntry({ title: 'Mail', seconds: 1800, local_date: '2026-12-22' })
    expect(api.listWeekWork('2026-12-21').map(x => x.title)).toEqual(['Stand-up', 'Mail', 'Call'])
    expect(api.copyWeek([e.id, f.id, g.id], T, 'plan')).toEqual({ added: 3, skipped: 0 }); expect(api.copyWeek([e.id, f.id, g.id], T, 'plan')).toEqual({ added: 0, skipped: 3 })
    expect(api.listPlan(T, '2027-01-03').map(b => [b.local_date, b.start_min, b.end_min])).toEqual([[T, 540, 555], ['2026-12-29', 540, 570], ['2026-12-30', 540, 600]])
    expect(api.copyWeek([e.id, f.id], T, 'log')).toEqual({ added: 1, skipped: 1 }); expect(api.day(T).entries[0]).toMatchObject({ title: 'Stand-up', seconds: 900, tags: 'x', impact: null }); expect(api.copyWeek([e.id], T, 'log').added).toBe(0)
  })
  it('compares plan and result, only on days that had a plan', () => {
    log('Old', '2026-12-21T09:00', '2026-12-21T12:00', { project: 'P' }); log('New', `${T}T09:00`, `${T}T11:00`, { project: 'P' }); api.savePlan({ title: 'New', project: 'P', local_date: T, start_min: 540, end_min: 600 }); api.savePlan({ title: 'Later', project: 'P', local_date: '2026-12-30', start_min: 540, end_min: 600 })
    expect(api.insightsPlan('2026-12-01', '2026-12-31').projects).toEqual([expect.objectContaining({ name: 'P', planned: 60, logged: 120 })])
    for (const [n, h] of [['a', 10], ['b', 11], ['c', 12]] as const) { const t = task({ title: n, estimate_min: 30 }); log(n, `${T}T${h}:00`, `${T}T${h}:45`, { task_id: t.id }); api.completeTask(t.id, true) }
    const r = api.insightsPlan(T, T); expect(r.finished).toBe(3); expect(r.factor).toBeGreaterThan(1)
  })
})

describe('goals and reports', () => {
  it('counts hours and achievements of the year, percent by hand', () => {
    log('A', `${T}T09:00`, `${T}T11:00`, { project: 'P', is_achievement: true }); log('B', '2025-12-30T09:00', '2025-12-30T10:00', { project: 'P' }); log('C', `${T}T12:00`, `${T}T13:00`)
    api.saveGoal({ year: 2026, title: 'Learn', kind: 'hours', target: 4, project: 'P' }); api.saveGoal({ year: 2026, title: 'Wins', kind: 'achievements', target: 1 }); const id = api.saveGoal({ year: 2026, title: 'Course', kind: 'percent', progress: 30 })
    expect(api.listGoals(2026).map(g => [g.now, g.part, g.state])).toEqual([[2, 0.5, 'behind'], [1, 1, 'done'], [30, 0.3, 'behind']])
    api.saveGoal({ id, year: 2026, title: 'Course', kind: 'percent', progress: 100 }); expect(api.listGoals(2026)[2].state).toBe('done'); api.deleteGoal(id); expect(api.listGoals(2026)).toHaveLength(2); expect(() => api.saveGoal({ year: 2026, title: 'x', kind: 'hours' })).toThrow('number')
  })
  it('report: totals, weeks, results and one project only', () => {
    log('A', `${T}T09:00`, `${T}T11:00`, { project: 'P', impact: 'Faster' }); log('B', '2026-12-22T09:00', '2026-12-22T10:00', { project: 'Q', is_achievement: true }); const t = api.saveTask({ title: 'Ship', project: 'P' }); api.completeTask(t.id, true)
    const r = api.reportData('2026-12-21', T, { entries: true }); expect([r.totalMin, r.weeks.map(w => w.minutes), r.projects.map(p => [p.name, p.work[0].title]), r.achievements.length, r.outcomes[0].impact, r.tasks[0].title, r.entries.length]).toEqual([180, [60, 120], [['P', 'A'], ['Q', 'B']], 1, 'Faster', 'Ship', 2])
    expect(api.reportData('2026-12-21', T, { project: 'P' })).toMatchObject({ totalMin: 120, achievements: [] }); expect(api.reportMarkdown('2026-12-21', T, 'P')).toContain('Faster'); expect(api.reportMarkdown('2026-12-21', T)).toContain('Ship'); expect(api.entriesCsv('2026-12-21', T, 'Q').split('\n')).toHaveLength(2)
  })
  it('insights: hour map and tags', () => { log('A', `${T}T09:30`, `${T}T11:00`, { tags: ['x'] }); const m = api.insightsMore(T, T); expect([m.heat[0][9], m.heat[0][10], m.byTag[0].minutes, m.week.now, m.daily[0].project]).toEqual([30, 60, 90, 90, 'No project']) })
})

describe('projects, categories, tags and tools', () => {
  const id = (k: any, n: string) => api.listLibrary(k).find(x => x.name === n)!.id as number
  it('shows use, renames, and joins two without losing work', () => {
    const e = log('A', `${T}T09:00`, `${T}T10:00`, { project: 'P', tags: ['a', 'b'] }); log('B', `${T}T11:00`, `${T}T12:00`, { project: 'Q', tags: ['a'] }); api.saveTask({ title: 'T', project: 'Q' }); api.savePlan({ title: 'x', project: 'Q', local_date: T, start_min: 1, end_min: 2 }); api.saveGoal({ year: 2026, title: 'g', kind: 'hours', target: 1, project: 'Q' })
    expect(api.listLibrary('project').find(p => p.name === 'P')).toMatchObject({ entries: 1, minutes: 60, last: T }); expect(() => api.saveLookup('project', id('project', 'Q'), { name: 'p' })).toThrow('already exists'); expect(() => api.deleteLookup('project', id('project', 'Q'))).toThrow('still used')
    api.mergeLookup('project', id('project', 'Q'), id('project', 'P')); expect(api.listLibrary('project').find(p => p.name === 'P')).toMatchObject({ entries: 2, tasks: 1 }); expect(api.listLibrary('project').some(p => p.name === 'Q')).toBe(false)
    api.mergeLookup('tag', id('tag', 'b'), id('tag', 'a')); expect(api.day(T).entries.map(x => x.tags)).toEqual(['a', 'a']); api.deleteLookup('tag', id('tag', 'a')); expect(api.day(T).entries.find(x => x.id === e.id)!.tags).toBeNull()
  })
  it('ticket links must be safe web addresses', () => {
    const s = id('source', 'Azure DevOps'); for (const u of ['http://x/{ref}', 'javascript:{ref}', 'https://x/no', 'https://x/"{ref}']) expect(() => api.saveLookup('source', s, { url_pattern: u })).toThrow('https://')
    api.saveLookup('source', s, { url_pattern: 'https://dev.azure.com/o/p/_workitems/edit/{number}' }); log('A', `${T}T09:00`, `${T}T10:00`, { source: 'Azure DevOps' }); expect(api.day(T).entries[0].source_url).toContain('{number}'); expect(() => api.listLibrary('entry; DROP' as any)).toThrow('Bad list')
  })
  it('every new table is exchanged between devices', () => { const own = (getDb().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite%' AND name NOT LIKE 'entry_fts%' AND name NOT LIKE 'sync%' AND name<>'reminder_fire'").all() as any[]).map(r => r.name).sort(); expect(Object.keys(TABLES).sort()).toEqual(own) })
})
