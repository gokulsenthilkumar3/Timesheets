import { useEffect, useState } from 'react'
import { call, useData, ymd, daysAgo } from '../hooks'
import { isoWeekId } from '../../../core/time'

export function Achievements() {
  const [rows] = useData<any[]>('listEntries', { starred: true, limit: 2000 })
  const q = (d: string) => `${d.slice(0, 4)} Q${Math.ceil(+d.slice(5, 7) / 3)}`
  const groups = new Map<string, any[]>(); rows?.forEach(e => groups.set(q(e.local_date), [...(groups.get(q(e.local_date)) ?? []), e]))
  return (<><h2>Achievements <span className="mute" style={{ fontSize: 14 }}>your brag doc · {rows?.length ?? 0} starred</span></h2>
    {[...groups].map(([k, es]) => <div className="card" key={k}><h3 style={{ marginTop: 0 }}>{k}</h3>
      <ul style={{ margin: 0, paddingLeft: 18 }}>{es.map(e => <li key={e.id} style={{ marginBottom: 6 }}><span className="mute">{e.local_date}</span> <b>{e.title}</b>{e.project && <span className="pill">{e.project}</span>}{e.impact && <div className="mute">→ {e.impact}</div>}</li>)}</ul></div>)}
    {!rows?.length && <p className="mute">Star entries (★) as you log them. They collect here and in your reports.</p>}</>)
}

export function Reviews() {
  const [period, setPeriod] = useState(isoWeekId(ymd()))
  const [rv] = useData<any>('getReview', period)
  const [list, reloadList] = useData<any[]>('listReviews')
  const [ins] = useData<any>('insights', daysAgo(6), ymd())
  const [f, setF] = useState({ wins: '', challenges: '', learned: '', next_goals: '' }); const [saved, setSaved] = useState(false)
  useEffect(() => { setF({ wins: rv?.wins ?? '', challenges: rv?.challenges ?? '', learned: rv?.learned ?? '', next_goals: rv?.next_goals ?? '' }); setSaved(false) }, [rv, period])
  const fld = (k: keyof typeof f, label: string) => <label className="full">{label}<textarea rows={3} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
  return (<><h2>Weekly review</h2>
    <div className="card row"><label>Period<input value={period} onChange={e => setPeriod(e.target.value)} /></label>
      {ins && <span className="mute">Last 7 days: {ins.daysClosed} days · avg {ins.avgPresentPerDayMin ? (ins.avgPresentPerDayMin / 60).toFixed(1) : '–'} h/day · {ins.byProject[0]?.name ?? '–'} top project</span>}</div>
    <div className="card grid" style={{ gridTemplateColumns: '1fr' }}>
      {fld('wins', 'Wins / what I delivered')}{fld('challenges', 'Challenges / blockers')}{fld('learned', 'What I learned')}{fld('next_goals', 'Next week goals')}
      <div className="row"><button className="btn pri" onClick={async () => { await call('saveReview', period, f); reloadList(); setSaved(true) }}>Save review</button>{saved && <span style={{ color: 'var(--ok)' }}>Saved</span>}</div></div>
    <h3>Past reviews</h3>{list?.map(r => <div className="card" key={r.id}><b>{r.period}</b><div className="mute" style={{ whiteSpace: 'pre-wrap' }}>{[r.wins && 'Wins: ' + r.wins, r.challenges && 'Challenges: ' + r.challenges, r.learned && 'Learned: ' + r.learned, r.next_goals && 'Next: ' + r.next_goals].filter(Boolean).join('\n')}</div></div>)}</>)
}
