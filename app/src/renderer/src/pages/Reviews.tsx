import { useEffect, useState } from 'react'
import { call, useData, ymd, daysAgo } from '../hooks'
import { isoWeekId } from '../../../core/time'
import { Dot, Empty, useToast } from '../ui'

export function Achievements() {
  const [rows] = useData<any[]>('listEntries', { starred: true, limit: 2000 })
  const q = (d: string) => `${d.slice(0, 4)} Q${Math.ceil(+d.slice(5, 7) / 3)}`
  const groups = new Map<string, any[]>(); rows?.forEach(e => groups.set(q(e.local_date), [...(groups.get(q(e.local_date)) ?? []), e]))
  return (<><div className="pagehead"><h1>Achievements</h1><span className="sub">{rows?.length ?? 0} so far. Everything you marked, ready for your next review</span></div>
    {[...groups].map(([k, es]) => <div className="card" key={k}><h2 className="sec" style={{ marginTop: 0 }}>{k}</h2>
      {es.map(e => <div key={e.id} style={{ marginBottom: 10 }}><div className="row" style={{ gap: 6 }}><Dot color={e.project_color} /><b>{e.title}</b>
        {e.project && <span className="pill">{e.project}</span>}<span className="mute small right">{e.local_date}</span></div>
        {e.impact && <div className="mute" style={{ marginLeft: 15 }}>→ {e.impact}</div>}</div>)}</div>)}
    {!rows?.length && <div className="card"><Empty icon="trophy" title="No achievements yet" hint="Star an entry (the ★ on any row) when it is something you'd want in a review or resume. They collect here and in your reports." /></div>}</>)
}

export function Reviews() {
  const toast = useToast()
  const [period, setPeriod] = useState(isoWeekId(ymd()))
  const [rv] = useData<any>('getReview', period)
  const [list, reloadList] = useData<any[]>('listReviews')
  const [ins] = useData<any>('insights', daysAgo(6), ymd())
  const [f, setF] = useState({ wins: '', challenges: '', learned: '', next_goals: '' })
  useEffect(() => { setF({ wins: rv?.wins ?? '', challenges: rv?.challenges ?? '', learned: rv?.learned ?? '', next_goals: rv?.next_goals ?? '' }) }, [rv, period])
  const fld = (k: keyof typeof f, label: string) => <label>{label}<textarea rows={3} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} /></label>
  return (<><div className="pagehead"><h1>Weekly review</h1>
    {ins && <span className="sub">Last 7 days: {ins.daysCounted} days · avg {ins.avgPresentPerDayMin ? (ins.avgPresentPerDayMin / 60).toFixed(1) : '–'} h/day · top project {ins.byProject[0]?.name ?? '–'}</span>}</div>
    <div className="card"><div className="row" style={{ marginBottom: 12 }}><label style={{ width: 140 }}>Period<input value={period} onChange={e => setPeriod(e.target.value)} /></label></div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(300px,100%),1fr))' }}>
        {fld('wins', 'Wins / what I delivered')}{fld('challenges', 'Challenges / blockers')}{fld('learned', 'What I learned')}{fld('next_goals', 'Next week goals')}</div>
      <div className="row" style={{ marginTop: 12 }}><button className="btn pri" onClick={async () => { await call('saveReview', period, f); reloadList(); toast('Review saved', { kind: 'ok' }) }}>Save review</button></div></div>
    <h2 className="sec">Past reviews</h2>
    {list?.length ? list.map(r => <div className="card" key={r.id}><b>{r.period}</b><div className="mute" style={{ whiteSpace: 'pre-wrap' }}>{[r.wins && 'Wins: ' + r.wins, r.challenges && 'Challenges: ' + r.challenges, r.learned && 'Learned: ' + r.learned, r.next_goals && 'Next: ' + r.next_goals].filter(Boolean).join('\n')}</div></div>)
      : <div className="card"><Empty icon="book" title="No reviews saved yet" /></div>}</>)
}
