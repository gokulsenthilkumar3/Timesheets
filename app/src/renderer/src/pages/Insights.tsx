import { useState } from 'react'
import { useData, daysAgo, ymd, hm, hrs, pct } from '../hooks'

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const tod = (m: number | null) => m == null ? '–' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`

function Bars({ title, rows }: { title: string; rows: { name: string; minutes: number }[] }) {
  const max = Math.max(1, ...rows.map(r => r.minutes))
  return <div className="card"><h3 style={{ marginTop: 0 }}>{title}</h3>
    {rows.map(r => <div key={r.name} style={{ marginBottom: 6 }}><div className="row"><span>{r.name}</span><span className="right mute">{hrs(r.minutes)}</span></div><div className="bar"><i style={{ width: (r.minutes / max) * 100 + '%' }} /></div></div>)}
    {!rows.length && <span className="mute">No data</span>}</div>
}

export function Insights() {
  const [range, setRange] = useState(30)
  const from = range === 0 ? ymd(new Date(new Date().getFullYear(), 0, 1)) : daysAgo(range)
  const [r] = useData<any>('insights', from, ymd())
  if (!r) return null
  const maxWd = Math.max(1, ...r.byWeekday.map((w: any) => w.avgMin ?? 0))
  const dv = r.deltaVsTargetMin
  return (<>
    <div className="row" style={{ marginBottom: 14 }}><h2 style={{ margin: 0 }}>Insights</h2>
      <select className="right" value={range} onChange={e => setRange(+e.target.value)}>
        <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last year</option><option value={0}>Year to date</option></select></div>
    <div className="tiles">
      <div className="tile"><span>Avg present / day</span><b>{hm(r.avgPresentPerDayMin)}</b><span>{r.daysClosed} closed days</span></div>
      <div className="tile"><span>Avg present / week</span><b>{hm(r.avgPresentPerWeekMin)}</b></div>
      <div className="tile"><span>vs target ({hm(r.targetMin)}/day)</span><b style={{ color: dv == null ? undefined : dv >= 0 ? 'var(--warn)' : 'var(--ok)' }}>{dv == null ? '–' : (dv >= 0 ? '+' : '−') + hm(dv)}</b><span>{dv != null && dv >= 0 ? 'over' : 'under'} in total</span></div>
      <div className="tile"><span>Coverage</span><b>{pct(r.coverage)}</b><span>{hm(r.totalLoggedMin)} logged</span></div>
      <div className="tile"><span>Typical day</span><b>{tod(r.medianStartMin)}–{tod(r.medianEndMin)}</b><span>median in / out</span></div>
    </div>
    <div className="card"><h3 style={{ marginTop: 0 }}>Average present hours by weekday</h3>
      <div className="row" style={{ alignItems: 'flex-end', height: 120, gap: 14 }}>{r.byWeekday.map((w: any) => <div key={w.weekday} style={{ flex: 1, textAlign: 'center' }}>
        <div className="mute" style={{ fontSize: 11 }}>{w.avgMin != null ? hrs(w.avgMin) : ''}</div>
        <div style={{ height: ((w.avgMin ?? 0) / maxWd) * 80, background: 'var(--acc)', borderRadius: 4, minHeight: w.avgMin ? 3 : 0 }} />{WD[w.weekday]}</div>)}</div></div>
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))' }}>
      <Bars title="By project" rows={r.byProject} /><Bars title="By category" rows={r.byCategory} /><Bars title="By tracked-in" rows={r.bySource} /></div>
    {r.missingDays.length > 0 && <div className="card"><h3 style={{ marginTop: 0 }}>Workdays with no log ({r.missingDays.length})</h3><span className="mute">{r.missingDays.join(', ')}</span></div>}
  </>)
}
