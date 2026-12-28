import { Fragment, useEffect, useState } from 'react'
import { addDays } from '../../../core/tasks'
import { weekStart } from '../../../core/time'
import { EntryForm } from '../EntryForm'
import { EntryRow } from '../EntryRow'
import { call, fmtDate, h1, hm, hms, openDay, useData, ymd } from '../hooks'
import { DateInput } from '../pickers'
import { errText } from '../TaskForm'
import { TimeGrid } from '../TimeGrid'
import { Dot, Empty, Icon, Modal, useToast } from '../ui'

const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], KEY = 'ts.week'

/** One week: as a table of projects and days, or as a calendar. */
export function Week() {
  const [start, setStart] = useState(weekStart(ymd())); const [mode, setMode0] = useState(() => (localStorage.getItem(KEY) === 'calendar' ? 'calendar' : 'table')); const setMode = (m: string) => { localStorage.setItem(KEY, m); setMode0(m) }
  const [g, reload] = useData<any>('weekGrid', start); const [cell, setCell] = useState<{ project: string | null; date: string } | null>(null); const [copy, setCopy] = useState(false); const [open, setOpen] = useState<Set<string>>(new Set())
  if (!g) return null
  const today = ymd(), thisWeek = weekStart(today), workdays = g.workdays.filter(Boolean).length, target = g.targetMin * workdays, part = Math.min(100, (g.grandTotal / Math.max(1, target)) * 100); const flip = (p: string) => setOpen(o => { const n = new Set(o); n.has(p) ? n.delete(p) : n.add(p); return n })
  const box = (m: number, i: number, project: string, color: string | null, sub?: string) => <td key={i} className={'cell ' + (g.dates[i] === today ? 'today ' : '') + (g.workdays[i] ? '' : 'off')}>
    <button title={`${sub ?? project}, ${fmtDate(g.dates[i])}: ${m ? hm(m) : 'add time'}`} aria-label={`${sub ?? project}, ${fmtDate(g.dates[i])}: ${m ? hm(m) : 'nothing, add time'}`} onClick={() => setCell({ project: project === '(none)' ? null : project, date: g.dates[i] })} className={m ? 'wcell' : 'plus'} style={m ? { ['--c' as any]: color || 'var(--ctl)', ['--a' as any]: Math.round(sub ? 8 : 10 + Math.min(1, m / 360) * 34) + '%' } : undefined}>{m ? h1(m) || '<0.1' : <Icon name="plus" size={13} />}</button></td>
  return <>
    <div className="pagehead"><h1>{start === thisWeek ? 'This week' : 'Week'}<span className="sub">{fmtDate(g.dates[0])} – {fmtDate(g.dates[6])}</span></h1>
      <div className="right row"><div className="seg2" role="group" aria-label="Layout">{([['table', 'Table', 'table'], ['calendar', 'Calendar', 'calendar']] as const).map(([m, l, i]) => <button key={m} aria-pressed={mode === m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}><Icon name={i} size={14} /> {l}</button>)}</div>
        <div className="stepper"><button className="iconbtn" aria-label="Previous week" onClick={() => setStart(addDays(start, -7))}><Icon name="chevL" /></button><DateInput label="Week of" dots value={start} text={start === thisWeek ? 'This week' : `Week of ${fmtDate(start).replace(/^\w+,? /, '')}`} onChange={d => setStart(weekStart(d))} /><button className="iconbtn" aria-label="Next week" onClick={() => setStart(addDays(start, 7))}><Icon name="chevR" /></button></div></div></div>
    <div className="stats wstats">
      <div className="stat"><span>Logged</span><b>{hm(g.grandTotal)}</b><div className="bar"><i style={{ width: part + '%' }} /></div><small>of {hm(target)}</small></div>
      <div className="stat"><span>{g.grandTotal >= target ? 'Over target' : 'To go'}</span><b>{hms(Math.abs(target - g.grandTotal))}</b><small>{workdays} workdays of {hm(g.targetMin)}</small></div>
      <div className="stat"><span>Daily average</span><b>{hm(g.grandTotal / Math.max(1, g.dayTotals.filter((x: number) => x > 0).length))}</b><small>on days with time logged</small></div>
      <div className="stat"><span>Most time on</span><b className="trunc">{g.rows[0]?.project.replace('(none)', 'No project') ?? '–'}</b><small>{g.rows[0] ? `${hm(g.rows[0].total)}, ${Math.round((g.rows[0].total / g.grandTotal) * 100)}%` : ''}</small></div></div>
    {mode === 'calendar' ? <TimeGrid from={start} days={7} onChanged={reload} /> : <div className="wkbox"><table className="wk"><thead><tr><th>Project</th>
      {g.dates.map((d: string, i: number) => <th key={d} className={(d === today ? 'today ' : '') + (g.workdays[i] ? '' : 'off')}><button className="link hdr" onClick={() => openDay(d)} title={`${fmtDate(d)} hour by hour`}>{DAY[i]}<div className="small mute">{+d.slice(8)}</div></button></th>)}<th>Total</th></tr></thead>
      <tbody>{g.rows.map((r: any) => <Fragment key={r.project}><tr><td><button className="wproj" aria-expanded={open.has(r.project)} title="Show the work inside" onClick={() => flip(r.project)}><Icon name={open.has(r.project) ? 'chevD' : 'chevR'} size={14} /><Dot color={r.color} /> <span className="trunc">{r.project === '(none)' ? 'No project' : r.project}</span></button></td>{r.cells.map((m: number, i: number) => box(m, i, r.project, r.color))}<td><b>{h1(r.total)}</b></td></tr>
        {open.has(r.project) && r.work.map((w: any) => <tr key={w.title} className="wsub"><td title={w.title}>{w.title}</td>{w.cells.map((m: number, i: number) => (m ? box(m, i, r.project, r.color, w.title) : <td key={i} />))}<td>{h1(w.total) || '<0.1'}</td></tr>)}</Fragment>)}
        {!g.rows.length && <tr><td colSpan={9}><Empty icon="table" title="Nothing logged this week" hint="Add time below, or copy what you did last week." /></td></tr>}</tbody>
      <tfoot><tr><td>Total (hours)</td>{g.dayTotals.map((m: number, i: number) => <td key={i} className={g.dates[i] === today ? 'today' : ''}><span className={g.workdays[i] && m >= g.targetMin ? 'good' : ''}>{m ? h1(m) : '–'}</span>{g.workdays[i] && g.dates[i] <= today && <div className="bar" title={`${hm(m)} of ${hm(g.targetMin)}`}><i style={{ width: Math.min(100, (m / g.targetMin) * 100) + '%', background: m >= g.targetMin ? 'var(--ok)' : undefined }} /></div>}</td>)}<td>{h1(g.grandTotal) || '–'}</td></tr></tfoot></table></div>}
    <div className="row"><button className="btn pri" onClick={() => setCell({ project: null, date: today >= g.dates[0] && today <= g.dates[6] ? today : g.dates[0] })}><Icon name="plus" /> Add time</button>
      <button className="btn" onClick={() => setCopy(true)}><Icon name="copy" /> Copy the week before</button>
      <button className="btn" disabled={!g.grandTotal} onClick={async () => window.ts.saveText(`week-${g.dates[0]}.csv`, await call('entriesCsv', g.dates[0], g.dates[6]))}><Icon name="download" /> CSV</button></div>
    {cell && <CellModal {...cell} onClose={() => { setCell(null); reload() }} />}{copy && <CopyWeek to={start} onClose={() => setCopy(false)} onDone={() => { setCopy(false); reload() }} />}
  </>
}

/** What is behind one number in the table: its entries, and a form to add another. */
function CellModal({ project, date, onClose }: { project: string | null; date: string; onClose: () => void }) {
  const [day, reload] = useData<any>('day', date); const [edit, setEdit] = useState<any>(null); const [add, setAdd] = useState(false)
  const rows = (day?.entries ?? []).filter((e: any) => !e.is_background && (e.project ?? null) === project); if (!day) return null
  if (edit) return <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); reload() }} /></Modal>
  if (add || !rows.length) return <Modal title={`Add time, ${fmtDate(date)}`} onClose={onClose}><EntryForm initial={{ project, local_date: date }} allowTimer={false} onDone={onClose} /></Modal>
  return <Modal title={`${project ?? 'No project'}, ${fmtDate(date)}`} onClose={onClose}><div className="entries">{rows.map((e: any) => <EntryRow key={e.id} e={e} onEdit={setEdit} onChanged={reload} />)}</div>
    <div className="row foot"><button className="btn pri" onClick={() => setAdd(true)}><Icon name="plus" /> Add time</button><button className="btn" onClick={() => { onClose(); openDay(date) }}><Icon name="day" /> Open the day</button></div></Modal>
}

/** Repeat last week's work. As a plan by default: hours that were not worked should not be logged by accident. */
function CopyWeek({ to, onClose, onDone }: { to: string; onClose: () => void; onDone: () => void }) {
  const [src, setSrc] = useState(addDays(to, -7)); const [rows] = useData<any[]>('listWeekWork', src); const [on, setOn] = useState<Set<number>>(new Set()); const [as, setAs] = useState<'plan' | 'log'>('plan'); const [err, setErr] = useState(''); const toast = useToast()
  useEffect(() => { setOn(new Set(rows?.map(r => r.id))) }, [rows]); const groups = new Map<string, any[]>(); for (const r of rows ?? []) { const k = `${r.title.toLowerCase()}|${r.project ?? ''}`; groups.set(k, [...(groups.get(k) ?? []), r]) }
  const flip = (ids: number[], v: boolean) => setOn(o => { const n = new Set(o); ids.forEach(i => (v ? n.add(i) : n.delete(i))); return n }); const go = () => call('copyWeek', [...on], to, as).then((r: any) => { toast(`${r.added} copied${r.skipped ? `, ${r.skipped} left out (${as === 'log' ? 'still ahead, or already there' : 'already planned'})` : ''}`, { kind: 'ok' }); onDone() }).catch(e => setErr(errText(e)))
  return <Modal title="Copy a week" onClose={onClose} width={640}>
    <div className="row"><span>From the week of</span><DateInput label="From the week of" dots value={src} onChange={d => setSrc(weekStart(d))} /><Icon name="right" /><b>{fmtDate(to)} – {fmtDate(addDays(to, 6))}</b></div>
    <div className="choice" role="radiogroup" aria-label="Copy as">{([['plan', 'As a plan', 'Time set aside on the same weekdays. Counts only when you do it.', 'calPlus'], ['log', 'As logged time', 'For work that really was the same. Days still ahead are left out.', 'clock']] as const).map(([k, l, d, i]) => <button key={k} role="radio" aria-checked={as === k} className={as === k ? 'on' : ''} onClick={() => setAs(k)}><Icon name={i} size={18} /><span><b>{l}</b><small>{d}</small></span></button>)}</div>
    {!rows ? null : !rows.length ? <Empty icon="table" title="Nothing was logged in that week" /> : <div className="clist">{[...groups.values()].map(l => { const ids = l.map(x => x.id), n = ids.filter(i => on.has(i)).length; return <div key={ids[0]} className="cline"><label className="inline"><input type="checkbox" checked={n === ids.length} ref={e => { if (e) e.indeterminate = n > 0 && n < ids.length }} onChange={e => flip(ids, e.target.checked)} /><Dot color={l[0].color} /> <span>{l[0].title}</span></label>
      <span className="cdays">{l.map(x => <button key={x.id} className={'chip' + (on.has(x.id) ? ' on' : '')} aria-pressed={on.has(x.id)} title={fmtDate(x.local_date)} onClick={() => flip([x.id], !on.has(x.id))}>{DAY[(new Date(x.local_date + 'T12:00').getDay() + 6) % 7]} {hms(x.seconds / 60)}</button>)}</span></div> })}</div>}
    {err && <div role="alert" className="ferr">{err}</div>}<div className="row foot"><button className="btn pri" disabled={!on.size} onClick={go}><Icon name="copy" /> Copy {on.size}</button><button className="btn" onClick={onClose}>Cancel</button></div></Modal>
}
