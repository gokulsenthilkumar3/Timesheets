import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import * as api from './main/api'
import { closeDb, getDb, openDb } from './main/db'
import { collectDue } from './main/due'
import { guessMapping, guessOrder, parseCsv, readDate, toTasks } from './core/taskCsv'
import { bucketDate, dueBucket, nextDue, parseDue, parseQuick } from './core/tasks'

const T = '2026-12-28'      // a Monday
describe('task rules', () => {
  it('sorts due dates into the agenda sections', () => {
    expect(['2026-12-27', T, '2026-12-31', '2027-01-03', '2027-01-04', null].map(d => dueBucket(d, T))).toEqual(['late', 'today', 'week', 'week', 'later', 'none'])
    expect(dueBucket('2026-12-20', '2026-12-01')).toBe('month')
  })
  it('a date set by dropping on a section lands in that section', () => {
    for (const t of ['2026-12-01', T, '2026-02-28', '2026-06-10']) { expect(dueBucket(bucketDate('later', t)!, t)).not.toBe('late'); expect(dueBucket(bucketDate('today', t)!, t)).toBe('today') }
    for (const b of ['week', 'month', 'later'] as const) expect(dueBucket(bucketDate(b, '2026-06-10')!, '2026-06-10')).toBe(b)
    expect(bucketDate('late', T)).toBeUndefined(); expect(bucketDate('none', T)).toBeNull()
  })
  it('repeats: always moves on past today', () => {
    expect(nextDue(T, 'daily', T)).toBe('2026-12-29'); expect(nextDue('2026-12-20', 'daily', T)).toBe('2026-12-29'); expect(nextDue('2026-12-30', 'daily', T)).toBe('2026-12-31')
    expect(nextDue('2027-01-01', 'weekdays', '2027-01-01')).toBe('2027-01-04'); expect(nextDue('2026-12-07', 'weekly', T)).toBe('2027-01-04'); expect(nextDue('2028-02-29', 'yearly', '2028-02-29', 29)).toBe('2029-02-28')
  })
  it('monthly on the 31st comes back to the 31st after February', () => { const feb = nextDue('2027-01-31', 'monthly', '2027-01-31', 31); expect(feb).toBe('2027-02-28'); expect(nextDue(feb, 'monthly', feb, 31)).toBe('2027-03-31') })
  it('reads dates', () => {
    expect(['today', 'tomorrow', 'fri', 'monday', '+3', '5/1', '2027-02-01', '31/2', 'soon', 'money'].map(x => parseDue(x, T))).toEqual([T, '2026-12-29', '2027-01-01', '2027-01-04', '2026-12-31', '2027-01-05', '2027-02-01', null, null, null])
  })
  it('quick add: marked words become fields, the rest stays the title', () => {
    expect(parseQuick('Fix login #bug !high ^fri ~1h30 @Ravi_K', T)).toEqual({ title: 'Fix login', tags: ['bug'], priority: 3, due_date: '2027-01-01', estimate_min: 90, assignee: 'Ravi K' })
    expect(parseQuick('Call me@x.com about #1234, today ^soon ~ !', T)).toEqual({ title: 'Call me@x.com about #1234, today ^soon ~ !', tags: [] })
  })
})

describe('tasks', () => {
  const at = (d: string) => vi.setSystemTime(new Date(d)); const one = (id: number, show?: any) => api.listTasks(show).tasks.find(t => t.id === id)!
  const st = (name: string) => api.listTasks().statuses.find(s => s.name === name)!.id
  beforeEach(() => { vi.useFakeTimers(); at(T + 'T09:00:00'); openDb(':memory:') })
  afterEach(() => { closeDb(); vi.useRealTimers() })

  it('changes only the fields that are given', () => {
    const t = api.saveTask({ title: ' Write tests ', project: 'Tracker', tags: ['qa', '#ui'], priority: 2, estimate_min: 60, created_by: 'Ravi', subtasks: [{ title: 'login' }, { title: ' ' }, { title: 'logout', is_done: true }] })
    api.saveTask({ id: t.id, priority: 3 })
    expect(one(t.id)).toMatchObject({ title: 'Write tests', project: 'Tracker', tags: ['qa', 'ui'], priority: 3, estimate_min: 60, created_by: 'Ravi', assignee: null, sub_total: 2, sub_done: 1 })
    expect(api.listTasks().people).toEqual(['Ravi'])
    for (const bad of [{ title: ' ' }, { priority: 9 }, { due_date: '2026-02-30' }, { due_time: '25:00' }, { status_id: 99 }, { estimate_min: -1 }] as any[]) expect(() => api.saveTask({ id: t.id, ...bad })).toThrow()
  })
  it('the timer on a task fills the timesheet, one line per day, and adds up on the task', () => {
    const t = api.saveTask({ title: 'Write tests', project: 'Tracker', tags: ['qa'] })
    api.startTask(t.id); expect(one(t.id).running_since).toBeTruthy(); expect(one(t.id).status_id).toBe(st('In progress'))
    at(T + 'T10:00:00'); api.stopTimer(); at(T + 'T11:00:00'); api.startTask(t.id); at(T + 'T11:30:00'); expect(one(t.id).spent_sec).toBe(5400); api.stopTimer()
    expect(api.today().entries).toHaveLength(1); expect(api.today().entries[0]).toMatchObject({ title: 'Write tests', project: 'Tracker', tags: 'qa', task_id: t.id, seconds: 5400 })
    api.saveTask({ id: t.id, title: 'Write login tests' }); at('2026-12-29T09:00:00'); api.startTask(t.id); at('2026-12-29T09:30:00'); api.stopTimer()
    expect(api.today().entries.map(e => [e.title, e.seconds])).toEqual([['Write login tests', 1800]]); expect(one(t.id).spent_sec).toBe(7200)
    expect(api.getTask(t.id).time).toEqual([{ local_date: '2026-12-29', seconds: 1800 }, { local_date: T, seconds: 5400 }])
  })
  it('editing or deleting the time keeps the task total right', () => {
    const t = api.saveTask({ title: 'A' }); const e = api.saveEntry({ title: 'A', minutes: 30, task_id: t.id }); api.saveEntry({ id: e.id, title: 'A2', minutes: 45 })
    expect(one(t.id).spent_sec).toBe(2700); api.deleteEntry(e.id); expect(one(t.id).spent_sec).toBe(0)
  })
  it('switching tasks stops the other timer; finishing a task stops its own', () => {
    const a = api.saveTask({ title: 'A' }), b = api.saveTask({ title: 'B' }); api.startTask(a.id); at(T + 'T09:20:00'); api.startTask(b.id)
    expect(one(a.id)).toMatchObject({ running_since: null, spent_sec: 1200 }); at(T + 'T09:30:00'); api.completeTask(b.id, true)
    expect(api.today().running).toBeNull(); expect(one(b.id)).toMatchObject({ spent_sec: 600 }); expect(one(b.id).completed_at).toBeTruthy()
  })
  it('personal tasks never reach the work hours', () => {
    const p = api.saveTask({ title: 'Dentist', is_personal: true }); expect(() => api.startTask(p.id)).toThrow('Personal'); expect(api.today().entries).toHaveLength(0)
    const w = api.saveTask({ title: 'W' }); api.saveEntry({ title: 'W', minutes: 5, task_id: w.id }); expect(() => api.saveTask({ id: w.id, is_personal: true })).toThrow('work hours')
  })
  it('a repeating task comes back once, with its checklist open again; undo takes it back', () => {
    const t = api.saveTask({ title: 'Standup notes', due_date: T, repeats: 'weekdays', tags: ['daily'], subtasks: [{ title: 'read', is_done: true }] })
    api.completeTask(t.id, true); const open = () => api.listTasks().tasks.filter(x => !x.completed_at); expect(open()).toHaveLength(1); expect(open()[0]).toMatchObject({ due_date: '2026-12-29', tags: ['daily'], sub_total: 1, sub_done: 0 })
    api.completeTask(t.id, false); expect(open().map(x => x.id)).toEqual([t.id]); api.completeTask(t.id, true); expect(open()).toHaveLength(1)
    api.saveTask({ id: open()[0].id, title: 'Changed' }); api.completeTask(t.id, false); api.completeTask(t.id, true); expect(api.listTasks().tasks).toHaveLength(2)
  })
  it('drag and drop: changes the column and the order, also after many drops on one spot', () => {
    const [a, b, c] = ['a', 'b', 'c'].map(x => api.saveTask({ title: x }).id); const order = () => api.listTasks().tasks.map(t => t.title).join('')
    expect(order()).toBe('cba'); api.moveTask(a, { status_id: st('Waiting') }, { before: c }); expect(order()).toBe('acb'); expect(one(a).status_id).toBe(st('Waiting'))
    api.moveTask(a, {}, { after: b }); expect(order()).toBe('cba')
    for (let i = 0; i < 80; i++) { api.moveTask(a, {}, { before: b }); api.moveTask(c, {}, { before: b }) } expect(order()).toBe('acb')
  })
  it('columns can be renamed, added and removed without losing tasks', () => {
    const t = api.saveTask({ title: 'x', status_id: st('Waiting') }); const s = api.listTasks().statuses as any[]
    api.saveTaskStatuses([...s.filter(x => x.name !== 'Waiting').map(x => (x.name === 'Done' ? { ...x, name: 'Closed' } : x)), { name: 'Archive', color: '#112233', kind: 'done' }])
    expect(one(t.id).status_id).toBe(st('To do')); expect(api.listTasks().statuses.map(x => x.name)).toEqual(['To do', 'In progress', 'Closed', 'Archive'])
    expect(() => api.saveTaskStatuses(s.filter(x => x.kind !== 'done'))).toThrow('Keep')
  })
  it('changes many tasks at once, or none when one of them fails', () => {
    const ids = ['a', 'b'].map(x => api.saveTask({ title: x, tags: [x] }).id); api.saveTasks(ids, { priority: 3, project: 'P' }, ['x']); expect(ids.map(i => [one(i).priority, one(i).project, one(i).tags])).toEqual([[3, 'P', ['a', 'x']], [3, 'P', ['b', 'x']]])
    expect(() => api.saveTasks([ids[0], 999], { priority: 1 })).toThrow('not found'); expect(one(ids[0]).priority).toBe(3); api.deleteTasks(ids); expect(api.listTasks().tasks).toHaveLength(0); api.restoreTasks(ids); expect(api.listTasks().tasks).toHaveLength(2)
  })
  it('comments and files: stored whole, limited in size, gone with the task', () => {
    const t = api.saveTask({ title: 'x' }); const c = api.saveComment(t.id, ' first ').comments[0]; api.saveComment(t.id, 'changed', c.id); expect(api.listTaskExtras(t.id).comments).toMatchObject([{ body: 'changed' }]); expect(() => api.saveComment(t.id, '  ')).toThrow()
    const bytes = Buffer.from([0, 255, 10, 13, 128]); const f = api.addTaskFile(t.id, '..\\a/b?.png', bytes.toString('base64')).files[0]; expect(f).toMatchObject({ name: '.._a_b_.png', size: 5 }); expect(Buffer.from(api.getTaskFile(f.id).data, 'base64').equals(bytes)).toBe(true)
    expect(() => api.addTaskFile(t.id, 'big', Buffer.alloc(5_000_001).toString('base64'))).toThrow('5 MB'); expect(one(t.id)).toMatchObject({ comments: 1, files: 1 })
    const big = Buffer.alloc(5_000_000).toString('base64'); for (let i = 0; i < 7; i++) api.addTaskFile(t.id, 'f', big); expect(() => api.addTaskFile(t.id, 'f', big)).toThrow('40 MB')
    api.deleteTask(t.id); at('2027-03-01T09:00:00'); api.purgeTrash(30); expect(getDb().prepare('SELECT (SELECT COUNT(*) FROM task_file) f, (SELECT COUNT(*) FROM task_comment) c').get()).toEqual({ f: 0, c: 0 })
  })
  it('imports a task list from another app, once', () => {
    const csv = '\uFEFFTask Name,Description,Status,Priority,Due Date,Group,Tags,Assignee,Created By,Parent Task\r\n"Fix ""login"", now","line 1\nline 2",In Progress,High,28/12/2026 05:30 PM,Tracker,"qa, ui",Gokul,Ravi,\r\nwrite test,,Completed,,,,,,,"Fix ""login"", now"\r\nOld one,,Completed,Low,13/11/2026,,,Priya,Gokul,\r\nBad date,,Open,,45/45/2026,,,,,\r\n'
    const rows = parseCsv(csv), map = guessMapping(rows[0]); expect(Object.keys(map)).toHaveLength(10); expect(guessOrder(rows.slice(1).map(r => r[4]))).toBe('dmy')
    const r = toTasks(rows.slice(1), map, 'dmy', 'gokul'); expect(r.badDates).toBe(1); expect(r.tasks).toHaveLength(3)
    expect(api.importTasks(r.tasks)).toEqual({ added: 3, skipped: 0 }); expect(api.importTasks(r.tasks)).toEqual({ added: 0, skipped: 3 }); const l = api.listTasks().tasks; expect(l.map(t => t.title)).toEqual(['Fix "login", now', 'Old one', 'Bad date'])
    expect(l[0]).toMatchObject({ status_id: st('In progress'), priority: 3, due_date: T, due_time: '17:30', project: 'Tracker', tags: ['qa', 'ui'], assignee: null, created_by: 'Ravi', notes: 'line 1\nline 2', sub_total: 1, sub_done: 1 }); expect(l[1]).toMatchObject({ assignee: 'Priya', created_by: null }); expect(l[1].completed_at).toBeTruthy()
  })
  it('reads the usual ways to write a date', () => {
    for (const x of ['2026-12-28', '28/12/2026', '28-Dec-2026', 'Dec 28, 2026', '28 December 2026 00:00', '28.12.26']) expect(readDate(x, 'dmy'), x).toEqual({ date: T, time: undefined })
    expect(readDate('12/28/2026 9:05 am', 'mdy')).toEqual({ date: T, time: '09:05' }); expect(readDate('28/12/2026', 'mdy')).toBeNull(); expect(guessOrder(['1/2/2026'])).toBeNull(); expect(guessOrder(['1/22/2026'])).toBe('mdy'); expect(parseCsv('a;b\n"x;y";2')).toEqual([['a', 'b'], ['x;y', '2']])
  })
  it('delete, restore, old finished tasks and the 30-day trash', () => {
    const t = api.saveTask({ title: 'x' }); const e = api.saveEntry({ title: 'x', minutes: 10, task_id: t.id }); api.deleteTask(t.id); expect(one(t.id)).toBeUndefined(); expect(one(t.id, 'trash')).toBeTruthy(); api.restoreTask(t.id)
    api.completeTask(t.id, true); at('2027-01-20T09:00:00'); expect(one(t.id)).toBeUndefined(); expect(one(t.id, 'done')).toBeTruthy()
    api.deleteTask(t.id); at('2027-03-01T09:00:00'); api.purgeTrash(30); expect(one(t.id, 'trash')).toBeUndefined(); expect(getDb().prepare('SELECT task_id, seconds FROM entry WHERE id=?').get(e.id)).toEqual({ task_id: null, seconds: 600 })
  })
  it('a due time alerts once, and can be snoozed', () => {
    const t = api.saveTask({ title: 'Send report', due_date: T, due_time: '10:00' }); const due = (d: string) => { at(d); return collectDue().filter(r => r.id < 0).map(r => r.label) }
    expect(due(T + 'T09:59:00')).toEqual([]); expect(due(T + 'T10:00:30')).toEqual(['Task due: Send report']); expect(due(T + 'T10:01:00')).toEqual([])
    api.snoozeReminders([-t.id], 10); expect(due(T + 'T10:05:00')).toEqual([]); expect(due(T + 'T10:11:30')).toHaveLength(1)
    api.saveTask({ id: t.id, due_time: '11:00' }); api.completeTask(t.id, true); expect(due(T + 'T11:01:00')).toEqual([])
  })
})
