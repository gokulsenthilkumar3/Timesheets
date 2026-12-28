import { useEffect, useState } from 'react'
import { EntryForm } from '../EntryForm'
import { EntryRow } from '../EntryRow'
import { QuickSwitch } from '../Switcher'
import { TodayTasks } from './Tasks'
import { fmtDur } from '../../../core/time'
import { call, useData, hm, pct, clock, clockS, cmd, fmtDate, ymd, openDay } from '../hooks'
import { Dot, Empty, Icon, Modal, TimeInput, useToast } from '../ui'

/** The day as a horizontal strip: timed entries as coloured blocks, breaks hatched, hours as ticks. */
function DayBar({ t }: { t: any }) {
  const d = t.day; if (!d?.checkin_at) return null
  const start = Date.parse(d.checkin_at), end = d.checkout_at ? Date.parse(d.checkout_at) : Date.now()
  const span = Math.max(end - start, 60 * 60000)
  const pos = (ms: number) => Math.max(0, Math.min(100, ((ms - start) / span) * 100))
  const wid = (a: number, b: number) => Math.max(0.4, pos(b) - pos(a))
  const timed = t.entries.filter((e: any) => !e.is_background).flatMap((e: any) => (e.spans ?? []).map((sp: any) => ({ ...sp, id: sp.id, entry: e.id, title: e.title, project_color: e.project_color })))
  const shared = t.entries.filter((e: any) => !e.is_background && e.wall_sec - e.live_sec > 1).map((e: any) => e.id)      // overlapping tasks: one strip each
  const lane = (id: number) => { const k = shared.indexOf(id), n = shared.length; return k < 0 || n < 2 ? {} : { top: `calc(3px + (100% - 6px) * ${k / n})`, bottom: `calc(3px + (100% - 6px) * ${1 - (k + 1) / n})`, borderRadius: 2 } }
  const untimed = t.entries.filter((e: any) => !(e.spans ?? []).length).reduce((s: number, e: any) => s + e.minutes, 0)
  const ticks: number[] = []; for (let h = Math.ceil(start / 3600000) * 3600000; h <= start + span; h += 3600000) ticks.push(h)
  if (!timed.length && !t.breaks.length) return (
    <div className="card mute small"><Icon name="clock" /> Your day appears here as coloured blocks once you use <b>Timer</b> or give an entry a start time (More details).
      {untimed > 0 && <> You have {hm(untimed)} logged without a start time.</>}</div>)
  return (<div className="card">
    <div className="timeline" role="img" aria-label="Timeline of today">
      {t.breaks.map((b: any) => <div key={b.id} className="brk" title="Break" style={{ left: pos(Date.parse(b.start_at)) + '%', width: wid(Date.parse(b.start_at), b.end_at ? Date.parse(b.end_at) : Date.now()) + '%' }} />)}
      {timed.map((e: any) => { const s = Date.parse(e.start_at), en = e.end_at ? Date.parse(e.end_at) : Date.now()
        return <div key={e.id} className="seg" title={`${e.title} · ${clockS(e.start_at)}–${e.end_at ? clockS(e.end_at) : 'now'}`} style={{ left: pos(s) + '%', width: wid(s, en) + '%', background: e.project_color || 'var(--acc)', ...lane(e.entry) }} /> })}
    </div>
    <div className="ticks">{ticks.map(h => <span key={h} style={{ left: pos(h) + '%' }}>{new Date(h).getHours()}:00</span>)}</div>
    <div className="row small mute" style={{ marginTop: 4 }}>
      <span><i className="cdot" style={{ width: 9, height: 9, background: 'var(--acc)' }} /> timed blocks</span>
      <span>hatched = break</span>
      {untimed > 0 && <span>+ {hm(untimed)} logged without a start time</span>}
    </div></div>)
}

export function Today() {
  const [t, reload] = useData<any>('today')
  const toast = useToast()
  const [, setTick] = useState(0)
  const [edit, setEdit] = useState<any>(null); const [adding, setAdding] = useState<string | null>(null)
  const [plan, setPlan] = useState(''); const [planSaved, setPlanSaved] = useState<string | null>(null)
  useEffect(() => { const i = setInterval(() => { setTick(x => x + 1); reload() }, 30_000); return () => clearInterval(i) }, [reload])
  const from = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)
  const [miss] = useData<string[]>('missingDays', from, ymd())
  const [open, reloadOpen] = useData<any[]>('openDays'); const [closeAt, setCloseAt] = useState('18:30')
  useEffect(() => { if (t?.day?.planned_note != null && planSaved === null) { setPlan(t.day.planned_note); setPlanSaved(t.day.planned_note) } }, [t])
  if (!t) return null
  const d = t.day; const inn = !!d?.checkin_at; const out = !!d?.checkout_at
  const prog = Math.min(100, (t.presentMin / t.targetMin) * 100)
  const gap = Math.max(0, t.presentMin - t.loggedMin)
  const act = (fn: string, msg?: string, ...a: unknown[]) => call(fn, ...a).then(() => { if (msg) toast(msg, { kind: 'ok' }); reload() })
  const savePlan = () => { if (inn && plan !== planSaved) call('checkIn', plan).then(() => { setPlanSaved(plan); toast('Plan saved') }) }

  return (<>
    <div className="pagehead">
      <h1>Today</h1><span className="sub">{new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      <div className="right row">
        <button className="btn ghost" onClick={() => openDay(ymd())} title="Today hour by hour, to the second"><Icon name="calendar" /> Day log</button>
        {!inn && <button className="btn ok" onClick={() => act('checkIn', 'Checked in', plan || undefined)}><Icon name="play" /> Check in</button>}
        {inn && !out && <>
          <button className="btn" onClick={() => act(t.onBreak ? 'endBreak' : 'startBreak', t.onBreak ? 'Break ended' : t.running ? 'Break started, timer paused' : 'Break started')}><Icon name="coffee" /> {t.onBreak ? 'End break' : 'Break'}</button>
          <button className="btn pri" onClick={() => cmd('checkout')}><Icon name="check" /> Check out</button></>}
        {out && <button className="btn" onClick={() => act('reopenDay', 'Day reopened')}><Icon name="undo" /> Reopen day</button>}
      </div>
    </div>

    {open?.map(o => <div className="banner" key={o.local_date}><Icon name="alert" /><span><b>{fmtDate(o.local_date)}</b> was never checked out. Close it at</span>
      <TimeInput seconds={false} aria-label="Check-out time, 24-hour" value={closeAt} onChange={setCloseAt} style={{ width: 90 }} />
      <button className="btn" onClick={() => call('closeDay', o.local_date, closeAt).then(() => { toast('Day closed', { kind: 'ok' }); reloadOpen(); reload() }).catch((e: any) => toast(e.message, { kind: 'bad' }))}>Close day</button></div>)}
    {miss && miss.length > 0 && <div className="banner"><Icon name="alert" /><span>No log for {miss.length} workday{miss.length > 1 ? 's' : ''}:</span>
      {miss.slice(-6).map(m => <button key={m} className="chip" onClick={() => setAdding(m)}>{fmtDate(m)}</button>)}</div>}

    <div className="stats">
      <div className="stat"><span>Checked in</span><b>{clock(d?.checkin_at)}</b>{out && <small>out {clock(d.checkout_at)}</small>}</div>
      <div className="stat"><span>Present</span><b>{hm(t.presentMin)}</b><div className="bar" style={{ margin: '5px 0 3px' }}><i style={{ width: prog + '%', background: prog >= 100 ? 'var(--ok)' : undefined }} /></div><small>target {hm(t.targetMin)}</small></div>
      <div className="stat"><span>Logged</span><b>{hm(t.loggedMin)}</b>{gap > 30 && inn && !out && <small style={{ color: 'var(--warn)' }}>{hm(gap)} unlogged</small>}</div>
      <div className="stat"><span>Coverage</span><b>{pct(t.coverage)}</b><small>logged ÷ present</small></div>
    </div>

    <div className="card row">
      <Icon name="clock" /><input className="grow" aria-label="Plan for today" value={plan} onChange={e => setPlan(e.target.value)} onBlur={savePlan}
        onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} placeholder={inn ? "Today's plan (saved when you leave the field)" : 'Plan for today (optional, saved on check-in)'} /></div>

    {t.running && <div className="card row" style={{ borderColor: 'var(--ok)' }}>
      <span><i className="dot" /><b>{t.running.title}</b> <span className="mute">since {clock(t.running.start_at)}</span></span>
      <button className="btn right" onClick={() => act('stopTimer', 'Timer stopped')}><Icon name="stop" /> Stop</button></div>}

    {t.background.map((b: any) => <div className="card row" key={b.id}>
      <Icon name="layers" /><span><b>{b.title}</b> <span className="mute">in the background since {clock(b.start_at)} · {fmtDur((Date.now() - Date.parse(b.start_at)) / 1000)} · adds no hours</span></span>
      <button className="btn right" onClick={() => act('stopEntry', 'Background task stopped', b.id)}><Icon name="stop" /> Stop</button></div>)}

    <TodayTasks />

    <QuickSwitch />

    <div className="card"><EntryForm compact onDone={reload} /></div>

    <DayBar t={t} />

    <h2 className="sec" style={{ marginTop: 6 }}>Entries ({t.entries.length})</h2>
    {t.entries.length ? <div className="entries">{t.entries.map((e: any) => <EntryRow key={e.id} e={e} onEdit={setEdit} onChanged={reload} />)}</div>
      : <div className="card"><Empty icon="list" title="Nothing logged yet today" hint="Use the bar above: a title and a duration is enough. Press Enter." /></div>}

    {inn && !out && gap > 30 && <div className="banner" style={{ marginTop: 14 }}><Icon name="alert" /> {hm(gap)} present but not logged.
      <button className="link" onClick={() => setAdding(ymd())}>Log it</button></div>}

    {edit && <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); reload() }} /></Modal>}
    {adding && <Modal title={`Add entry · ${fmtDate(adding)}`} onClose={() => setAdding(null)}>
      <EntryForm initial={{ local_date: adding, minutes: adding === ymd() ? gap : 0 }} allowTimer={false} onDone={() => { setAdding(null); reload() }} /></Modal>}
  </>)
}
export { Dot }
