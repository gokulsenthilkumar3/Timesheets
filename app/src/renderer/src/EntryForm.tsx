import { useContext, useEffect, useRef, useState } from 'react'
import { parseDurationSec, parseClock, fmtClockSec, atLocal, fmtDur, durToInput } from '../../core/time'
import { interpretSpoken } from '../../core/spoken'
import { call, useData, ymd, secOfDayLocal, hm } from './hooks'
import { DirtyCtx, Icon, TimeInput, TOUCH, useToast } from './ui'
import { DictationStatus, MicButton, useDictation } from './voice'

export interface Initial { id?: number; title?: string; minutes?: number; seconds?: number; series_days?: number; running_since?: string | null; presetSession?: { date: string; start: string; end: string }; details?: string | null; impact?: string | null; project?: string | null
  category?: string | null; source?: string | null; external_ref?: string | null; is_achievement?: number | boolean; is_background?: number | boolean; local_date?: string
  task_id?: number | null; tags?: string | null; start_at?: string | null; end_at?: string | null }

const LAST = 'ts.last'
const PRESETS = ['15m', '30m', '45m', '1h', '1h30m', '2h']

/** One start→end session in the form. start/end are 24-hour "HH:MM:SS" text; running = a live timer session (no end yet). */
interface Row { key: string; date: string; start: string; end: string; running?: boolean }
let rowKey = 0
const newRow = (date: string, start = '', end = ''): Row => ({ key: 'r' + ++rowKey, date, start, end })
const sec = (t: string) => (t ? parseClock(t) : null)
/** Length of a row in seconds, or null while it is incomplete / backwards. */
const wrap = (a: number, b: number) => (b > a ? b - a : b + 86400 - a)     // an end earlier than the start means it ended after midnight
const rowSecs = (r: Row): number | null => { const a = sec(r.start), b = sec(r.end); return a != null && b != null && a !== b ? wrap(a, b) : null }
const nextDay = (d: string) => { const x = new Date(d + 'T00:00'); x.setDate(x.getDate() + 1); return ymd(x) }

/**
 * compact = the slim quick-log bar (title, duration, project + Log / Start timer, details collapsed).
 * not compact = every field visible (edit dialog, quick-add window).
 */
export function EntryForm({ initial, onDone, compact = false, allowTimer = true, focusSignal, autoFocus = true }:
  { initial?: Initial; onDone?: () => void; compact?: boolean; allowTimer?: boolean; focusSignal?: number; autoFocus?: boolean }) {
  const toast = useToast()
  const [lists] = useData<any>('lists')
  const last = JSON.parse(localStorage.getItem(LAST) ?? '{}')
  const edit = !!initial?.id
  const running = !!initial?.running_since
  const [f, setF] = useState({
    title: initial?.title ?? '', dur: durToInput(initial?.seconds ?? Math.round((initial?.minutes ?? 0) * 60)), details: initial?.details ?? '', impact: initial?.impact ?? '',
    project: initial?.project ?? last.project ?? '', category: initial?.category ?? last.category ?? '', source: initial?.source ?? last.source ?? '',
    ref: initial?.external_ref ?? '', star: !!initial?.is_achievement, date: initial?.local_date ?? ymd(), tags: initial?.tags ?? '', bg: !!initial?.is_background
  })
  const loadedRef = useRef(false)
  const [sessions, setSessions] = useState<Row[]>(() => initial?.presetSession ? [newRow(initial.presetSession.date, initial.presetSession.start, initial.presetSession.end)] : [])
  // an existing entry: load ALL of its task's sessions (it may continue on other days)
  useEffect(() => {
    if (!initial?.id) return; let on = true
    call<any[]>('entrySessions', initial.id).then(ss => { if (on) { loadedRef.current = true; setSessions(ss.map(x => ({ key: 'r' + ++rowKey, date: ymd(new Date(x.start_at)),
      start: fmtClockSec(secOfDayLocal(x.start_at)), end: x.end_at ? fmtClockSec(secOfDayLocal(x.end_at)) : '', running: !x.end_at }))) } }).catch(() => {})
    return () => { on = false }
  }, [initial?.id])
  const [err, setErr] = useState(''); const [bad, setBad] = useState<'title' | 'dur' | null>(null); const [open, setOpen] = useState(!compact)
  const titleRef = useRef<HTMLInputElement>(null); const durRef = useRef<HTMLInputElement>(null)
  /** Show an error, mark the offending field (aria-invalid + aria-describedby) and move focus to it. */
  const fail = (m: string, field: 'title' | 'dur' | null = null) => { setErr(m); setBad(field); (field === 'dur' ? durRef : titleRef).current?.focus() }
  const a11y = (field: 'title' | 'dur') => ({ 'aria-invalid': bad === field || undefined, 'aria-describedby': bad === field ? 'entry-err' : undefined } as const)
  useEffect(() => { if (autoFocus && !TOUCH) titleRef.current?.focus() }, [focusSignal, autoFocus])
  useEffect(() => { if (!compact) return; const h = () => titleRef.current?.focus(); window.addEventListener('ts-focus-quicklog', h); return () => window.removeEventListener('ts-focus-quicklog', h) }, [compact])
  const set = (k: keyof typeof f, v: any) => setF(p => ({ ...p, [k]: v }))

  // Voice: the title mic fills title (+ duration, project and details when they are spoken); the details mic just appends.
  const dTitle = useDictation(text => {
    const r = interpretSpoken(text, (lists?.projects ?? []).map((p: any) => p.name))
    const got: string[] = []
    setF(p => ({ ...p,
      title: p.title.trim() ? `${p.title.trim()} ${r.title}` : r.title,
      dur: !p.dur && r.minutes ? (got.push(hm(r.minutes)), durToInput(Math.round(r.minutes * 60))) : p.dur,
      project: !p.project && r.project ? (got.push(r.project), r.project) : p.project,
      details: r.details ? (got.push('details'), p.details ? `${p.details}\n${r.details}` : r.details) : p.details }))
    if (r.details) setOpen(true)
    toast(`Heard: “${text.length > 90 ? text.slice(0, 90) + '…' : text}”${got.length ? ' · filled ' + got.join(', ') : ''}`, { kind: 'info' })
    titleRef.current?.focus()
  })
  const dDet = useDictation(text => { setF(p => ({ ...p, details: p.details ? `${p.details}\n${text}` : text })); toast('Added to details', { kind: 'info' }) })
  useEffect(() => { const h = () => dTitle.toggle(); window.addEventListener('ts-dictate', h); return () => window.removeEventListener('ts-dictate', h) })

  const timed = sessions.some(r => r.start || r.end)
  const totalSecs = sessions.reduce((t, r) => t + (rowSecs(r) ?? 0), 0)
  const allComplete = sessions.filter(r => r.start || r.end).every(r => r.running || rowSecs(r) != null)
  const upd = (key: string, p: Partial<Row>) => setSessions(prev => prev.map(r => (r.key === key ? { ...r, ...p } : r)))
  const patch0 = (p: Partial<Row>) => setSessions(prev => [{ ...(prev[0] ?? newRow(f.date)), ...p }, ...prev.slice(1)])
  const addRow = () => setSessions(prev => { const last = prev[prev.length - 1]; return [...prev, newRow(last?.date ?? f.date, last?.end && !last.running ? last.end : '')] })

  // quick bar: any two of Start / End / Duration give the third
  const s0 = sessions[0]
  const onStart = (v: string) => {
    patch0({ start: v }); const a = sec(v), b = sec(s0?.end ?? ''), d = parseDurationSec(f.dur)
    if (a != null && b != null && a !== b) set('dur', durToInput(wrap(a, b)))
    else if (a != null && !b && d > 0 && d < 86400) patch0({ start: v, end: fmtClockSec((a + d) % 86400) })
  }
  const onEnd = (v: string) => { patch0({ end: v }); const a = sec(s0?.start ?? ''), b = sec(v); if (a != null && b != null && a !== b) set('dur', durToInput(wrap(a, b))) }
  const onDur = (v: string) => { set('dur', v); const d = parseDurationSec(v), a = sec(s0?.start ?? ''); if (a != null && d > 0 && d < 86400) patch0({ end: fmtClockSec((a + d) % 86400) }) }
  const preset = (p: string) => onDur(p)

  /** Turn the session rows into what the backend stores; null (and an error shown) if something is wrong. */
  function buildSessions(): { start_at: string; end_at: string | null }[] | null {
    const out: { start_at: string; end_at: string | null }[] = []
    for (const r of sessions.filter(x => x.start || x.end)) {
      const date = compact ? f.date : r.date, a = sec(r.start), b = sec(r.end)
      if (a == null) { fail('A session needs a start time in 24-hour format, e.g. 14:00 or 14:00:30.'); return null }
      if (r.running) { out.push({ start_at: atLocal(date, a).toISOString(), end_at: null }); continue }
      if (b == null) { fail('A session needs an end time (or enter a duration after the start).'); return null }
      if (b === a) { fail('Start and end are the same time. Change one of them.'); return null }
      out.push({ start_at: atLocal(date, a).toISOString(), end_at: atLocal(b < a ? nextDay(date) : date, b).toISOString() })     // end before start = after midnight
    }
    return out
  }
  function payload(secs: number, sess: { start_at: string; end_at: string | null }[]) {
    return { id: initial?.id, title: f.title, seconds: secs, sessions: sess.length ? sess : edit ? [] : undefined, details: f.details || null, impact: f.impact || null,
      project: f.project || null, category: f.category || null, source: f.source || null, external_ref: f.ref || null, is_achievement: f.star, is_background: f.bg, local_date: f.date, task_id: initial?.task_id,
      tags: f.tags.split(',').map(x => x.trim()).filter(Boolean) }
  }
  const remember = () => localStorage.setItem(LAST, JSON.stringify({ project: f.project, category: f.category, source: f.source }))
  const reset = () => { setF(p => ({ ...p, title: '', dur: '', details: '', impact: '', ref: '', star: false, tags: '', bg: false })); setSessions([]); if (!TOUCH) titleRef.current?.focus() }

  async function save() {
    setErr(''); setBad(null)
    if (!f.title.trim()) return fail('What did you do? Add a short title.', 'title')
    const sess = buildSessions(); if (!sess) return
    const secs = sess.length ? 0 : f.dur ? parseDurationSec(f.dur) : 0
    if (Number.isNaN(secs)) return fail('Duration: try 90, 1.5h, 1h30, 45m 30s or 1:01:01', 'dur')
    if (f.bg && !sess.length) return fail('A background task needs a start and an end time' + (allowTimer ? ' (or press Timer to start it now).' : '.'))
    if (!edit && !sess.length && secs === 0) return fail('Add a duration, or start and end times (or use Timer).', 'dur')
    const total = sess.length ? sess.reduce((t, x) => t + (x.end_at ? (Date.parse(x.end_at) - Date.parse(x.start_at)) / 1000 : 0), 0) : secs
    try { await call('saveEntry', payload(secs, sess)); remember(); toast(edit ? 'Entry updated' : `Logged ${fmtDur(total)}${f.bg ? ' in the background' : ''} · ${f.title.trim()}`, { kind: 'ok' }); if (!edit) reset(); onDone?.() }
    catch (e: any) { fail(e.message) }
  }
  async function startTimer() {
    setErr(''); setBad(null); if (!f.title.trim()) return fail('What are you starting? Add a short title.', 'title')
    try { await call('startTimer', { ...payload(0, []), sessions: undefined, id: undefined }); remember(); toast(f.bg ? 'Running in the background' : 'Timer started', { kind: 'ok' }); reset(); onDone?.() } catch (e: any) { fail(e.message) }
  }
  // unsaved-changes guard for the dialog this form sits in
  const setDirty = useContext(DirtyCtx); const base = useRef<string | null>(null)
  const snap = JSON.stringify([f, sessions.map(({ key, ...r }) => r)])
  useEffect(() => { if (base.current === null && (!edit || loadedRef.current)) base.current = snap })
  useEffect(() => { if (base.current !== null) setDirty(snap !== base.current) }, [snap])
  const saveRef = useRef(save), timerRef = useRef(startTimer); saveRef.current = save; timerRef.current = startTimer
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); (e.target instanceof HTMLTextAreaElement ? dDet : dTitle).toggle(); return }
    if (e.key !== 'Enter') return
    const ta = e.target instanceof HTMLTextAreaElement
    if (ta && !e.ctrlKey) return
    e.preventDefault()
    setTimeout(() => { if (e.shiftKey && allowTimer && !edit) timerRef.current(); else saveRef.current() }, 0)   // after the field being edited has committed its value
  }

  const opt = (id: string, xs?: any[]) => <datalist id={id}>{xs?.map(x => <option key={x.id} value={x.name} />)}</datalist>
  const details = <>
    <label>Category<input list="dl-c" value={f.category} onChange={e => set('category', e.target.value)} /></label>
    <label>Tracked in<input list="dl-s" value={f.source} onChange={e => set('source', e.target.value)} placeholder="Azure DevOps, Teams…" /></label>
    <label className="full">Impact / outcome (what changed because of it?)<input value={f.impact} onChange={e => set('impact', e.target.value)} placeholder="Optional, but this is what makes reviews easy" /></label>
    {(compact || !timed) && <label>Date<input type="date" value={f.date} onChange={e => set('date', e.target.value)} /></label>}
    <label>Ticket / ref<input value={f.ref} onChange={e => set('ref', e.target.value)} placeholder="AB#1234" /></label>
    <label>Tags (comma separated)<input value={f.tags} onChange={e => set('tags', e.target.value)} /></label>
    <div className="micwrap full"><label>Details<textarea rows={3} value={f.details} onChange={e => set('details', e.target.value)} /></label><MicButton d={dDet} label="Dictate details" /></div>
  </>

  return (
    <div onKeyDown={onKey}>
      {opt('dl-p', lists?.projects)}{opt('dl-c', lists?.categories)}{opt('dl-s', lists?.sources)}
      {compact ? (
        <div className="qlog">
          <div className="micwrap"><label>What did you do / are doing?<input ref={titleRef} {...a11y('title')} value={f.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Fixed stock posting bug in rice mill flow" /></label><MicButton d={dTitle} /></div>
          <label>Duration<input ref={durRef} {...a11y('dur')} value={f.dur} onChange={e => onDur(e.target.value)} placeholder="30m · 1h 5m 30s" /></label>
          <label>Start<TimeInput value={s0?.start ?? ''} onChange={onStart} aria-label="Start time, 24-hour" /></label>
          <label>End<TimeInput value={s0?.end ?? ''} onChange={onEnd} aria-label="End time, 24-hour" /></label>
          <label>Project<input list="dl-p" value={f.project} onChange={e => set('project', e.target.value)} /></label>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button className="btn pri" onClick={save}><Icon name="plus" /> Log</button>
            {allowTimer && !edit && <button className="btn" onClick={startTimer} title="Start timer (Shift+Enter)"><Icon name="play" /> Timer</button>}</div>
        </div>
      ) : (
        <div className="grid">
          <div className="micwrap full"><label>What did you do / are doing?<input ref={titleRef} {...a11y('title')} value={f.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Fixed stock posting bug in rice mill flow" /></label><MicButton d={dTitle} /></div>
          <label>{timed ? 'Total (from the sessions below)' : 'Duration'}<input ref={durRef} {...a11y('dur')} disabled={timed} value={timed ? (allComplete ? durToInput(totalSecs) || '0m' : '') : f.dur} onChange={e => onDur(e.target.value)} placeholder="30m · 1h 5m 30s · 1:01:01" /></label>
          <label>Project<input list="dl-p" value={f.project} onChange={e => set('project', e.target.value)} /></label>
          <div className="full sess">
            <div className="row"><b>Sessions</b><span className="mute small">start → end in 24-hour time; seconds optional. A task can continue on other days: add a session on that date.</span>
              {timed && <b className="right" aria-live="polite">Total {fmtDur(totalSecs)}</b>}</div>
            {(initial?.series_days ?? 1) > 1 && <div className="mute small">This task continues over {initial!.series_days} days; all of its sessions are listed.</div>}
            {sessions.map(r => { const n = rowSecs(r); return <div className="srow" key={r.key}>
              <input type="date" aria-label="Session date" value={r.date} onChange={e => upd(r.key, { date: e.target.value })} />
              <TimeInput value={r.start} onChange={v => upd(r.key, { start: v })} aria-label="Session start, 24-hour" />
              <span aria-hidden="true" className="mute">→</span>
              <TimeInput value={r.end} onChange={v => upd(r.key, { end: v })} disabled={r.running} placeholder={r.running ? 'running' : undefined} aria-label="Session end, 24-hour" />
              <span className="mute srdur">{r.running ? 'running' : n != null ? fmtDur(n) + ((sec(r.end) ?? 0) < (sec(r.start) ?? 0) ? ' (+1 day)' : '') : r.start || r.end ? '…' : ''}</span>
              <button type="button" className="iconbtn danger" aria-label="Remove session" title="Remove session" onClick={() => setSessions(prev => prev.filter(x => x.key !== r.key))}><Icon name="x" size={14} /></button></div> })}
            <button type="button" className="btn" onClick={addRow}><Icon name="plus" /> Add session</button>
          </div>
          {details}
        </div>
      )}
      {compact && open && <div className="grid" style={{ marginTop: 10 }}>{details}</div>}
      {compact && <div className="chips presets" role="group" aria-label="Quick durations"><span className="mute small">Quick duration</span>
        {PRESETS.map(p => <button type="button" key={p} className="chip" onClick={() => preset(p)}>{p}</button>)}</div>}
      <DictationStatus d={dTitle} /><DictationStatus d={dDet} />
      {err && <div id="entry-err" role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
      <div className="row" style={{ marginTop: 10 }}>
        {!compact && <button className="btn pri" onClick={save}>{edit ? 'Save changes' : <><Icon name="plus" /> Log it</>}</button>}
        {!compact && allowTimer && !edit && <button className="btn" onClick={startTimer}><Icon name="play" /> Start timer</button>}
        <label className="inline"><input type="checkbox" checked={f.star} onChange={e => set('star', e.target.checked)} /><Icon name="star" size={14} fill={f.star} /> Achievement</label>
        <label className="inline" title="For a build, a long test run or an AI agent: it runs beside your timer and adds no hours"><input type="checkbox" checked={f.bg} onChange={e => set('bg', e.target.checked)} /><Icon name="layers" size={14} /> Background</label>
        {compact && <button className="btn ghost right" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Fewer details' : 'More details'}</button>}
        {compact && <span className="mute small kbdhint"><kbd>Enter</kbd> log · <kbd>Shift</kbd>+<kbd>Enter</kbd> timer</span>}
      </div>
    </div>
  )
}
