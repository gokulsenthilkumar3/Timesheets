import { useEffect, useState } from 'react'
import { fmtClockSec, parseClock } from '../../../core/time'
import { TimeGrid } from '../TimeGrid'
import { EntryForm } from '../EntryForm'
import { EntryRow } from '../EntryRow'
import { TodayTasks } from './Tasks'
import { addDays } from '../../../core/tasks'
import { call, reportError, useData, hm, hms, clock, cmd, fmtDate, ymd, openDay } from '../hooks'
import { weekStart } from '../../../core/time'
import { Empty, Icon, Modal, TimeInput, useToast } from '../ui'

/** Only a warning: more work is waiting than fits. Hidden for the day once dismissed. */
export function LoadBanner({ date }: { date: string }) {
  const [l] = useData<any>('dayLoad', date), [s] = useData<any>('getSettings'); const [more, setMore] = useState(false); const [, again] = useState(0); const toast = useToast()
  if (!l?.full || !s || s.full_warning === '0' || localStorage.getItem('ts.full') === date) return null
  const today = date === ymd()
  return <div className="banner load" role="status"><Icon name="alert" /><span className="grow"><b>{today ? 'Today' : 'This day'} is too full by {hms(l.overMin)}.</b> {hms(l.needMin)} of work is waiting, {l.freeMin ? `${hms(l.freeMin)} is left` : 'and nothing is left'} of your {hm(l.targetMin)} day.</span>
    <button className="btn" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide the list' : 'See what'}</button><button className="iconbtn" aria-label="Hide this warning for this day" title="Hide for this day" onClick={() => { localStorage.setItem('ts.full', date); again(x => x + 1) }}><Icon name="x" size={14} /></button>
    {more && <ul>{l.items.map((x: any, k: number) => <li key={k}><span className="grow">{x.title}</span><b>{hms(x.minutes)}</b>{x.task_id && <button className="link" onClick={() => call('postponeTask', x.task_id, date).then(() => toast(`Moved to ${fmtDate(addDays(date, 1))}: ${x.title}`, { kind: 'ok' })).catch(reportError)}>Move to the next day</button>}</li>)}{l.unknown > 0 && <li className="mute">{l.unknown} more {l.unknown === 1 ? 'task has' : 'tasks have'} no estimate, so {l.unknown === 1 ? 'it is' : 'they are'} not counted.</li>}</ul>}</div>
}

/** The four numbers of the day. */
function DayStats({ t, gaps, onLog }: { t: any; gaps: number; onLog: () => void }) {
  const [b] = useData<any>('listTasks'); const d = t.day, inn = !!d?.checkin_at, gap = Math.max(0, t.presentMin - t.loggedMin), left = t.targetMin - t.presentMin
  const mine = (b?.tasks ?? []).filter((x: any) => !x.completed_at && !x.assignee && (x.my_day || x.running_since || (x.due_date && x.due_date <= b.today))), late = mine.filter((x: any) => x.due_date && x.due_date < b.today).length
  return <section className="stats dstats" aria-label="Your day so far">
    <div className="stat"><span>Logged</span><b>{hm(t.loggedMin)}</b><div className="bar"><i style={{ width: Math.min(100, (t.loggedMin / Math.max(1, t.targetMin)) * 100) + '%' }} /></div><small>of {hm(t.targetMin)}</small></div>
    <div className="stat"><span>Present</span><b>{inn ? hm(t.presentMin) : '–'}</b><small>{!inn ? 'Not checked in' : `In ${clock(d.checkin_at)}` + (d.checkout_at ? `, out ${clock(d.checkout_at)}` : left > 0 ? `, ${hms(left)} to go` : '')}</small></div>
    <div className={'stat' + (inn && gap >= 10 ? ' amber' : '')}><span>Not logged</span><b>{inn ? hms(gap) : '–'}</b>{inn && gap >= 10 ? <button className="btn" onClick={onLog}>Log it</button> : <small>{inn ? 'All accounted for' : 'Starts when you check in'}</small>}{inn && gap >= 10 && gaps > 1 && <small> {gaps} gaps</small>}</div>
    <div className="stat"><span>To do today</span><b>{mine.length}</b><small className={late ? 'late' : ''}>{late ? `${late} late` : 'None late'}</small></div>
  </section>
}

/** The first four things to do in a new account. Each ticks itself; the card goes away when all are done, or on request. */
function FirstSteps({ t, onCheckIn }: { t: any; onCheckIn: () => void }) {
  const [s] = useData<any>('getSettings'), [l] = useData<any>('lists'), [b] = useData<any>('listTasks'), [e] = useData<any[]>('listEntries', { limit: 1 })
  const ready = s && l && b && e, logged = !!e?.length || !!t.running
  const steps = ready ? [
    { on: !!t.day?.checkin_at || logged, icon: 'login', title: 'Check in', text: 'Tells the app when your day began.', go: 'Check in', run: onCheckIn },
    { on: logged, icon: 'play', title: 'Start a timer', text: 'Type what you are doing and press Enter.', go: 'Start', run: () => cmd('log') },
    { on: l.projects.length > 0, icon: 'folder', title: 'Add a project', text: 'So you can see where the time goes.', go: 'Add', run: () => cmd('goto', 'projects') },
    { on: b.tasks.length > 0, icon: 'tasks', title: 'Add a task', text: 'Give it a day and an estimate if you like.', go: 'Add', run: () => cmd('newtask') }] : []
  const n = steps.filter(x => x.on).length, all = ready && n === steps.length, off = !ready || s.first_steps === 'off'
  useEffect(() => { if (all && !off) call('setSetting', 'first_steps', 'off').catch(reportError) }, [all, off])
  if (off || all) return null
  return <section className="block steps" aria-label="First steps"><div className="bhead"><h2>First steps</h2><span className="mute small">{n} of {steps.length} done</span><button className="link right" onClick={() => call('setSetting', 'first_steps', 'off').catch(reportError)}>Hide</button></div>
    <ol>{steps.map((x, i) => <li key={x.title} className={x.on ? 'fin' : i === steps.findIndex(y => !y.on) ? 'nxt' : ''}><span className="sic"><Icon name={x.on ? 'check' : x.icon} size={18} /></span><span className="grow"><b>{x.title}</b><small>{x.text}</small></span>{x.on ? <span className="sr">Done</span> : <button className="btn" aria-label={x.title} onClick={x.run}>{x.go}</button>}</li>)}</ol></section>
}

/** The week in one line: a bar per day, cut into its projects, against the target. */
function WeekStrip() {
  const now = ymd(), [g] = useData<any>('weekGrid', weekStart(now)); if (!g) return null
  const goal = g.targetMin * g.workdays.filter(Boolean).length, max = Math.max(g.targetMin, ...g.dayTotals)
  return <section className="block strip" aria-label="This week"><button className="wsum" title="Open the week" onClick={() => cmd('goto', 'week')}><span>This week</span><b>{hm(g.grandTotal)}</b><small>of {hm(goal)}</small></button>
    <div className="wdays">{g.dates.map((d: string, i: number) => { const m = g.dayTotals[i], hit = g.workdays[i] && m >= g.targetMin
      return <button key={d} className={'wd' + (d === now ? ' cur' : '') + (g.workdays[i] ? '' : ' free')} title={`${fmtDate(d)}: ${hm(m)}. Open this day`} onClick={() => openDay(d)}><span>{fmtDate(d).split(/[ ,]/)[0]} <b>{+d.slice(8)}</b></span>
        <span className="wbar">{g.rows.filter((r: any) => r.cells[i] > 0).map((r: any) => <i key={r.project} style={{ width: (r.cells[i] / max) * 100 + '%', background: r.color || 'var(--ctl)' }} />)}{g.workdays[i] && max > g.targetMin && <u style={{ left: (g.targetMin / max) * 100 + '%' }} />}</span>
        <small className={hit ? 'hit' : ''}>{m ? hm(m) : d > now ? '\u00a0' : g.workdays[i] ? '0h' : 'Free'}{hit && <Icon name="check" size={12} />}</small></button> })}</div></section>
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

    <LoadBanner date={ymd()} />
    <DayStats t={t} gaps={log.items.filter((i: any) => i.kind === 'gap' && i.seconds >= 600).length} onLog={() => { const g = log.items.filter((i: any) => i.kind === 'gap').sort((a: any, b: any) => b.seconds - a.seconds)[0]; setAdding(g ? { date: ymd(), start: fmtLocal(g.start), end: fmtLocal(g.end) } : { date: ymd() }) }} />

    <WeekStrip />
    <FirstSteps t={t} onCheckIn={() => act('checkIn', 'Checked in', plan || undefined)} />

    <div className="split">
      <div>
        <label className="plan"><b>Plan for today</b><input value={plan} onChange={e => setPlan(e.target.value)} onBlur={savePlan} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} placeholder={inn ? 'What would make today a good day?' : 'Plan for today (saved when you check in)'} /></label>
        <TodayTasks />
        <section className="block"><div className="bhead"><h2>Logged today</h2><span className="cnt2">{t.entries.length}</span></div>
          {t.entries.length ? <div className="entries">{t.entries.map((e: any) => <EntryRow key={e.id} e={e} onEdit={setEdit} onChanged={all} />)}</div>
            : <Empty icon="clock" title="Nothing logged yet" hint="Type what you are doing at the top and press Enter. Or click a time on the right." />}</section>
      </div>
      <aside className="side block" aria-label="Timeline of today"><div className="bhead"><h2>Your day</h2><span className="mute small kbdhint">drag to move or stretch</span><button className="link right" onClick={() => openDay(ymd())}>Open day</button></div>
        <TimeGrid from={ymd()} follow onChanged={all} /></aside>
    </div>

    {edit && <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); all() }} /></Modal>}
    {adding && <Modal title={`Log time, ${fmtDate(adding.date)}`} onClose={() => setAdding(null)}>
      <EntryForm initial={{ local_date: adding.date, minutes: !adding.start && adding.date === ymd() ? gap : 0, ...(adding.start && { presetSession: { date: adding.date, start: adding.start, end: adding.end! } }) }} allowTimer={false} onDone={() => { setAdding(null); all() }} /></Modal>}
  </>)
}
const fmtLocal = (iso: string) => { const d = new Date(iso); return fmtClockSec(parseClock(`${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`)!) }
