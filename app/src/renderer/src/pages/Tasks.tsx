import { useEffect, useMemo, useRef, useState } from 'react'
import { BUCKETS, bucketDate, dueBucket, parseQuick } from '../../../core/tasks'
import { dragTask } from '../TimeGrid'
import { fmtDur, isoWeekday, localDate } from '../../../core/time'
import { call, cmd, fmtDate, useData } from '../hooks'
import { Dot, Empty, Icon, Modal, Pop, Tag, useToast } from '../ui'
import { EntryForm } from '../EntryForm'
import { BulkBar, Calendar, ImportTasks } from '../TaskTools'
import { errText, PRIORITIES, Status, StatusEditor, TaskForm } from '../TaskForm'

export type T = any
export interface Board { today: string; statuses: Status[]; people: string[]; tasks: T[] }
type View = 'agenda' | 'myday' | 'assigned' | 'created' | 'shared' | 'personal' | 'all'
type Group = 'status' | 'due' | 'priority' | 'project' | 'category' | 'tag' | 'assignee' | 'from'
const VIEWS: { k: View; label: string; hint: string; has: (t: T) => boolean; start: object }[] = [
  { k: 'agenda', label: 'Agenda', hint: 'Everything you have to do, by due date', has: t => !t.assignee, start: {} },
  { k: 'myday', label: 'My day', hint: 'What you picked for today. Unfinished tasks stay until you remove them', has: t => !!t.my_day, start: { my_day: true } },
  { k: 'assigned', label: 'Assigned to me', hint: 'Work you have to do, whoever asked for it', has: t => !t.assignee && !t.is_personal, start: {} },
  { k: 'created', label: 'Created by me', hint: 'Work you asked for, whoever does it', has: t => !t.created_by && !t.is_personal, start: {} },
  { k: 'shared', label: 'Shared with me', hint: 'Work somebody else asked for', has: t => !!t.created_by, start: {} },
  { k: 'personal', label: 'Personal', hint: 'Never part of your work hours or reports', has: t => !!t.is_personal, start: { is_personal: true } },
  { k: 'all', label: 'All tasks', hint: 'Work and personal together', has: () => true, start: {} }
]
const GROUPS: [Group, string][] = [['status', 'Status'], ['due', 'Due date'], ['priority', 'Priority'], ['project', 'Project'], ['category', 'Category'], ['tag', 'Tags'], ['assignee', 'Who does it'], ['from', 'Who asked']]
const SORTS = { manual: 'My order', due: 'Due date', priority: 'Priority', created: 'Newest', updated: 'Last changed' } as const
interface Col { key: string; label: string; color?: string | null; tasks: T[]; patch: ((t: T, from?: string) => object) | null; start: object }

const KEY = 'ts.tasks'; const DEF = { view: 'agenda' as View, mode: 'board' as 'board' | 'list' | 'calendar', group: 'status' as Group, sort: 'manual' as keyof typeof SORTS }
const load = (): typeof DEF => { try { const s = { ...DEF, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; return VIEWS.some(v => v.k === s.view) && GROUPS.some(g => g[0] === s.group) && s.sort in SORTS ? s : DEF } catch { return DEF } }

function columns(ts: T[], g: Group, b: Board): Col[] {
  const by = (key: string, label: string, has: (t: T) => boolean, patch: Col['patch'], start: object, color?: string | null): Col => ({ key, label, color, tasks: ts.filter(has), patch, start })
  const names = (f: 'project' | 'category' | 'assignee' | 'created_by', none: string): Col[] => {
    const uniq = [...new Set(ts.map(t => t[f]).filter(Boolean))].sort((a, z) => a.localeCompare(z)); const me = by('', none, t => !t[f], () => ({ [f]: null }), {})
    const cols = uniq.map(n => by('n' + n, n, t => t[f] === n, () => ({ [f]: n }), { [f]: n }, f === 'project' ? ts.find(t => t.project === n)?.project_color : null)); return f === 'project' || f === 'category' ? [...cols, me] : [me, ...cols]
  }
  switch (g) {
    case 'status': return b.statuses.map(s => by('' + s.id, s.name, t => t.status_id === s.id, () => ({ status_id: s.id }), { status_id: s.id }, s.color))
    case 'priority': return PRIORITIES.map(([v, l, c]) => by('' + v, l, t => t.priority === v, () => ({ priority: v }), { priority: v }, c))
    case 'due': return [...BUCKETS.map(([k, l]) => { const d = bucketDate(k, b.today); return by(k, l, t => !t.completed_at && dueBucket(t.due_date, b.today) === k, d === undefined ? null : () => ({ due_date: d }), { due_date: d ?? b.today }, k === 'late' ? 'var(--bad)' : k === 'today' ? 'var(--acc)' : null) }), by('fin', 'Finished', t => !!t.completed_at, null, {}, 'var(--ok)')]
      .filter(c => c.tasks.length || !['late', 'fin'].includes(c.key)).filter(c => c.key !== 'week' || c.tasks.length || isoWeekday(new Date(b.today + 'T12:00')) < 7)
    case 'tag': { const u = [...new Set(ts.flatMap(t => t.tags as string[]))].sort((a, z) => a.localeCompare(z)); return [...u.map(n => by('n' + n, '#' + n, t => t.tags.includes(n), (t, from) => ({ tags: [...t.tags.filter((x: string) => 'n' + x !== from), n] }), { tags: [n] })), by('', 'No tags', t => !t.tags.length, () => ({ tags: [] }), {})] }
    case 'project': return names('project', 'No project')
    case 'category': return names('category', 'No category')
    case 'assignee': return names('assignee', 'Me')
    case 'from': return names('created_by', 'Me')
  }
}
const due = (t: T) => (t.due_date ?? '9999') + (t.due_time ?? '99')
const order: Record<keyof typeof SORTS, (a: T, b: T) => number> = { manual: (a, b) => a.position - b.position, due: (a, b) => (due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : b.priority - a.priority), priority: (a, b) => b.priority - a.priority || (due(a) < due(b) ? -1 : 1), created: (a, b) => (a.created_at < b.created_at ? 1 : -1), updated: (a, b) => (a.updated_at < b.updated_at ? 1 : -1) }

/** What every card and row can do; shared by the Tasks page and the list on Today. */
function useTaskActions(statuses: Status[]) {
  const toast = useToast(); const bad = (e: any) => toast(errText(e), { kind: 'bad' })
  return {
    tick: (t: T) => call('completeTask', t.id, !t.completed_at).then(() => { if (!t.completed_at) toast(t.repeats ? 'Done. The next one is ready.' : 'Done', { kind: 'ok', undo: () => call('saveTask', { id: t.id, status_id: t.status_id }) }) }).catch(bad),
    timer: (t: T) => call(t.running_since ? 'stopEntry' : 'startTask', t.running_since ? t.running_entry : t.id).then(() => toast(t.running_since ? 'Timer stopped' : `Timer started: ${t.title}`, { kind: 'ok' })).catch(bad),
    move: (t: T, patch: object, near?: object) => call('moveTask', t.id, patch, near).catch(bad),
    plan: (t: T) => call('planTask', t.id, localDate()).then((r: any) => toast(`Planned for today at ${String(Math.floor(r.start_min / 60)).padStart(2, '0')}:${String(r.start_min % 60).padStart(2, '0')}`, { kind: 'ok', undo: () => call('deletePlan', r.id) })).catch(bad),
    myDay: (t: T) => call('saveTask', { id: t.id, my_day: !t.my_day }).catch(bad), statuses
  }
}
export type Actions = ReturnType<typeof useTaskActions>

export function Card({ t, b, act, onOpen, cols, col, line, sel, plan }: { t: T; b: Board; act: Actions; onOpen: (t: T) => void; cols?: Col[]; col?: Col; line?: boolean; sel?: { on: boolean; toggle: () => void }; plan?: boolean }) {
  const late = !t.completed_at && t.due_date && t.due_date < b.today; const over = t.estimate_min && t.spent_sec > t.estimate_min * 60; const p = PRIORITIES.find(x => x[0] === t.priority)!; const targets = cols?.filter(c => c.patch) ?? []
  return <div className={'tcard' + (line ? ' line' : '') + (t.completed_at ? ' fin' : '') + (t.running_since ? ' live' : '') + (sel?.on ? ' sel' : '')} onClick={e => { if (sel && !(e.target as HTMLElement).closest('input,button,select')) sel.toggle() }}>
    {sel ? <input type="checkbox" className="selbox" aria-label={`Select ${t.title}`} checked={sel.on} onChange={sel.toggle} /> : <input type="checkbox" aria-label={`${t.completed_at ? 'Reopen' : 'Finish'} ${t.title}`} checked={!!t.completed_at} onChange={() => act.tick(t)} />}
    <div className="tbody"><button className="rowtitle" onClick={() => (sel ? sel.toggle() : onOpen(t))}><span className="sr">Open </span>{t.title}</button>
      <div className="facts">
        {t.priority > 0 && <span style={{ color: p[2] }} title={`Priority: ${p[1]}`}><Icon name="flag" size={12} fill /> <span className={line ? '' : 'sr'}>{p[1]}</span></span>}
        {t.due_date && <span className={late ? 'late' : ''}>{t.due_date === b.today ? 'Today' : fmtDate(t.due_date)}{t.due_time && ` ${t.due_time}`}{t.repeats && <> <Icon name="repeat" size={11} /><span className="sr">repeats</span></>}</span>}
        {line && t.project && <Tag color={t.project_color}>{t.project}</Tag>}
        {line && !!t.is_personal && <span>Personal</span>}
        {line && t.sub_total > 0 && <span title="Subtasks done">{t.sub_done}/{t.sub_total} done</span>}
        {(t.spent_sec > 0 || t.estimate_min) && <span className={over ? 'late' : ''} title={over ? 'More time than estimated' : 'Time logged / estimated'}>{t.spent_sec >= 60 ? fmtDur(Math.floor(t.spent_sec / 60) * 60) + (t.estimate_min ? ' of ' : '') : ''}{t.estimate_min ? fmtDur(t.estimate_min * 60) : ''}</span>}
        {t.assignee && <span>→ {t.assignee}</span>}{t.created_by && <span>from {t.created_by}</span>}
        {line && t.files > 0 && <span title="Files"><Icon name="file" size={11} /> {t.files}</span>}{line && t.comments > 0 && <span title="Comments"><Icon name="chat" size={11} /> {t.comments}</span>}
        {line && t.tags.map((g: string) => <span key={g}>#{g}</span>)}
      </div>{!!t.estimate_min && t.spent_sec >= 60 && <div className={'tprog' + (over ? ' over' : '')}><i style={{ width: Math.min(100, (t.spent_sec / 60 / t.estimate_min) * 100) + '%' }} /></div>}</div>
    {!sel && <div className="tacts">{!line && (t.project || !!t.is_personal) && <Tag color={t.project_color}>{t.project ?? 'Personal'}</Tag>}
      {targets.length > 0 && <select className="tmove" aria-label={`Move ${t.title} to`} title="Move to another column" value={col?.key ?? ''} onChange={e => { const c = targets.find(x => x.key === e.target.value); if (c) act.move(t, c.patch!(t, col?.key)) }}>{!col?.patch && <option value={col?.key ?? ''}>{col?.label}</option>}{targets.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}</select>}
      {plan && !t.is_personal && <button className="iconbtn" aria-label={`Plan ${t.title} for today`} title="Put it on today's calendar (or drag it there)" onClick={() => act.plan(t)}><Icon name="calPlus" /></button>}
      {!t.completed_at && <button className={'iconbtn' + (t.my_day ? ' on' : '')} aria-pressed={!!t.my_day} aria-label={`My day: ${t.title}`} title={t.my_day ? 'Remove from My day' : 'Add to My day'} onClick={() => act.myDay(t)}><Icon name="sun" /></button>}
      {!t.is_personal && !t.assignee && (!t.completed_at || t.running_since) && <button className={'btn tgo' + (t.running_since ? ' stopit' : '')} aria-label={`${t.running_since ? 'Stop' : 'Start'} timer on ${t.title}`} title={t.running_since ? 'Stop timer' : 'Start timer'} onClick={() => act.timer(t)}><Icon name={t.running_since ? 'stop' : 'play'} fill size={12} /> {t.running_since ? 'Stop' : 'Start'}</button>}
    </div>}</div>
}

function Quick({ start, today }: { start: object; today: string }) {
  const [v, setV] = useState(''); const toast = useToast(); const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { const h = () => ref.current?.focus(); window.addEventListener('ts-focus-task', h); return () => window.removeEventListener('ts-focus-task', h) }, [])
  const add = async () => { if (!v.trim()) return ref.current?.focus(); const { tags, ...q } = parseQuick(v, today); if (!q.title) return toast('Add a title next to the marks', { kind: 'bad' })
    try { await call('saveTask', { ...start, ...q, tags: [...((start as any).tags ?? []), ...tags] }); setV('') } catch (e) { toast(errText(e), { kind: 'bad' }) } }
  return <form className="tquick" onSubmit={e => { e.preventDefault(); add() }}><Icon name="plus" /><input ref={ref} aria-label="Add a task" aria-describedby="tq-help" placeholder="Add a task" value={v} onChange={e => setV(e.target.value)} />
    <span id="tq-help" className="tqhelp"><code>^fri</code> due <code>!high</code> priority <code>#tag</code> <code>~2h</code> estimate <code>@Name</code> who does it</span></form>
}

export function Tasks() {
  const [s, setS0] = useState(load); const setS = (p: Partial<typeof DEF>) => setS0(o => { const n = { ...o, ...p }; localStorage.setItem(KEY, JSON.stringify(n)); return n })
  const [show, setShow] = useState<'active' | 'done' | 'trash'>('active'); const [b, reload] = useData<Board>('listTasks', show); const act = useTaskActions(b?.statuses ?? [])
  const [q, setQ] = useState(''); const [proj, setProj] = useState(''); const [tag, setTag] = useState(''); const [prio, setPrio] = useState('')
  const [open, setOpen] = useState<{ id?: number; initial?: object } | null>(null); const [log, setLog] = useState<T>(null); const [cols, setCols] = useState(false); const [imp, setImp] = useState(false)
  const [picked, setPicked] = useState<Set<number> | null>(null)      // null = not selecting
  const drag = useRef<{ t: T; from: string } | null>(null); const [over, setOver] = useState<{ col: string; id: number | null } | null>(null)
  const running = b?.tasks.some(t => t.running_since)
  useEffect(() => { if (!running) return; const i = setInterval(reload, 60_000); return () => clearInterval(i) }, [running, reload])
  const view = VIEWS.find(v => v.k === s.view)!; const agenda = s.view === 'agenda'; const group: Group = agenda ? 'due' : s.group; const mode = s.mode; const sort = agenda && s.sort === 'manual' ? 'due' : s.sort
  const shown = useMemo(() => (b?.tasks ?? []).filter(t => view.has(t) && (!proj || t.project === proj) && (!tag || t.tags.includes(tag)) && (!prio || t.priority === +prio) && (!q.trim() || `${t.title} ${t.notes ?? ''} ${t.external_ref ?? ''} ${t.tags.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))).sort(order[sort]), [b, view, proj, tag, prio, q, sort])
  if (!b) return null
  const chosen = picked && shown.filter(t => picked.has(t.id)); const flip = (id: number) => setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n })
  const list = columns(shown, group, b).filter(c => mode === 'board' || c.tasks.length); const uniq = (f: (t: T) => string[]) => [...new Set(b.tasks.flatMap(f))].sort((x, y) => x.localeCompare(y)); const filtered = !!(proj || tag || prio || q.trim())
  const start = { ...view.start, ...(proj && { project: proj }), ...(tag && { tags: [tag] }), ...(prio && { priority: +prio }) }
  /** The card the dragged one would be put in front of, by height; null = at the end. */
  const spot = (e: React.DragEvent) => { for (const el of e.currentTarget.querySelectorAll<HTMLElement>('[data-id]')) { const r = el.getBoundingClientRect(); if (+el.dataset.id! !== drag.current?.t.id && e.clientY < r.top + r.height / 2) return +el.dataset.id! } return null }
  const drop = (c: Col, e: React.DragEvent) => {
    e.preventDefault(); const d = drag.current; const before = spot(e); drag.current = null; setOver(null); if (!d || (!c.patch && d.from !== c.key)) return
    const last = c.tasks.filter(t => t.id !== d.t.id).at(-1); act.move(d.t, d.from === c.key ? {} : c.patch!(d.t, d.from), sort !== 'manual' ? undefined : before ? { before } : last ? { after: last.id } : undefined)
  }
  return <>
    <div className="pagehead"><h1>Tasks</h1><span className="sub">{view.hint}</span>
      <div className="right row"><div className="seg2" role="group" aria-label="Layout">{([['board', 'Board', 'grid'], ['list', 'List', 'list'], ['calendar', 'Calendar', 'calendar']] as const).map(([m, l, i]) => <button key={m} aria-pressed={mode === m} className={mode === m ? 'on' : ''} onClick={() => setS({ mode: m })}><Icon name={i} size={14} /> {l}</button>)}</div>
        <button className="btn pri" aria-label="New task" onClick={() => setOpen({ initial: start })}><Icon name="plus" /> <span className="tl">New task</span></button></div></div>
    <div className="tabs tviews" role="group" aria-label="Views">{VIEWS.map(v => { const n = show === 'trash' ? 0 : b.tasks.filter(t => (show === 'done' || !t.completed_at) && v.has(t)).length; return <button key={v.k} title={v.hint} aria-pressed={s.view === v.k} className={s.view === v.k ? 'on' : ''} onClick={() => setS({ view: v.k })}>{v.label}{n > 0 && <span className="cnt2">{n}</span>}</button> })}</div>
    <div className="tbar">
      {show === 'active' && <Quick start={start} today={b.today} />}
      <div className="tools"><input type="search" aria-label="Search tasks" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} />
        <Pop label="Filter" icon="filter" count={+!!proj + +!!tag + +!!prio + +(show !== 'active')}>
          <label>Project<select value={proj} onChange={e => setProj(e.target.value)}><option value="">All</option>{uniq(t => (t.project ? [t.project] : [])).map(x => <option key={x}>{x}</option>)}</select></label>
          <label>Tag<select value={tag} onChange={e => setTag(e.target.value)}><option value="">All</option>{uniq(t => t.tags).map(x => <option key={x}>{x}</option>)}</select></label>
          <label>Priority<select value={prio} onChange={e => setPrio(e.target.value)}><option value="">All</option>{PRIORITIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label>Show<select value={show} onChange={e => setShow(e.target.value as any)}><option value="active">Open + last 14 days</option><option value="done">All finished</option><option value="trash">Deleted</option></select></label>
          {(filtered || show !== 'active') && <button className="link" onClick={() => { setQ(''); setProj(''); setTag(''); setPrio(''); setShow('active') }}>Clear filters</button>}</Pop>
        <Pop label="View" icon="grid">
          {!agenda && mode !== 'calendar' && <label>Group by<select value={s.group} onChange={e => setS({ group: e.target.value as Group })}>{GROUPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
          <label>Sort by<select value={sort} onChange={e => setS({ sort: e.target.value as any })}>{Object.entries(SORTS).filter(([k]) => !agenda || k !== 'manual').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {group === 'status' && mode !== 'calendar' && <button className="btn" onClick={() => setCols(true)}><Icon name="cog" /> Columns</button>}{agenda && <span className="mute small">Agenda is always grouped by due date. Other views can be grouped by status, project and more.</span>}</Pop>
        {show !== 'trash' && <button className={'btn quiet' + (picked ? ' on' : '')} aria-pressed={!!picked} aria-label="Select tasks" title="Change many tasks at once" onClick={() => setPicked(picked ? null : new Set())}><Icon name="check" /> <span className="tl">Select</span></button>}
        <button className="btn quiet" aria-label="Import tasks" title="Bring in tasks from a CSV file" onClick={() => setImp(true)}><Icon name="file" /> <span className="tl">Import</span></button></div>
    </div>
    {chosen && show !== 'trash' && <BulkBar chosen={chosen} all={shown} b={b} onPick={ids => setPicked(new Set(ids))} onClose={() => setPicked(null)} />}
    {show === 'trash' ? (shown.length ? <div className="tlist">{shown.map(t => <div className="tcard line" key={t.id}><span className="tbody"><b>{t.title}</b></span><button className="btn" onClick={() => call('restoreTask', t.id)}><Icon name="undo" /> Restore</button></div>)}</div> : <Empty icon="trash" title="No deleted tasks" hint="Deleted tasks stay here for 30 days." />)
      : mode === 'calendar' ? <Calendar tasks={shown} b={b} act={act} sel={picked ? { has: id => picked.has(id), flip } : undefined} onOpen={t => setOpen({ id: t.id })} onNew={due_date => setOpen({ initial: { ...start, due_date } })} />
      : !shown.length && (mode === 'list' || filtered || group !== 'status') ? <div className="card"><Empty icon="check" title={filtered ? 'No task matches these filters' : 'Nothing here'} hint={filtered ? undefined : 'Add a task above, or look in another view.'} /></div>
      : <div className={mode === 'board' ? 'board' : 'tlist'}>{list.map(c => <section key={c.key} aria-label={`${c.label}, ${c.tasks.length} tasks`} className={(mode === 'board' ? 'bcol' : 'lsec') + (over?.col === c.key ? ' over' : '')} style={{ ['--k' as any]: c.color || 'var(--ctl)' }}
        onDragOver={e => { if (drag.current && (c.patch || drag.current.from === c.key)) { e.preventDefault(); const id = spot(e); if (over?.col !== c.key || over.id !== id) setOver({ col: c.key, id }) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }} onDrop={e => drop(c, e)}>
        <h2><Dot color={c.color} /> <span className="qsn">{c.label}</span> <span className="cnt2">{c.tasks.length}</span>{show === 'active' && c.key !== 'fin' && c.key !== 'late' && <button className="iconbtn right" aria-label={`New task in ${c.label}`} title={`New task in ${c.label}`} onClick={() => setOpen({ initial: { ...start, ...c.start } })}><Icon name="plus" /></button>}</h2>
        <div className="bcards">{c.tasks.map(t => <div key={t.id} data-id={t.id} draggable={!picked} className={over?.col === c.key && over.id === t.id && sort === 'manual' ? 'before' : ''} onDragStart={e => { drag.current = { t, from: c.key }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.title) }} onDragEnd={() => { drag.current = null; setOver(null) }}>
          <Card t={t} b={b} act={act} cols={list} col={c} line={mode === 'list'} sel={picked ? { on: picked.has(t.id), toggle: () => flip(t.id) } : undefined} onOpen={x => setOpen({ id: x.id })} /></div>)}
          {!c.tasks.length && <p className="mute small bempty">{c.patch ? 'Drop a task here' : 'Nothing here'}</p>}</div></section>)}</div>}
    {open && <Modal title={open.id ? 'Task' : 'New task'} onClose={() => setOpen(null)} width={680}><TaskForm id={open.id} initial={open.initial} statuses={b.statuses} people={b.people} onDone={() => { setOpen(null); reload() }} onLog={t => { setOpen(null); setLog(t) }} /></Modal>}
    {log && <Modal title="Log time on this task" onClose={() => setLog(null)}><EntryForm initial={{ title: log.title, project: log.project, category: log.category, external_ref: log.external_ref, tags: log.tags.join(', '), task_id: log.id }} allowTimer={false} onDone={() => { setLog(null); reload() }} /></Modal>}
    {imp && <Modal title="Import tasks" onClose={() => setImp(false)} width={820}><ImportTasks b={b} onDone={() => { setImp(false); reload() }} /></Modal>}
    {cols && <StatusEditor statuses={b.statuses} onClose={() => { setCols(false); reload() }} />}
  </>
}

/** On Today: what is late, due today or picked for today. */
export function TodayTasks() {
  const [b, reload] = useData<Board>('listTasks'); const act = useTaskActions(b?.statuses ?? []); const [open, setOpen] = useState<number | null>(null)
  if (!b?.tasks.some(t => !t.completed_at)) return null
  const l = b.tasks.filter(t => !t.completed_at && !t.assignee && (t.my_day || t.running_since || (t.due_date && t.due_date <= b.today))).sort((x, y) => +!!y.running_since - +!!x.running_since || order.due(x, y))
  return <section className="block"><div className="bhead"><h2>To do today</h2>{l.length > 0 && <span className="cnt2">{l.length}</span>}<button className="link right" onClick={() => cmd('goto', 'tasks')}>All tasks</button></div>
    {l.length ? <div className="tlist inner">{l.slice(0, 6).map(t => <div key={t.id} draggable={!t.is_personal} onDragStart={e => dragTask(e, t)}><Card t={t} b={b} act={act} line plan onOpen={x => setOpen(x.id)} /></div>)}{l.length > 6 && <button className="link" onClick={() => cmd('goto', 'tasks')}>{l.length - 6} more…</button>}</div>
      : <p className="mute small" style={{ margin: '6px 0 0' }}>Nothing is due today. Pick tasks for today with the sun button on the Tasks page.</p>}
    {open && <Modal title="Task" onClose={() => setOpen(null)} width={680}><TaskForm id={open} statuses={b.statuses} people={b.people} onDone={() => { setOpen(null); reload() }} /></Modal>}</section>
}
