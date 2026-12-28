import { useState } from 'react'
import { EntryForm } from '../EntryForm'
import { useData, ymd, h1, hm, fmtDate, openDay } from '../hooks'
import { Dot, Empty, Icon, Modal } from '../ui'

const mondayOf = (d: Date) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return ymd(x) }
const shift = (s: string, days: number) => { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() + days); return ymd(d) }
const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Projects x days grid (like Toggl's timesheet view). Click a cell to add time for that project and day. */
export function Week() {
  const [start, setStart] = useState(mondayOf(new Date()))
  const [g, reload] = useData<any>('weekGrid', start)
  const [add, setAdd] = useState<{ project: string | null; date: string } | null>(null)
  if (!g) return null
  const today = ymd(); const workdays = g.workdays.filter(Boolean).length
  const isThisWeek = start === mondayOf(new Date())
  return (<>
    <div className="pagehead"><h1>{isThisWeek ? 'This week' : 'Week'}<span className="sub">{fmtDate(g.dates[0])} – {fmtDate(g.dates[6])}</span></h1>
      <div className="right row">
        <button className="iconbtn" aria-label="Previous week" onClick={() => setStart(shift(start, -7))}><Icon name="chevL" /></button>
        <button className="btn" disabled={isThisWeek} onClick={() => setStart(mondayOf(new Date()))}>This week</button>
        <button className="iconbtn" aria-label="Next week" onClick={() => setStart(shift(start, 7))}><Icon name="chevR" /></button></div></div>
    <div className="stats">
      <div className="stat"><span>Week total</span><b>{hm(g.grandTotal)}</b><small>target {hm(g.targetMin * workdays)}</small></div>
      <div className="stat"><span>Daily average</span><b>{hm(g.grandTotal / Math.max(1, g.dayTotals.filter((x: number) => x > 0).length))}</b><small>on days with time logged</small></div>
      <div className="stat"><span>Projects</span><b>{g.rows.length}</b></div></div>
    <div className="wkbox">
      <table className="wk"><thead><tr><th>Project</th>
        {g.dates.map((d: string, i: number) => <th key={d} className={(d === today ? 'today ' : '') + (g.workdays[i] ? '' : 'off')}><button className="link hdr" onClick={() => openDay(d)} title={`${fmtDate(d)} hour by hour`}>{DAY[i]}<div className="small mute" style={{ fontWeight: 400 }}>{d.slice(8)}</div></button></th>)}
        <th>Total</th></tr></thead>
        <tbody>{g.rows.map((r: any) => <tr key={r.project}>
          <td><Dot color={r.color} /> {r.project}</td>
          {r.cells.map((m: number, i: number) => <td key={i} className={'cell ' + (g.dates[i] === today ? 'today ' : '') + (g.workdays[i] ? '' : 'off')} tabIndex={0}
            onClick={() => setAdd({ project: r.project === '(none)' ? null : r.project, date: g.dates[i] })}
            onKeyDown={e => e.key === 'Enter' && setAdd({ project: r.project === '(none)' ? null : r.project, date: g.dates[i] })} title={`Add time, ${r.project}, ${g.dates[i]}`} style={m ? { ['--c' as any]: r.color || 'var(--mute)', ['--a' as any]: Math.round(10 + Math.min(1, m / 360) * 34) + '%' } : undefined}>
            {m ? <span className="wcell">{h1(m)}</span> : <span className="plus"><Icon name="plus" size={13} /></span>}</td>)}
          <td><b>{h1(r.total)}</b></td></tr>)}
          {!g.rows.length && <tr><td colSpan={9}><Empty icon="grid" title="Nothing logged this week" hint="Log from Today, or click ‘+ Add time’ below." /></td></tr>}</tbody>
        <tfoot><tr><td>Daily total (h)</td>
          {g.dayTotals.map((m: number, i: number) => <td key={i} className={g.dates[i] === today ? 'today' : ''}
            style={{ color: g.workdays[i] && m >= g.targetMin ? 'var(--ok)' : undefined }}>{m ? h1(m) : '–'}</td>)}
          <td>{h1(g.grandTotal) || '–'}</td></tr></tfoot></table></div>
    <div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={() => setAdd({ project: null, date: today >= g.dates[0] && today <= g.dates[6] ? today : g.dates[0] })}><Icon name="plus" /> Add time</button>
      <span className="mute small">Hours per project and day. Click a cell to add time, a day to open it.</span></div>
    {add && <Modal title={`Add time · ${fmtDate(add.date)}`} onClose={() => setAdd(null)}>
      <EntryForm initial={{ project: add.project, local_date: add.date }} allowTimer={false} onDone={() => { setAdd(null); reload() }} /></Modal>}
  </>)
}
