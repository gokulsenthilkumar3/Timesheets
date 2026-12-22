import { useEffect, useState } from 'react'
import { EntryForm } from '../EntryForm'
import { call, useData, hm, pct, clock } from '../hooks'

export function EntryRow({ e, onEdit }: { e: any; onEdit?: (e: any) => void }) {
  const running = e.start_at && !e.end_at
  return (
    <tr>
      <td style={{ width: 28 }}><button className={'star' + (e.is_achievement ? ' on' : '')} title="Achievement" onClick={() => call('toggleStar', e.id).then(() => window.dispatchEvent(new Event('ts-refresh')))}>★</button></td>
      <td><b>{e.title}</b>{e.impact && <div className="mute">→ {e.impact}</div>}
        <div>{[e.project, e.category, e.source, e.external_ref].filter(Boolean).map((x: string) => <span className="pill" key={x}>{x}</span>)}
          {e.tags && e.tags.split(',').map((t: string) => <span className="pill" key={t}>#{t}</span>)}</div></td>
      <td style={{ whiteSpace: 'nowrap' }}>{running ? <span><i className="dot" />running</span> : hm(e.minutes)}<div className="mute">{e.start_at ? clock(e.start_at) : ''}</div></td>
      <td style={{ whiteSpace: 'nowrap' }}>{onEdit && <button className="btn" onClick={() => onEdit(e)}>Edit</button>} <button className="btn bad" onClick={() => call('deleteEntry', e.id)}>✕</button></td>
    </tr>
  )
}

export function Today() {
  const [t, reload] = useData<any>('today')
  const [, setTick] = useState(0)
  const [edit, setEdit] = useState<any>(null)
  const [note, setNote] = useState(''); const [summary, setSummary] = useState(''); const [mood, setMood] = useState<number | null>(null)
  useEffect(() => { const i = setInterval(() => { setTick(x => x + 1); reload() }, 30_000); return () => clearInterval(i) }, [reload])
  useEffect(() => { const h = () => reload(); window.addEventListener('ts-refresh', h); return () => window.removeEventListener('ts-refresh', h) }, [reload])
  const [miss] = useData<string[]>('missingDays', new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10), new Date().toISOString().slice(0, 10))
  if (!t) return null
  const d = t.day; const inn = !!d?.checkin_at; const out = !!d?.checkout_at
  const prog = Math.min(100, (t.presentMin / t.targetMin) * 100)
  const act = (fn: string, ...a: unknown[]) => call(fn, ...a).then(reload)

  return (<>
    <div className="row" style={{ marginBottom: 14 }}>
      <h2 style={{ margin: 0 }}>Today <span className="mute" style={{ fontSize: 14 }}>{new Date().toDateString()}</span></h2>
      <div className="right row">
        {!inn && <button className="btn ok" onClick={() => act('checkIn', note || undefined)}>Check in</button>}
        {inn && !out && <>
          <button className="btn" onClick={() => act(t.onBreak ? 'endBreak' : 'startBreak')}>{t.onBreak ? '☕ End break' : '☕ Break'}</button>
          <button className="btn pri" onClick={() => act('checkOut', summary || undefined, mood)}>Check out</button></>}
        {out && <button className="btn" onClick={() => act('reopenDay')}>Reopen day</button>}
      </div>
    </div>

    {miss && miss.length > 0 && <div className="banner">No log for {miss.length} workday(s): {miss.slice(-5).join(', ')}. Add entries from Entries → pick the date under "More".</div>}

    <div className="tiles">
      <div className="tile"><span>Checked in</span><b>{clock(d?.checkin_at)}</b></div>
      <div className="tile"><span>Present</span><b>{hm(t.presentMin)}</b><div className="bar" style={{ marginTop: 6 }}><i style={{ width: prog + '%' }} /></div><span>target {hm(t.targetMin)}</span></div>
      <div className="tile"><span>Logged</span><b>{hm(t.loggedMin)}</b></div>
      <div className="tile"><span>Coverage</span><b>{pct(t.coverage)}</b><span>{t.coverage != null && t.coverage < 0.7 ? 'log more' : 'logged ÷ present'}</span></div>
      {out && <div className="tile"><span>Checked out</span><b>{clock(d.checkout_at)}</b></div>}
    </div>

    {!inn && <div className="card"><label>Plan for today (optional)<input value={note} onChange={e => setNote(e.target.value)} placeholder="Top 1–3 things" /></label></div>}
    {inn && d.planned_note && <div className="card mute">Plan: {d.planned_note}</div>}

    {t.running && <div className="card running row"><span><i className="dot" /><b>{t.running.title}</b> <span className="mute">since {clock(t.running.start_at)}</span></span>
      <button className="btn right" onClick={() => act('stopTimer')}>■ Stop</button></div>}

    <div className="card"><EntryForm onDone={reload} /></div>

    {edit && <div className="card"><h3>Edit entry</h3><EntryForm initial={edit} onDone={() => { setEdit(null); reload() }} /></div>}
    <table><thead><tr><th /><th>Entries ({t.entries.length})</th><th>Time</th><th /></tr></thead>
      <tbody>{t.entries.map((e: any) => <EntryRow key={e.id} e={e} onEdit={setEdit} />)}</tbody></table>
    {!t.entries.length && <p className="mute">Nothing logged yet today.</p>}

    {inn && !out && <div className="card" style={{ marginTop: 14 }}><h3 style={{ marginTop: 0 }}>Wrap-up (used when you check out)</h3>
      {t.presentMin - t.loggedMin > 30 && <div className="banner">{hm(t.presentMin - t.loggedMin)} present but not logged. Add an entry before checking out.</div>}
      <div className="row"><input className="grow" value={summary} onChange={e => setSummary(e.target.value)} placeholder="How did the day go? Key outcomes…" />
        <select value={mood ?? ''} onChange={e => setMood(e.target.value ? +e.target.value : null)}><option value="">Mood</option>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{'★'.repeat(n)}</option>)}</select></div></div>}
  </>)
}
