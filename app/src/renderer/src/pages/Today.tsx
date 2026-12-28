import { useEffect, useState } from 'react'
import { fmtClockSec, parseClock } from '../../../core/time'
import { DayTimeline } from '../DayTimeline'
import { EntryForm } from '../EntryForm'
import { EntryRow } from '../EntryRow'
import { TodayTasks } from './Tasks'
import { call, useData, hm, hms, clock, cmd, fmtDate, ymd, openDay } from '../hooks'
import { Empty, Icon, Modal, TimeInput, useToast } from '../ui'

/** One bar for the whole day: logged, present but not logged, and what is left of the target. */
function DayMeter({ t, onLog }: { t: any; onLog: () => void }) {
  const d = t.day, inn = !!d?.checkin_at, gap = Math.max(0, t.presentMin - t.loggedMin); const scale = Math.max(t.targetMin, t.presentMin, t.loggedMin, 1), w = (m: number) => (m / scale) * 100 + '%'
  const left = t.targetMin - t.presentMin
  return <section className="meter2" aria-label="Your day so far">
    <div className="mline"><span className="mbig">{hm(t.loggedMin)}</span><span className="mute">logged of {hm(t.targetMin)}</span>
      <span className="mfacts">{inn ? <><span>In {clock(d.checkin_at)}{d.checkout_at && `, out ${clock(d.checkout_at)}`}</span><span>{hm(t.presentMin)} present</span>{!d.checkout_at && left > 0 && <span>{hms(left)} to go</span>}</> : <span>Not checked in</span>}</span></div>
    <div className="mbar" role="img" aria-label={`${hm(t.loggedMin)} logged, ${hm(t.presentMin)} present, target ${hm(t.targetMin)}`}><i className="mlog" style={{ width: w(Math.min(t.loggedMin, scale)) }} /><i className="mgap" style={{ width: w(gap) }} />{scale > t.targetMin && <i className="mtarget" style={{ left: w(t.targetMin) }} />}</div>
    {gap >= 10 && inn && <div className="mnote"><i className="mkey" />{hms(gap)} present but not logged <button className="link" onClick={onLog}>Log it</button></div>}
  </section>
}

export function Today() {
  const [t, reload] = useData<any>('today'); const [log, reloadLog] = useData<any>('dayLog', ymd())
  const toast = useToast()
  const [edit, setEdit] = useState<any>(null); const [adding, setAdding] = useState<{ date: string; start?: string; end?: string } | null>(null)
  const [plan, setPlan] = useState(''); const [planSaved, setPlanSaved] = useState<string | null>(null)
  const all = () => { reload(); reloadLog() }
  useEffect(() => { const i = setInterval(all, 30_000); return () => clearInterval(i) }, [reload, reloadLog])
  const from = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)
  const [miss] = useData<string[]>('missingDays', from, ymd())
  const [open, reloadOpen] = useData<any[]>('openDays'); const [closeAt, setCloseAt] = useState('18:30')
  useEffect(() => { if (t?.day?.planned_note != null && planSaved === null) { setPlan(t.day.planned_note); setPlanSaved(t.day.planned_note) } }, [t])
  if (!t || !log) return null
  const d = t.day; const inn = !!d?.checkin_at; const out = !!d?.checkout_at; const gap = Math.max(0, t.presentMin - t.loggedMin)
  const act = (fn: string, msg?: string, ...a: unknown[]) => call(fn, ...a).then(() => { if (msg) toast(msg, { kind: 'ok' }); all() })
  const savePlan = () => { if (inn && plan !== planSaved) call('checkIn', plan).then(() => { setPlanSaved(plan); toast('Plan saved') }) }
  const find = (id: number) => { const e = t.entries.find((x: any) => x.id === id); if (e) setEdit(e) }

  return (<>
    <div className="pagehead">
      <h1>{new Date().toLocaleDateString([], { weekday: 'long' })}<span className="sub">{new Date().toLocaleDateString([], { day: 'numeric', month: 'long' })}</span></h1>
      <div className="right row">
        {!inn && <button className="btn pri" onClick={() => act('checkIn', 'Checked in', plan || undefined)}>Check in</button>}
        {inn && !out && <>
          <button className={'btn' + (t.onBreak ? ' on' : '')} onClick={() => act(t.onBreak ? 'endBreak' : 'startBreak', t.onBreak ? 'Break ended' : t.running ? 'Break started, timer paused' : 'Break started')}><Icon name="coffee" /> {t.onBreak ? 'End break' : 'Break'}</button>
          <button className="btn" onClick={() => cmd('checkout')}>Check out</button></>}
        {out && <button className="btn" onClick={() => act('reopenDay', 'Day reopened')}><Icon name="undo" /> Reopen day</button>}
      </div>
    </div>

    {open?.map(o => <div className="banner" key={o.local_date}><Icon name="alert" /><span><b>{fmtDate(o.local_date)}</b> was never checked out. Close it at</span>
      <TimeInput seconds={false} aria-label="Check-out time, 24-hour" value={closeAt} onChange={setCloseAt} style={{ width: 90 }} />
      <button className="btn" onClick={() => call('closeDay', o.local_date, closeAt).then(() => { toast('Day closed', { kind: 'ok' }); reloadOpen(); all() }).catch((e: any) => toast(e.message, { kind: 'bad' }))}>Close day</button></div>)}
    {miss && miss.length > 0 && <div className="banner"><Icon name="alert" /><span>Nothing logged on {miss.length} workday{miss.length > 1 ? 's' : ''}:</span>
      {miss.slice(-6).map(m => <button key={m} className="chip" onClick={() => setAdding({ date: m })}>{fmtDate(m)}</button>)}</div>}

    <DayMeter t={t} onLog={() => { const g = log.items.filter((i: any) => i.kind === 'gap').sort((a: any, b: any) => b.seconds - a.seconds)[0]; setAdding(g ? { date: ymd(), start: fmtLocal(g.start), end: fmtLocal(g.end) } : { date: ymd() }) }} />

    <div className="split">
      <div>
        <input className="plan" aria-label="Plan for today" value={plan} onChange={e => setPlan(e.target.value)} onBlur={savePlan} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} placeholder={inn ? 'What would make today a good day?' : 'Plan for today (saved when you check in)'} />
        <TodayTasks />
        <section className="block"><div className="bhead"><h2>Logged</h2><span className="cnt2">{t.entries.length}</span></div>
          {t.entries.length ? <div className="entries">{t.entries.map((e: any) => <EntryRow key={e.id} e={e} onEdit={setEdit} onChanged={all} />)}</div>
            : <Empty icon="clock" title="Nothing logged yet" hint="Type what you are doing at the top and press Enter. Or click a time on the right." />}</section>
      </div>
      <aside className="side" aria-label="Timeline of today"><div className="bhead"><h2>Timeline</h2><button className="link right" onClick={() => openDay(ymd())}>Open day</button></div>
        <DayTimeline log={log} follow onEdit={find} onAdd={(start, end) => setAdding({ date: ymd(), start, end })} /></aside>
    </div>

    {edit && <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); all() }} /></Modal>}
    {adding && <Modal title={`Log time, ${fmtDate(adding.date)}`} onClose={() => setAdding(null)}>
      <EntryForm initial={{ local_date: adding.date, minutes: !adding.start && adding.date === ymd() ? gap : 0, ...(adding.start && { presetSession: { date: adding.date, start: adding.start, end: adding.end! } }) }} allowTimer={false} onDone={() => { setAdding(null); all() }} /></Modal>}
  </>)
}
const fmtLocal = (iso: string) => { const d = new Date(iso); return fmtClockSec(parseClock(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`)!) }
