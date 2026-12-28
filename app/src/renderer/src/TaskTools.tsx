import { useMemo, useRef, useState } from 'react'
import { addDays } from '../../core/tasks'
import { DateOrder, Field, FIELDS, guessMapping, guessOrder, Mapping, parseCsv, toTasks } from '../../core/taskCsv'
import { weekStart } from '../../core/time'
import { call, fmtDate, useData } from './hooks'
import { Icon, useToast } from './ui'
import { errText, PRIORITIES } from './TaskForm'
import { Actions, Board, Card, T } from './pages/Tasks'

/** Change several selected tasks in one go. */
export function BulkBar({ chosen, all, b, onPick, onClose }: { chosen: T[]; all: T[]; b: Board; onPick: (ids: number[]) => void; onClose: () => void }) {
  const toast = useToast(); const [lists] = useData<any>('lists'); const ids = chosen.map(t => t.id); const n = ids.length; const what = `${n} task${n === 1 ? '' : 's'}`
  const [tag, setTag] = useState(''); const [who, setWho] = useState('')
  const go = (patch: object, tags?: string[]) => call('saveTasks', ids, patch, tags ?? []).then(() => toast(`${what} changed`, { kind: 'ok' })).catch(e => toast(errText(e), { kind: 'bad' }))
  const menu = (label: string, opts: [string, string][], run: (v: string) => void) => <select aria-label={`${label} for the selected tasks`} disabled={!n} value="" onChange={e => run(e.target.value)}><option value="" disabled>{label}…</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  return <div className="bulk" role="region" aria-label="Change selected tasks"><b aria-live="polite">{n} selected</b>
    <button className="link" onClick={() => onPick(n === all.length ? [] : all.map(t => t.id))}>{n === all.length && n > 0 ? 'Select none' : `Select all ${all.length}`}</button>
    {menu('Status', b.statuses.map(s => ['' + s.id, s.name]), v => go({ status_id: +v }))}
    {menu('Priority', PRIORITIES.map(([v, l]) => ['' + v, l]), v => go({ priority: +v }))}
    {menu('Project', [...(lists?.projects ?? []).map((p: any) => ['=' + p.name, p.name] as [string, string]), ['-', 'No project']], v => go({ project: v === '-' ? null : v.slice(1) }))}
    {menu('Due date', [['0', 'Today'], ['1', 'Tomorrow'], ['7', 'In a week'], ['-', 'No due date']], v => go({ due_date: v === '-' ? null : addDays(b.today, +v), ...(v === '-' && { repeats: null }) }))}
    {menu('My day', [['1', 'Add'], ['0', 'Remove']], v => go({ my_day: v === '1' }))}
    <form onSubmit={e => { e.preventDefault(); if (tag.trim() && n) go({}, tag.split(',')).then(() => setTag('')) }}><input aria-label="Add a tag to the selected tasks" placeholder="Add tag" value={tag} disabled={!n} onChange={e => setTag(e.target.value)} /></form>
    <form onSubmit={e => { e.preventDefault(); if (who.trim() && n) go({ assignee: /^me$/i.test(who.trim()) ? null : who }).then(() => setWho('')) }}><input aria-label="Who does the selected tasks" placeholder="Give to (or Me)" value={who} disabled={!n} onChange={e => setWho(e.target.value)} /></form>
    <button className="btn bad" disabled={!n} onClick={() => call('deleteTasks', ids).then(() => { toast(`${what} deleted`, { undo: () => call('restoreTasks', ids) }); onPick([]) }).catch(e => toast(errText(e), { kind: 'bad' }))}><Icon name="trash" /> Delete</button>
    <button className="btn" onClick={onClose}>Finish</button></div>
}

/** A month of due dates. Drag a task to another day to move it; the chosen day is listed in full below. */
export function Calendar({ tasks, b, act, sel, onOpen, onNew }: { tasks: T[]; b: Board; act: Actions; sel?: { has: (id: number) => boolean; flip: (id: number) => void }; onOpen: (t: T) => void; onNew: (date: string) => void }) {
  const [month, setMonth] = useState(b.today.slice(0, 7)); const [day, setDay] = useState(b.today); const drag = useRef<T>(null); const [over, setOver] = useState('')
  const first = weekStart(month + '-01'); const last = addDays(shift(month, 1) + '-01', -1); const days: string[] = []; for (let d = first; d <= last || days.length % 7; d = addDays(d, 1)) days.push(d)
  const by = useMemo(() => { const m = new Map<string, T[]>(); for (const t of tasks) if (t.due_date) m.set(t.due_date, [...(m.get(t.due_date) ?? []), t]); return m }, [tasks]); const none = tasks.filter(t => !t.due_date && !t.completed_at)
  const go = (m: string) => { setMonth(m); setDay(m === b.today.slice(0, 7) ? b.today : m + '-01') }
  const dropAt = (key: string, due_date: string | null) => ({ onDragOver: (e: React.DragEvent) => { if (drag.current) { e.preventDefault(); setOver(key) } }, onDragLeave: () => setOver(''), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(''); const t = drag.current; drag.current = null; if (t && t.due_date !== due_date) act.move(t, { due_date }) } })
  const dragging = (t: T) => ({ draggable: !sel, onDragStart: (e: React.DragEvent) => { drag.current = t; e.dataTransfer.effectAllowed = 'move' as const; e.dataTransfer.setData('text/plain', t.title) }, onDragEnd: () => { drag.current = null; setOver('') } })
  const list = (ts: T[]) => <div className="tlist inner">{ts.map(t => <div key={t.id} {...dragging(t)}><Card t={t} b={b} act={act} line onOpen={onOpen} sel={sel && { on: sel.has(t.id), toggle: () => sel.flip(t.id) }} /></div>)}</div>
  return <div className="cal"><div className="row"><h2>{new Date(month + '-15T12:00').toLocaleDateString([], { month: 'long', year: 'numeric' })}</h2>
    <span className="row right"><button className="iconbtn" aria-label="Previous month" onClick={() => go(shift(month, -1))}><Icon name="chevL" /></button><button className="btn" onClick={() => go(b.today.slice(0, 7))}>Today</button><button className="iconbtn" aria-label="Next month" onClick={() => go(shift(month, 1))}><Icon name="chevR" /></button></span></div>
    <div className="calgrid">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <div key={d} className="calhead">{d}</div>)}
      {days.map(d => { const ts = by.get(d) ?? []; const open = ts.filter(t => !t.completed_at).length; return <div key={d} data-day={d} {...dropAt(d, d)} className={'calday' + (d.slice(0, 7) !== month ? ' out' : '') + (d === b.today ? ' now' : '') + (d === day ? ' on' : '') + (over === d ? ' over' : '')} onClick={() => setDay(d)} onDoubleClick={() => onNew(d)}>
        <button className="calnum" aria-pressed={d === day} aria-label={`${fmtDate(d)}, ${ts.length} task${ts.length === 1 ? '' : 's'}`} onClick={() => setDay(d)}>{+d.slice(8)}</button>
        {ts.slice(0, ts.length > 3 ? 2 : 3).map(t => <button key={t.id} className={'calt' + (t.completed_at ? ' fin' : d < b.today ? ' late' : '')} style={{ ['--p' as any]: t.priority ? PRIORITIES.find(p => p[0] === t.priority)![2] : t.project_color || 'var(--mute)' }} title={t.title} {...dragging(t)} onClick={e => { e.stopPropagation(); if (sel) sel.flip(t.id); else onOpen(t) }}>{sel?.has(t.id) && '✓ '}{t.title}</button>)}
        {ts.length > 3 && <span className="calmore mute small">+{ts.length - 2} more</span>}{ts.length > 0 && <span className={'caldot' + (open ? '' : ' fin')} aria-hidden="true">{ts.length}</span>}</div> })}</div>
    <section className="card" aria-label="Chosen day"><div className="row"><b>{fmtDate(day)}</b><button className="btn right" onClick={() => onNew(day)}><Icon name="plus" /> Task on this day</button></div>{by.get(day)?.length ? list(by.get(day)!) : <p className="mute small">No tasks are due on this day.</p>}</section>
    {(none.length > 0 || over === 'none') && <section className={'card' + (over === 'none' ? ' over' : '')} aria-label="No due date" {...dropAt('none', null)}><b>No due date ({none.length})</b> <span className="mute small kbdhint">Drag one onto a day to plan it.</span>{list(none)}</section>}</div>
}
const shift = (m: string, n: number) => { const [y, x] = m.split('-').map(Number); const d = new Date(y, x - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

/** Bring in a CSV from Zoho ToDo or another app: choose, check the preview, import. */
export function ImportTasks({ b, onDone }: { b: Board; onDone: () => void }) {
  const toast = useToast(); const [rows, setRows] = useState<string[][] | null>(null); const [map, setMap] = useState<Mapping>({}); const [order, setOrder] = useState<DateOrder>('dmy'); const [sure, setSure] = useState(true); const [me, setMe] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const datesOf = (r: string[][], m: Mapping) => (m.due_date === undefined ? [] : r.slice(1).map(x => x[m.due_date!] ?? ''))
  const setMapping = (m: Mapping, r = rows!) => { setMap(m); const o = guessOrder(datesOf(r, m)); setSure(!!o || !datesOf(r, m).some(d => /^\s*\d{1,2}[/.-]\d{1,2}[/.-]/.test(d))); if (o) setOrder(o) }
  const load = async (f?: File) => { setErr(''); if (!f) return; if (/\.xlsx?$/i.test(f.name)) return setErr('This is an Excel file. Open it, choose Save as, and pick CSV UTF-8.')
    const r = parseCsv(await f.text()); if (r.length < 2 || r[0].length < 1) return setErr('No tasks were found in this file.'); if (r.length > 5001) return setErr('At most 5000 tasks at a time. Split the file.'); setRows(r); setMapping(guessMapping(r[0]), r) }
  const res = useMemo(() => (rows ? toTasks(rows.slice(1), map, order, me) : null), [rows, map, order, me])
  if (!rows || !res) return <div><p>Choose the CSV file you exported from Zoho ToDo or another task app. Nothing is stored until you have seen the preview.</p>
    <p className="mute small">In Zoho ToDo: open a view, More options, Export. Zoho sends the file by email. It exports up to 200 tasks at a time; you can import several files one after another.</p>
    <label>Task file (CSV)<input type="file" accept=".csv,.txt,.tsv,.xlsx,.xls" onChange={e => load(e.target.files?.[0])} /></label>{err && <div role="alert" className="ferr">{err}</div>}</div>
  const names = [...new Set(rows.slice(1).flatMap(r => [map.assignee, map.created_by].map(i => (i === undefined ? '' : r[i] ?? ''))).filter(Boolean))].sort(); const subs = res.tasks.reduce((n, t) => n + t.subtasks.length, 0)
  const go = async () => { setBusy(true); try { const r = await call('importTasks', res.tasks); toast(`${r.added} task${r.added === 1 ? '' : 's'} imported${r.skipped ? `, ${r.skipped} already here` : ''}`, { kind: 'ok' }); onDone() } catch (e) { setErr(errText(e)); setBusy(false) } }
  return <div><p>Check which column holds what. The guess below comes from the column names.</p>
    <div className="grid">{(Object.keys(FIELDS) as Field[]).map(f => <label key={f}>{FIELDS[f]}<select value={map[f] ?? ''} onChange={e => setMapping({ ...map, [f]: e.target.value === '' ? undefined : +e.target.value })}><option value="">Not in the file</option>{rows[0].map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</select></label>)}
      {names.length > 0 && <label>Which name is you?<select value={me} onChange={e => setMe(e.target.value)}><option value="">None of them</option>{names.map(n => <option key={n}>{n}</option>)}</select></label>}
      {map.due_date !== undefined && <label>Dates are written<select value={order} onChange={e => { setOrder(e.target.value as DateOrder); setSure(true) }}><option value="dmy">day first: 28/12/2026</option><option value="mdy">month first: 12/28/2026</option></select></label>}</div>
    {!sure && <div className="banner"><Icon name="alert" /><span>The file does not show whether the day or the month comes first. Please check the dates in the preview.</span></div>}
    {res.badDates > 0 && <div className="banner"><Icon name="alert" /><span>{res.badDates} due date{res.badDates > 1 ? 's' : ''} could not be read. Those tasks come in without a date.</span></div>}
    <h3>Preview: {res.tasks.length} task{res.tasks.length === 1 ? '' : 's'}{subs > 0 && `, ${subs} subtasks`}</h3>
    <div className="impprev"><table><thead><tr><th>Task</th><th>Status</th><th>Priority</th><th>Due</th><th>Project</th><th>Who does it</th><th>Who asked</th></tr></thead><tbody>{res.tasks.slice(0, 8).map((t, i) => <tr key={i}><td>{t.title}{t.subtasks.length > 0 && <span className="mute"> +{t.subtasks.length} subtasks</span>}</td><td>{t.status ?? b.statuses[0].name}</td><td>{PRIORITIES.find(p => p[0] === (t.priority ?? 0))![1]}</td><td>{t.due_date ? `${fmtDate(t.due_date)} ${t.due_date.slice(0, 4)}` : '–'}</td><td>{t.project ?? '–'}</td><td>{t.assignee ?? 'Me'}</td><td>{t.created_by ?? 'Me'}</td></tr>)}</tbody></table></div>
    {err && <div role="alert" className="ferr">{err}</div>}
    <div className="row" style={{ marginTop: 12 }}><button className="btn pri" disabled={busy || !res.tasks.length} onClick={go}>{busy ? 'Importing…' : `Import ${res.tasks.length} tasks`}</button><button className="btn" onClick={() => setRows(null)}>Other file</button></div></div>
}
