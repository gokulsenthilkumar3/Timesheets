import { getDb, tx } from './db'
import { all, get, lookupId, nowIso, Row, run, putTags } from './rows'
import { continueEntry, isRealDate, startTimer, stopEntry, today } from './api'
import { atLocal, localDate, secondsBetween } from '../core/time'
import { nextDue, Repeat } from '../core/tasks'
import { ImportTask, isDoneName } from '../core/taskCsv'

export interface TaskInput {
  id?: number; title?: string; notes?: string | null; status_id?: number; priority?: number; due_date?: string | null; due_time?: string | null; estimate_min?: number | null
  project?: string | null; category?: string | null; external_ref?: string | null; assignee?: string | null; created_by?: string | null; is_personal?: boolean; my_day?: boolean
  repeats?: Repeat | null; tags?: string[]; subtasks?: { title: string; is_done?: boolean | number }[]
}
const statuses = () => all('SELECT * FROM task_status ORDER BY position, id')
const taskRow = (id: number): Row => { const t = get('SELECT * FROM task WHERE id=?', id); if (!t) throw new Error('Task not found'); return t }
const text = (v: unknown, max = 200) => { const s = String(v ?? '').trim(); if (s.length > max) throw new Error(`Too long (at most ${max} characters)`); return s || null }

/**
 * Everything the Tasks page shows. active = open tasks plus those finished in the last 14 days; done = all finished ones; trash = deleted.
 * assignee / created_by are empty when they mean the user.
 */
export function listTasks(show: 'active' | 'done' | 'trash' = 'active') {
  const since = new Date(Date.now() - 14 * 864e5).toISOString()
  const where = show === 'trash' ? 't.deleted_at IS NOT NULL' : show === 'done' ? 't.deleted_at IS NULL AND t.completed_at IS NOT NULL' : 't.deleted_at IS NULL AND (t.completed_at IS NULL OR t.completed_at > ?)'
  const tasks = all(`SELECT t.*, p.name project, p.color project_color, c.name category,
      (SELECT COUNT(*) FROM subtask s WHERE s.task_id=t.id) sub_total, (SELECT COUNT(*) FROM subtask s WHERE s.task_id=t.id AND s.is_done=1) sub_done,
      (SELECT COUNT(*) FROM task_comment m WHERE m.task_id=t.id) comments, (SELECT COUNT(*) FROM task_file f WHERE f.task_id=t.id) files
    FROM task t LEFT JOIN project p ON p.id=t.project_id LEFT JOIN category c ON c.id=t.category_id WHERE ${where} ORDER BY t.position, t.id`, ...(show === 'active' ? [since] : []))
  const tags = new Map<number, string[]>(); for (const r of all('SELECT tt.task_id id, g.name FROM task_tag tt JOIN tag g ON g.id=tt.tag_id ORDER BY g.name')) tags.set(r.id, [...(tags.get(r.id) ?? []), r.name])
  const spent = new Map(all('SELECT task_id id, SUM(seconds) s FROM entry WHERE task_id IS NOT NULL AND deleted_at IS NULL GROUP BY task_id').map(r => [r.id, r.s as number]))
  const live = new Map(all(`SELECT e.task_id id, e.id entry, s.start_at FROM entry_span s JOIN entry e ON e.id=s.entry_id WHERE s.end_at IS NULL AND s.is_background=0 AND e.deleted_at IS NULL AND e.task_id IS NOT NULL`).map(r => [r.id, r]))
  const names = (col: string) => all(`SELECT DISTINCT ${col} n FROM task WHERE ${col} IS NOT NULL`).map(r => r.n as string)
  return {
    today: localDate(), statuses: statuses(), people: [...new Set([...names('assignee'), ...names('created_by')])].sort((a, b) => a.localeCompare(b)),
    tasks: tasks.map(t => { const l = live.get(t.id); return { ...t, tags: tags.get(t.id) ?? [], running_since: l?.start_at ?? null, running_entry: l?.entry ?? null, spent_sec: (spent.get(t.id) ?? 0) + (l ? secondsBetween(l.start_at, nowIso()) : 0) } as Row })
  }
}
/** One task with its checklist and the time logged on it. */
export function getTask(id: number) {
  return { ...taskRow(id), project: get('SELECT p.name n FROM task t JOIN project p ON p.id=t.project_id WHERE t.id=?', id)?.n ?? null, category: get('SELECT c.name n FROM task t JOIN category c ON c.id=t.category_id WHERE t.id=?', id)?.n ?? null,
    tags: all('SELECT g.name FROM task_tag tt JOIN tag g ON g.id=tt.tag_id WHERE tt.task_id=? ORDER BY g.name', id).map(r => r.name as string),
    subtasks: all('SELECT id,title,is_done FROM subtask WHERE task_id=? ORDER BY position', id),
    time: all('SELECT local_date, SUM(seconds) seconds FROM entry WHERE task_id=? AND deleted_at IS NULL GROUP BY local_date ORDER BY local_date DESC', id) } as Row
}

const stopTimersOf = (id: number) => { for (const e of all('SELECT DISTINCT e.id FROM entry e JOIN entry_span s ON s.entry_id=e.id WHERE e.task_id=? AND s.end_at IS NULL', id)) stopEntry(e.id) }

/** Finishing stops the task's timer and makes the next copy of a repeating task; reopening takes an untouched copy back. */
function setStatus(id: number, statusId: number) {
  const t = taskRow(id), s = get('SELECT * FROM task_status WHERE id=?', statusId); if (!s) throw new Error('That column no longer exists')
  const done = s.kind === 'done', was = !!t.completed_at
  run('UPDATE task SET status_id=?, completed_at=? WHERE id=?', statusId, done ? t.completed_at ?? nowIso() : null, id)
  if (done && !was) {
    stopTimersOf(id)
    if (t.repeats && t.due_date && !t.next_id) {
      const now = nowIso(), due = nextDue(t.due_date, t.repeats, localDate(), t.repeat_day)
      const nid = Number(run(`INSERT INTO task(title,notes,status_id,priority,due_date,due_time,remind_at,estimate_min,project_id,category_id,external_ref,assignee,created_by,is_personal,repeats,repeat_day,position,created_at,updated_at)
        SELECT title,notes,?,priority,?,due_time,?,estimate_min,project_id,category_id,external_ref,assignee,created_by,is_personal,repeats,repeat_day,position,?,? FROM task WHERE id=?`,
        firstOf('todo'), due, remindAt(due, t.due_time), now, now, id).lastInsertRowid)
      run('INSERT INTO task_tag(task_id,tag_id) SELECT ?,tag_id FROM task_tag WHERE task_id=?', nid, id)
      for (const x of all('SELECT title,position FROM subtask WHERE task_id=? ORDER BY position', id)) run('INSERT INTO subtask(task_id,title,position) VALUES (?,?,?)', nid, x.title, x.position)
      run('UPDATE task SET next_id=? WHERE id=?', nid, id)
    }
  } else if (!done && was && t.next_id) {
    const n = get('SELECT * FROM task WHERE id=?', t.next_id)
    if (n && !n.completed_at && !n.deleted_at && n.updated_at === n.created_at && !get('SELECT 1 x FROM entry WHERE task_id=?', n.id)) { run('DELETE FROM task WHERE id=?', n.id); run('UPDATE task SET next_id=NULL WHERE id=?', id) }
  }
}
const firstOf = (kind: 'todo' | 'doing' | 'done'): number => (get('SELECT id FROM task_status WHERE kind=? ORDER BY position, id LIMIT 1', kind) ?? statuses()[0]).id
const remindAt = (date: string | null, time: string | null) => { if (!date || !time) return null; const [h, m] = time.split(':').map(Number); return atLocal(date, h * 3600 + m * 60).toISOString() }

/** Create a task, or change only the given fields of an existing one. */
export function saveTask(i: TaskInput) {
  return tx(() => {
    const isNew = !i.id; let id = i.id!
    if (isNew) {
      if (!i.title?.trim()) throw new Error('A task needs a title')
      const top = Number(get('SELECT MIN(position) p FROM task')?.p ?? 1) - 1, now = nowIso()
      id = Number(run('INSERT INTO task(title,status_id,position,created_at,updated_at) VALUES (?,?,?,?,?)', i.title.trim(), firstOf('todo'), top, now, now).lastInsertRowid)
    }
    const t = taskRow(id); const set: Row = {}
    if (i.title !== undefined) { set.title = text(i.title, 500); if (!set.title) throw new Error('A task needs a title') }
    if (i.notes !== undefined) set.notes = text(i.notes, 20000)
    if (i.priority !== undefined) { if (![0, 1, 2, 3].includes(i.priority)) throw new Error('Bad priority'); set.priority = i.priority }
    if (i.estimate_min !== undefined) { if (i.estimate_min !== null && !(Number.isInteger(i.estimate_min) && i.estimate_min >= 0 && i.estimate_min < 1e6)) throw new Error('Estimate: try 30m or 2h'); set.estimate_min = i.estimate_min || null }
    if (i.project !== undefined) set.project_id = lookupId('project', i.project)
    if (i.category !== undefined) set.category_id = lookupId('category', i.category)
    if (i.external_ref !== undefined) set.external_ref = text(i.external_ref)
    if (i.assignee !== undefined) set.assignee = text(i.assignee, 80)
    if (i.created_by !== undefined) set.created_by = text(i.created_by, 80)
    if (i.is_personal !== undefined) set.is_personal = i.is_personal ? 1 : 0
    if (i.my_day !== undefined) set.my_day = i.my_day ? localDate() : null
    if (i.repeats !== undefined) { if (i.repeats && !['daily', 'weekdays', 'weekly', 'monthly', 'yearly'].includes(i.repeats)) throw new Error('Bad repeat'); set.repeats = i.repeats || null }
    if (i.due_date !== undefined) { if (i.due_date && !isRealDate(i.due_date)) throw new Error('Not a valid due date'); set.due_date = i.due_date || null }
    if (i.due_time !== undefined) { if (i.due_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(i.due_time)) throw new Error('Not a valid time'); set.due_time = i.due_time || null }
    const now = { ...t, ...set }
    if (now.repeats && !now.due_date) now.due_date = set.due_date = localDate()      // a repeating task has to start somewhere
    if (!now.due_date && now.due_time) now.due_time = set.due_time = null
    if (now.due_date !== t.due_date || now.due_time !== t.due_time) { set.remind_at = remindAt(now.due_date, now.due_time); set.repeat_day = now.due_date ? Number(now.due_date.slice(8)) : null }
    if (now.is_personal && !t.is_personal && get('SELECT 1 x FROM entry WHERE task_id=? AND deleted_at IS NULL', id)) throw new Error('This task has work hours on it, so it cannot become personal')
    if (!isNew) set.updated_at = nowIso()
    const k = Object.keys(set); if (k.length) run(`UPDATE task SET ${k.map(x => x + '=?').join(',')} WHERE id=?`, ...k.map(x => set[x]), id)
    if (i.tags) putTags('task', id, i.tags)
    if (i.subtasks) {      // unchanged ones keep their row, so edits on two devices do not double them
      const old = all('SELECT * FROM subtask WHERE task_id=? ORDER BY position', id)
      i.subtasks.filter(s => s.title?.trim()).forEach((s, n) => {
        const j = old.findIndex(o => o.title === s.title.trim()), o = j < 0 ? null : old.splice(j, 1)[0], done = s.is_done ? 1 : 0
        if (o) run('UPDATE subtask SET is_done=?, position=? WHERE id=?', done, n, o.id); else run('INSERT INTO subtask(task_id,title,is_done,position) VALUES (?,?,?,?)', id, s.title.trim(), done, n)
      })
      for (const o of old) run('DELETE FROM subtask WHERE id=?', o.id)
    }
    if (i.status_id !== undefined && i.status_id !== t.status_id) setStatus(id, i.status_id)
    return getTask(id)
  })
}
/** Tick or untick a task: to the first Done column, or back to the first column. */
export function completeTask(id: number, done: boolean) { return tx(() => { run('UPDATE task SET updated_at=? WHERE id=?', nowIso(), id); setStatus(id, firstOf(done ? 'done' : 'todo')); return getTask(id) }) }

/** Drag and drop: change what the column stands for, and place the card next to another one. */
export function moveTask(id: number, patch: TaskInput, near?: { before?: number; after?: number }) {
  return tx(() => {
    if (patch && Object.keys(patch).length) saveTask({ ...patch, id })
    const other = near?.before ?? near?.after
    if (other && other !== id) {
      const spot = () => {
        const p = taskRow(other).position as number
        const n = near!.before ? get('SELECT MAX(position) p FROM task WHERE position<? AND id<>?', p, id)?.p : get('SELECT MIN(position) p FROM task WHERE position>? AND id<>?', p, id)?.p
        return n == null ? p + (near!.before ? -1 : 1) : Math.abs(n - p) > 1e-6 ? (n + p) / 2 : null
      }
      let at = spot()
      if (at === null) { all('SELECT id FROM task ORDER BY position, id').forEach((r, n) => run('UPDATE task SET position=? WHERE id=?', n, r.id)); at = spot() }
      run('UPDATE task SET position=? WHERE id=?', at, id)
    }
    return true
  })
}
export function deleteTask(id: number) { return tx(() => { stopTimersOf(id); run('UPDATE task SET deleted_at=? WHERE id=?', nowIso(), id); return true }) }
export function restoreTask(id: number) { run('UPDATE task SET deleted_at=NULL WHERE id=?', id); return true }

/** Start the timer on a task. Its earlier work is continued, so one task stays one line per day in the timesheet. */
export function startTask(id: number) {
  return tx(() => {
    const t = getTask(id); if (t.deleted_at) throw new Error('This task was deleted')
    if (t.is_personal) throw new Error('Personal tasks are not part of your work hours, so they have no timer')
    if (get('SELECT kind FROM task_status WHERE id=?', t.status_id)!.kind !== 'doing') { const d = get("SELECT id FROM task_status WHERE kind='doing' ORDER BY position LIMIT 1") ?? (t.completed_at ? { id: firstOf('todo') } : null); if (d) { run('UPDATE task SET updated_at=? WHERE id=?', nowIso(), id); setStatus(id, d.id) } }
    const last = get('SELECT id, local_date FROM entry WHERE task_id=? AND deleted_at IS NULL AND is_background=0 ORDER BY local_date DESC, id DESC LIMIT 1', id)
    if (!last) return startTimer({ title: t.title, project: t.project, category: t.category, external_ref: t.external_ref, tags: t.tags, task_id: id })
    continueEntry(last.id)
    if (last.local_date !== localDate()) run('UPDATE entry SET title=?, project_id=?, category_id=?, external_ref=? WHERE task_id=? AND local_date=? AND deleted_at IS NULL', t.title, t.project_id, t.category_id, t.external_ref, id, localDate())      // the task may have been renamed since
    return today()
  })
}

/** Replace the board's columns. Tasks of a removed column move to the first column with the same meaning. */
export function saveTaskStatuses(list: { id?: number; name: string; color: string; kind: 'todo' | 'doing' | 'done' }[]) {
  if (!Array.isArray(list) || !list.some(s => s.kind === 'todo') || !list.some(s => s.kind === 'done')) throw new Error('Keep at least one “to do” and one “done” column')
  if (list.length > 12) throw new Error('At most 12 columns')
  return tx(() => {
    const old = statuses(); const keep = new Set<number>()
    list.forEach((s, n) => {
      const name = text(s.name, 40); if (!name) throw new Error('Every column needs a name')
      if (!/^#[0-9a-f]{6}$/i.test(s.color) || !['todo', 'doing', 'done'].includes(s.kind)) throw new Error('Bad column')
      const o = old.find(x => x.id === s.id)
      if (o) { run('UPDATE task_status SET name=?,color=?,kind=?,position=? WHERE id=?', name, s.color, s.kind, n, o.id); keep.add(o.id)
        if (o.kind !== s.kind && (o.kind === 'done' || s.kind === 'done')) run('UPDATE task SET completed_at=? WHERE status_id=?', s.kind === 'done' ? nowIso() : null, o.id) }
      else keep.add(Number(run('INSERT INTO task_status(name,color,kind,position) VALUES (?,?,?,?)', name, s.color, s.kind, n).lastInsertRowid))
    })
    for (const o of old) if (!keep.has(o.id)) {
      const to = get(`SELECT id, kind FROM task_status WHERE id IN (${[...keep].join(',')}) ORDER BY (kind=?) DESC, (kind='todo') DESC, position LIMIT 1`, o.kind)!
      run('UPDATE task SET status_id=? WHERE status_id=?', to.id, o.id); run('DELETE FROM task_status WHERE id=?', o.id)
    }
    return statuses()
  })
}

// ---------- many tasks at once ----------
const idList = (ids: number[]) => { if (!Array.isArray(ids) || !ids.length || ids.length > 5000) throw new Error('Choose at least one task'); return ids }
/** Give several tasks the same change; add_tags keeps the tags they already have. All or nothing. */
export function saveTasks(ids: number[], patch: Omit<TaskInput, 'id'>, addTags: string[] = []) {
  return tx(() => { for (const id of idList(ids)) saveTask({ ...patch, id, ...(addTags.length ? { tags: [...getTask(id).tags, ...addTags] } : {}) }); return ids.length })
}
export function deleteTasks(ids: number[]) { return tx(() => { idList(ids).forEach(deleteTask); return ids.length }) }
export function restoreTasks(ids: number[]) { return tx(() => { idList(ids).forEach(restoreTask); return ids.length }) }

// ---------- comments and files ----------
export const MAX_FILE = 5_000_000, MAX_ALL_FILES = 40_000_000      // the total keeps a full export small enough to upload again
export function listTaskExtras(id: number) {
  return { comments: all('SELECT * FROM task_comment WHERE task_id=? ORDER BY id', id), files: all('SELECT id,name,size,created_at FROM task_file WHERE task_id=? ORDER BY id', id) }
}
export function saveComment(taskId: number, body: string, id?: number) {
  const b = text(body, 10000); if (!b) throw new Error('Write something first'); taskRow(taskId)
  if (id) run('UPDATE task_comment SET body=?, edited_at=? WHERE id=? AND task_id=?', b, nowIso(), id, taskId); else run('INSERT INTO task_comment(task_id,body,created_at) VALUES (?,?,?)', taskId, b, nowIso())
  return listTaskExtras(taskId)
}
export function deleteComment(id: number) { run('DELETE FROM task_comment WHERE id=?', id); return true }
/** `data` is base64, because both the desktop bridge and the website send plain JSON values. */
export function addTaskFile(taskId: number, name: string, data: string) {
  taskRow(taskId); if (typeof data !== 'string' || data.length > MAX_FILE * 1.4) throw new Error('A file can be at most 5 MB')
  const buf = Buffer.from(data, 'base64'); if (!buf.length) throw new Error('The file is empty'); if (buf.length > MAX_FILE) throw new Error('A file can be at most 5 MB')
  if (Number(get('SELECT COALESCE(SUM(size),0) s FROM task_file')!.s) + buf.length > MAX_ALL_FILES) throw new Error('All files together can be at most 40 MB. Remove some first.')
  const n = String(name ?? '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(-150) || 'file'
  run('INSERT INTO task_file(task_id,name,size,data,created_at) VALUES (?,?,?,?,?)', taskId, n, buf.length, buf, nowIso()); return listTaskExtras(taskId)
}
export function getTaskFile(id: number) { const f = get('SELECT name,data FROM task_file WHERE id=?', id); if (!f) throw new Error('File not found'); return { name: f.name as string, data: Buffer.from(f.data).toString('base64') } }
export function deleteTaskFile(id: number) { run('DELETE FROM task_file WHERE id=?', id); return true }

// ---------- import ----------
/** Store tasks read from another app's file. A task with the same title, project and due date is left out, so importing twice is harmless. */
export function importTasks(list: ImportTask[]) {
  if (!Array.isArray(list) || !list.length) throw new Error('There are no tasks to import'); if (list.length > 5000) throw new Error('At most 5000 tasks at a time')
  return tx(() => {
    const st = statuses(); let added = 0
    const column = (name?: string) => !name ? undefined : (st.find(s => s.name.toLowerCase() === name.trim().toLowerCase()) ?? (isDoneName(name) ? st.find(s => s.kind === 'done') : /progress|doing|started/i.test(name) && !/not/i.test(name) ? st.find(s => s.kind === 'doing') : /wait|hold|block/i.test(name) ? st.find(s => /wait|hold|block/i.test(s.name)) : undefined))?.id
    const key = (title: string, project: string | null, due: string | null) => `${title.trim().toLowerCase()}|${(project ?? '').trim().toLowerCase()}|${due ?? ''}`
    const have = new Set(all('SELECT t.title, t.due_date, p.name project FROM task t LEFT JOIN project p ON p.id=t.project_id WHERE t.deleted_at IS NULL').map(r => key(r.title, r.project, r.due_date)))
    for (const t of [...list].reverse()) {      // new tasks go on top, so the last one goes in first
      const k = key(t.title, t.project ?? null, t.due_date ?? null); if (have.has(k)) continue; have.add(k)
      saveTask({ title: t.title, notes: t.notes, priority: t.priority, due_date: t.due_date, due_time: t.due_time, project: t.project, category: t.category, tags: t.tags, assignee: t.assignee, created_by: t.created_by, subtasks: t.subtasks, status_id: column(t.status) }); added++
    }
    run("UPDATE task SET remind_at=NULL WHERE remind_at < ?", nowIso())      // no flood of alerts for old tasks
    return { added, skipped: list.length - added }
  })
}
