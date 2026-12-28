import { useState } from 'react'
import { useData, daysAgo, ymd, hm, hrs, pct } from '../hooks'
import { Chips, Dot, Empty, Icon } from '../ui'

const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const tod = (m: number | null) => m == null ? '–' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`

function Bars({ title, rows }: { title: string; rows: { name: string; minutes: number; color?: string | null }[] }) {
  const max = Math.max(1, ...rows.map(r => r.minutes)); const total = rows.reduce((s, r) => s + r.minutes, 0) || 1
  return <section className="block"><div className="bhead"><h2>{title}</h2></div>
    {rows.map(r => <div key={r.name} style={{ marginBottom: 10 }}><div className="row" style={{ gap: 6 }}>{r.color && <Dot color={r.color} />}<span>{r.name}</span>
      <span className="right mute">{hrs(r.minutes)} · {Math.round((r.minutes / total) * 100)}%</span></div>
      <div className="bar"><i style={{ width: (r.minutes / max) * 100 + '%', background: r.color || 'var(--bar)' }} /></div></div>)}
    {!rows.length && <span className="mute">No data</span>}</section>
}

/** Daily hours as SVG bars with a target line. Estimated days are lighter. */
function Trend({ daily, target }: { daily: any[]; target: number }) {
  if (!daily.length) return null
  const W = 760, H = 180, pad = 26, max = Math.max(target * 1.25, ...daily.map(d => d.presentMin)), bw = Math.min(28, (W - pad) / daily.length - 3)
  const x = (i: number) => pad + i * ((W - pad) / daily.length) + 2, y = (m: number) => H - 18 - (m / max) * (H - 30)
  return <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Daily hours trend" style={{ display: 'block' }}>
    <line x1={pad} x2={W} y1={y(target)} y2={y(target)} stroke="var(--warn)" strokeDasharray="5 4" /><text x={0} y={y(target) + 4} fontSize="12" fill="var(--mute)">{Math.round(target / 60)}h</text>
    {daily.map((d, i) => <g key={d.date}><rect x={x(i)} y={y(d.presentMin)} width={bw} height={H - 18 - y(d.presentMin)} rx="3" fill="var(--bar)" opacity={d.estimated ? 0.45 : 1}>
      <title>{d.date}: {hm(d.presentMin)}{d.estimated ? ' (estimated)' : ''}</title></rect>
      {daily.length <= 31 && <text x={x(i) + bw / 2} y={H - 4} fontSize="12" textAnchor="middle" fill="var(--mute)">{d.date.slice(8)}</text>}</g>)}
  </svg>
}

export function Insights() {
  const [range, setRange] = useState(30)
  const from = range === 0 ? ymd(new Date(new Date().getFullYear(), 0, 1)) : daysAgo(range)
  const [r] = useData<any>('insights', from, ymd())
  if (!r) return null
  const maxWd = Math.max(1, ...r.byWeekday.map((w: any) => w.avgMin ?? 0))
  const dv = r.deltaVsTargetMin; const wkDelta = r.thisWeekMin - r.lastWeekMin
  return (<>
    <div className="pagehead"><h1>Insights</h1>
      <div className="right"><Chips value={range} onChange={setRange} options={[{ v: 7, label: '7 days' }, { v: 30, label: '30 days' }, { v: 90, label: '90 days' }, { v: 365, label: 'Year' }, { v: 0, label: 'YTD' }]} /></div></div>
    {r.daysCounted === 0 ? <div className="card"><Empty icon="chart" title="No finished days in this range yet" hint="Averages appear once a past day has logged time, or you check out." /></div> : <>
      {r.estimatedDays > 0 && <div className="banner"><Icon name="alert" /> {r.estimatedDays} of {r.daysCounted} days have no check-out, so their hours are estimated from logged time. Check out each day for exact numbers.</div>}
      <div className="stats">
        <div className="stat"><span>Average / day</span><b>{hm(r.avgPresentPerDayMin)}</b><small>{r.daysCounted} days counted</small></div>
        <div className="stat"><span>Average / week</span><b>{hm(r.avgPresentPerWeekMin)}</b><small>avg day × workdays</small></div>
        <div className="stat"><span>This week so far</span><b style={{ color: !wkDelta ? undefined : wkDelta > 0 ? 'var(--ok)' : 'var(--warn)' }}>{wkDelta > 0 ? '+' : wkDelta < 0 ? '−' : ''}{hm(Math.abs(wkDelta))}</b><small>{hm(r.thisWeekMin)}, last week {hm(r.lastWeekMin)}</small></div>
        <div className="stat"><span>Against target</span><b>{dv == null ? '–' : (dv >= 0 ? '+' : '−') + hm(Math.abs(dv))}</b><small>{hm(r.targetMin)} a day</small></div>
        <div className="stat"><span>Coverage</span><b>{pct(r.coverage)}</b><small>exact days only</small></div>
        <div className="stat"><span>Typical day</span><b>{tod(r.medianStartMin)}–{tod(r.medianEndMin)}</b><small>median in / out</small></div></div>
      <div className="insrow"><section className="block"><div className="bhead"><h2>Hours per day</h2><span className="mute small">dashed line is your target{r.estimatedDays > 0 && ', pale bars are estimated'}</span></div><Trend daily={r.daily} target={r.targetMin} /></section>
      <section className="block"><div className="bhead"><h2>By weekday</h2></div>
        <div className="row" style={{ alignItems: 'flex-end', height: 168, gap: 6, flexWrap: 'nowrap' }}>{r.byWeekday.map((w: any) => <div key={w.weekday} style={{ flex: 1, textAlign: 'center', maxWidth: 90, minWidth: 0 }}>
          <div className="mute small">{w.avgMin != null ? (w.avgMin / 60).toFixed(1) : ''}</div>
          <div style={{ height: ((w.avgMin ?? 0) / maxWd) * 108, background: 'var(--bar)', borderRadius: 3, minHeight: w.avgMin ? 3 : 0, maxWidth: 34, margin: '2px auto 4px' }} /><span className="mute small">{WD[w.weekday]}</span></div>)}</div></section></div></>}
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(260px,100%),1fr))', gap: 36 }}>
      <Bars title="By project" rows={r.byProject} /><Bars title="By category" rows={r.byCategory.map((x: any) => ({ ...x, color: null }))} /><Bars title="By tool" rows={r.bySource} /></div>
    {r.missingDays.length > 0 && <div className="card"><h2 className="sec" style={{ marginTop: 0 }}>Workdays with no log ({r.missingDays.length})</h2><span className="mute">{r.missingDays.join(', ')}</span></div>}
  </>)
}
