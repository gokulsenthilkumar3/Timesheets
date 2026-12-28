import { useEffect, useMemo, useState } from 'react'
import { fmtDur, parseClock, atLocal, fmtClockSec } from '../../../core/time'
import { EntryForm } from '../EntryForm'
import { EntryRow } from '../EntryRow'
import { call, useData, clockS, fmtDate, ymd, secOfDayLocal, reportError } from '../hooks'
import { Dot, Empty, Icon, Modal, TimeInput, useToast } from '../ui'

const shift = (s: string, n: number) => { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() + n); return ymd(d) }
const pos = (iso: string) => Math.max(0, Math.min(100, (secOfDayLocal(iso) / 86400) * 100))
const BREAK_LABELS = ['Lunch', 'Break', 'Tea / coffee', 'Walk', 'Personal']

function BreakModal({ date, brk, preset, onClose, onSaved }: { date: string; brk?: any; preset?: { start: string; end: string }; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [label, setLabel] = useState(brk?.label ?? 'Lunch')
  const [st, setSt] = useState(brk ? clockS(brk.start_at) : preset?.start ?? ''); const [en, setEn] = useState(brk?.end_at ? clockS(brk.end_at) : preset?.end ?? '')
  const [err, setErr] = useState('')
  const save = async () => {
    const a = parseClock(st), b = en ? parseClock(en) : null
    if (a == null) return setErr('Start must be a 24-hour time, e.g. 14:00 or 14:00:30.')
    if (en && b == null) return setErr('End must be a 24-hour time (or leave it empty if the break is still going).')
    if (b != null && b <= a) return setErr('A break must end after it starts.')
    try { await call('saveBreak', { id: brk?.id, date, label, start_at: atLocal(date, a).toISOString(), end_at: b != null ? atLocal(date, b).toISOString() : null }); toast('Break saved', { kind: 'ok' }); onSaved(); onClose() }
    catch (e: any) { setErr(String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')) }
  }
  const remove = async () => { await call('deleteBreak', brk.id); toast('Break removed'); onSaved(); onClose() }
  return <Modal title={brk ? 'Edit break' : 'Add break'} onClose={onClose} width={460}>
    <div className="grid" onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), setTimeout(save, 0))}>
      <label className="full">What was it<input list="dl-brk" value={label} onChange={e => setLabel(e.target.value)} /></label>
      <datalist id="dl-brk">{BREAK_LABELS.map(l => <option key={l} value={l} />)}</datalist>
      <label>From (24-hour)<TimeInput value={st} onChange={setSt} aria-label="Break start" /></label>
      <label>To (24-hour)<TimeInput value={en} onChange={setEn} aria-label="Break end" placeholder="still on" /></label></div>
    {err && <div role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
    <div className="row" style={{ marginTop: 12 }}><button className="btn pri" onClick={save}>Save break</button>
      {brk && <button className="btn bad" onClick={remove}><Icon name="trash" /> Remove</button>}<span className="mute small">Breaks are subtracted from your present time.</span></div>
  </Modal>
}

function TimesModal({ date, day, onClose, onSaved }: { date: string; day: any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [ci, setCi] = useState(day?.checkin_at ? clockS(day.checkin_at) : ''); const [co, setCo] = useState(day?.checkout_at ? clockS(day.checkout_at) : ''); const [err, setErr] = useState('')
  const save = async () => {
    if (ci && parseClock(ci) == null) return setErr('Check-in must be a 24-hour time.'); if (co && parseClock(co) == null) return setErr('Check-out must be a 24-hour time.')
    try { await call('setDayTimes', date, ci ? fmtClockSec(parseClock(ci)!) : null, co ? fmtClockSec(parseClock(co)!) : ''); toast('Day times saved (marked as edited)', { kind: 'ok' }); onSaved(); onClose() }
    catch (e: any) { setErr(String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')) }
  }
  return <Modal title={`Check-in / out · ${fmtDate(date)}`} onClose={onClose} width={440}>
    <div className="grid"><label>Checked in (24-hour)<TimeInput value={ci} onChange={setCi} aria-label="Check-in time" /></label>
      <label>Checked out (24-hour)<TimeInput value={co} onChange={setCo} aria-label="Check-out time" placeholder="not yet" /></label></div>
    {err && <div role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
    <div className="row" style={{ marginTop: 12 }}><button className="btn pri" onClick={save}>Save</button><span className="mute small">Corrected times are flagged as edited in your records.</span></div>
  </Modal>
}

/** Tasks that overlapped: how much of the shared time each one gets. */
function SharedCard({ g, onSaved }: { g: any; onSaved: () => void }) {
  const toast = useToast(); const saved = g.tasks.map((t: any) => t.share)
  const [v, setV] = useState<number[]>(saved); useEffect(() => setV(saved), [saved.join()])
  const set = (k: number, n: number) => setV(p => p.length === 2 ? (k === 0 ? [n, 100 - n] : [100 - n, n]) : p.map((x, i) => (i === k ? n : x)))      // two tasks always add up to 100
  const save = (x: number[]) => call('setShares', g.tasks.map((t: any, i: number) => ({ id: t.id, share: x[i] }))).then(() => { toast('Split saved', { kind: 'ok' }); onSaved() }).catch(reportError)
  return <div className="card" role="group" aria-label="Shared time">
    <div className="row"><Icon name="layers" /><b>Shared time: {fmtDur(g.seconds)}</b><span className="mute small">These tasks overlapped. The time is split, so it counts once in your total.</span></div>
    {g.tasks.map((t: any, i: number) => <div className="row share" key={t.id}><Dot color={t.color} size={9} /><span className="grow">{t.title}{t.project && <span className="pill" style={{ marginLeft: 6 }}>{t.project}</span>}</span>
      <input type="number" min={0} max={100} step={5} aria-label={`Share of ${t.title}, percent`} value={v[i]} onChange={e => set(i, Math.max(0, Math.min(100, Math.round(+e.target.value || 0))))} /><span className="mute">%</span>
      <span className="cnt">counts {fmtDur(t.counted)}</span></div>)}
    {v.join() !== saved.join() ? <div className="row" style={{ marginTop: 8 }}><button className="btn pri" disabled={!v.some(x => x > 0)} onClick={() => save(v)}>Save split</button><button className="btn ghost" onClick={() => setV(saved)}>Cancel</button></div>
      : new Set(saved).size > 1 && <button className="link" onClick={() => save(g.tasks.map(() => 1))}>Split equally</button>}
  </div>
}

/** One calendar day, hour by hour, to the second: work sessions, breaks, unlogged gaps, check-in/out. */
export function Day({ date, onDate }: { date: string; onDate: (d: string) => void }) {
  const [log, reloadLog] = useData<any>('dayLog', date)
  const [day, reloadDay] = useData<any>('day', date)
  const toast = useToast()
  const [edit, setEdit] = useState<any>(null); const [add, setAdd] = useState<{ start: string; end: string } | null>(null)
  const [brk, setBrk] = useState<{ b?: any; preset?: { start: string; end: string } } | null>(null); const [times, setTimes] = useState(false)
  const reload = () => { reloadLog(); reloadDay() }
  const isToday = date === ymd()
  useEffect(() => { if (!isToday) return; const i = setInterval(reload, 15_000); return () => clearInterval(i) }, [isToday, date])
  const entry = (id: number) => day?.entries.find((e: any) => e.id === id)
  const T = log?.totals
  const summary = useMemo(() => !log ? '' : `${log.items.filter((i: any) => i.kind === 'work').length} work sessions, ${log.items.filter((i: any) => i.kind === 'break').length} breaks`, [log])
  const nowTick = new Date().toISOString()
  /** Overlapping tasks each get their own strip of the bar, so one never hides the other. */
  const lane = (w: any) => { if (!(w.seconds - w.counted > 1)) return {}
    const ts = log.shared.find((g: any) => g.tasks.some((t: any) => t.id === w.entry_id))?.tasks ?? []; const k = ts.findIndex((t: any) => t.id === w.entry_id)
    return k < 0 ? {} : { top: `calc(4px + (100% - 8px) * ${k / ts.length})`, bottom: `calc(4px + (100% - 8px) * ${1 - (k + 1) / ts.length})`, borderRadius: 2 } }

  return (<>
    <div className="pagehead"><h1>Day log</h1><span className="sub">{new Date(date + 'T00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
      <div className="right row">
        <button className="iconbtn" aria-label="Previous day" onClick={() => onDate(shift(date, -1))}><Icon name="chevL" /></button>
        <input type="date" aria-label="Pick a date" value={date} max={ymd()} onChange={e => e.target.value && onDate(e.target.value)} />
        <button className="iconbtn" aria-label="Next day" disabled={date >= ymd()} onClick={() => onDate(shift(date, 1))}><Icon name="chevR" /></button>
        <button className="btn" disabled={isToday} onClick={() => onDate(ymd())}>Today</button></div></div>

    {log && <>
      <div className="stats">
        <div className="stat"><span>Checked in</span><b>{log.day?.checkin_at ? clockS(log.day.checkin_at) : '–'}</b>
          <small>{log.day?.checkout_at ? `out ${clockS(log.day.checkout_at)}` : log.day?.checkin_at ? 'still in' : ''} <button className="link" onClick={() => setTimes(true)}>edit</button></small></div>
        <div className="stat"><span>Worked</span><b>{fmtDur(T.workedSec + T.manualSec)}</b><small>{fmtDur(T.workedSec)} timed{T.manualSec ? ` + ${fmtDur(T.manualSec)} without times` : ''}</small></div>
        <div className="stat"><span>Breaks</span><b>{fmtDur(T.breakSec)}</b></div>
        <div className="stat"><span>Not logged</span><b style={{ color: T.gapSec > 1800 ? 'var(--warn)' : undefined }}>{fmtDur(T.gapSec)}</b><small>between check-in and out</small></div>
        <div className="stat"><span>Present</span><b>{fmtDur(T.presentSec)}</b></div></div>

      <div className="card">
        <div className="clock24" role="img" aria-label={`24-hour view of ${fmtDate(date)}: ${summary}`}>
          {log.items.filter((i: any) => i.kind === 'gap').map((g: any, k: number) => <div key={'g' + k} className="c24 gap" style={{ left: pos(g.start) + '%', width: Math.max(0.2, pos(g.end) - pos(g.start)) + '%' }} />)}
          {log.items.filter((i: any) => i.kind === 'break').map((b: any) => <div key={'b' + b.break_id} className="c24 brk" title={`${b.label || 'Break'} ${clockS(b.start)}–${b.end ? clockS(b.end) : 'now'}`} style={{ left: pos(b.start) + '%', width: Math.max(0.2, pos(b.end ?? nowTick) - pos(b.start)) + '%' }} />)}
          {log.items.filter((i: any) => i.kind === 'work').map((w: any) => <div key={'w' + w.span_id} className="c24 work" title={`${w.title} ${clockS(w.start)}–${w.end ? clockS(w.end) : 'now'}`} style={{ left: pos(w.start) + '%', width: Math.max(0.2, pos(w.end ?? nowTick) - pos(w.start)) + '%', background: w.color || 'var(--acc)', ...lane(w) }} />)}
          {log.items.filter((i: any) => i.kind === 'background').map((w: any) => { const end = w.end ?? nowTick, a = pos(w.start), b = ymd(new Date(end)) > date ? 100 : pos(end)
            return <div key={'bg' + w.span_id} className="c24 bgt" title={`${w.title} (background) ${clockS(w.start)}–${w.end ? clockS(w.end) : 'now'}`} style={{ left: a + '%', width: Math.max(0.2, b - a) + '%', background: w.color || 'var(--acc)' }} /> })}
          {isToday && <div className="c24 now" style={{ left: pos(nowTick) + '%' }} />}
        </div>
        <div className="c24ticks" aria-hidden="true">{[0, 3, 6, 9, 12, 15, 18, 21, 24].map(h => <span key={h} style={{ left: (h / 24) * 100 + '%' }}>{String(h % 24).padStart(2, '0')}</span>)}</div>
        <div className="row small mute" style={{ marginTop: 6 }}><span>solid = work</span><span>hatched = break</span><span>outline = present but not logged</span>{log.items.some((i: any) => i.kind === 'background') && <span>thin line = background</span>}</div>
      </div>

      {log.shared.map((g: any) => <SharedCard key={g.tasks.map((t: any) => t.id).join('-')} g={g} onSaved={reload} />)}
      {log.clashes > 0 && <div className="banner"><Icon name="alert" /><span><b>Some work overlaps a break</b> (marked “during a break” below). It still counts as worked; adjust the times if that is not what you meant.</span></div>}
      <div className="row" style={{ margin: '4px 0 8px' }}>
        <h2 className="sec" style={{ margin: 0 }}>Timeline</h2>
        <span className="right row">
          <button className="btn" onClick={() => setAdd({ start: '', end: '' })}><Icon name="plus" /> Add work</button>
          <button className="btn" onClick={() => setBrk({})}><Icon name="coffee" /> Add break</button></span></div>

      {!log.items.length && !log.manual.length ? <div className="card"><Empty icon="clock" title="Nothing recorded on this day" hint="Use “Add work” to log what you did, with start and end times." /></div> :
        <ol className="dlog" aria-label="Timeline, earliest first">
          {log.items.map((i: any, k: number) => {
            const t = <span className="tm">{clockS(i.start)}{i.end ? <> <span aria-hidden="true">→</span><span className="sr"> to </span> {clockS(i.end)}</> : i.running ? <> → <i className="dot" /> now</> : ''}</span>
            if (i.kind === 'checkin' || i.kind === 'checkout') return <li key={k} className="dmark"><span className="tm">{clockS(i.start)}</span><span className="mute"><Icon name={i.kind === 'checkin' ? 'play' : 'check'} size={13} /> {i.kind === 'checkin' ? 'Checked in' : 'Checked out'}</span></li>
            if (i.kind === 'gap') return <li key={k} className="dgap">{t}<span className="dd">{fmtDur(i.seconds)}</span>
              <span className="mute">Not logged</span>
              <span className="acts2"><button className="btn" onClick={() => setAdd({ start: clockS(i.start), end: clockS(i.end) })}>Log work</button>
                <button className="btn ghost" onClick={() => setBrk({ preset: { start: clockS(i.start), end: clockS(i.end) } })}>It was a break</button></span></li>
            if (i.kind === 'break') return <li key={k} className="dbrk">{t}<span className="dd">{fmtDur(i.seconds)}</span>
              <span><Icon name="coffee" size={14} /> <b>{i.label || 'Break'}</b>{i.clash && <span className="pill" style={{ color: 'var(--warn)' }}>overlaps work</span>}{i.running && <span className="pill">on now</span>}</span>
              <span className="acts2"><button className="iconbtn" aria-label={`Edit ${i.label || 'break'}`} title="Edit break" onClick={() => setBrk({ b: log && { id: i.break_id, label: i.label, start_at: i.start, end_at: i.end } })}><Icon name="edit" /></button></span></li>
            return <li key={k} className="dwork">{t}<span className="dd">{fmtDur(i.seconds)}</span>
              <span><Dot color={i.color} size={9} /> <button className="rowtitle" onClick={() => { const e = entry(i.entry_id); e ? setEdit(e) : toast('Open it from Entries', { kind: 'info' }) }}><span className="sr">Edit </span>{i.title}</button>
                {i.project && <span className="pill">{i.project}</span>}{i.kind === 'background' && <span className="pill"><Icon name="layers" size={12} /> background, adds no hours</span>}{i.kind === 'work' && i.seconds - i.counted > 1 && <span className="pill">shared, counts {fmtDur(i.counted)}</span>}{i.clash && <span className="pill" style={{ color: 'var(--warn)' }}>during a break</span>}{i.series_days > 1 && <span className="pill" title="This task continues on other days">↔ {i.series_days} days</span>}{i.starred && <Icon name="star" size={13} fill />}</span>
              <span className="acts2"><button className="iconbtn" aria-label={`Edit ${i.title}`} title="Edit entry" onClick={() => { const e = entry(i.entry_id); e && setEdit(e) }}><Icon name="edit" /></button></span></li>
          })}</ol>}

      {log.manual.length > 0 && <><h2 className="sec" style={{ marginTop: 18 }}>Logged without start/end times</h2>
        <div className="entries">{log.manual.map((m: any) => { const e = entry(m.entry_id); return e ? <EntryRow key={m.entry_id} e={e} onEdit={setEdit} onChanged={reload} /> : null })}</div></>}
    </>}

    {edit && <Modal title="Edit entry" onClose={() => setEdit(null)}><EntryForm initial={edit} allowTimer={false} onDone={() => { setEdit(null); reload() }} /></Modal>}
    {add && <Modal title={`Add work · ${fmtDate(date)}`} onClose={() => setAdd(null)}><EntryForm initial={{ local_date: date, presetSession: { date, start: add.start, end: add.end } }} allowTimer={false} onDone={() => { setAdd(null); reload() }} /></Modal>}
    {brk && <BreakModal date={date} brk={brk.b} preset={brk.preset} onClose={() => setBrk(null)} onSaved={reload} />}
    {times && <TimesModal date={date} day={log?.day} onClose={() => setTimes(false)} onSaved={reload} />}
  </>)
}
export { reportError }
