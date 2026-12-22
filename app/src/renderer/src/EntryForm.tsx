import { useEffect, useRef, useState } from 'react'
import { parseDuration } from '../../core/time'
import { interpretSpoken } from '../../core/spoken'
import { call, useData, ymd, minsToInput, hhmmLocal, hm } from './hooks'
import { Icon, useToast } from './ui'
import { DictationStatus, MicButton, useDictation } from './voice'

export interface Initial { id?: number; title?: string; minutes?: number; details?: string | null; impact?: string | null; project?: string | null
  category?: string | null; source?: string | null; external_ref?: string | null; is_achievement?: number | boolean; local_date?: string
  tags?: string | null; start_at?: string | null; end_at?: string | null }

const LAST = 'ts.last'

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
  const running = !!(initial?.start_at && !initial?.end_at)
  const [f, setF] = useState({
    title: initial?.title ?? '', dur: minsToInput(initial?.minutes), details: initial?.details ?? '', impact: initial?.impact ?? '',
    project: initial?.project ?? last.project ?? '', category: initial?.category ?? last.category ?? '', source: initial?.source ?? last.source ?? '',
    ref: initial?.external_ref ?? '', star: !!initial?.is_achievement, date: initial?.local_date ?? ymd(), tags: initial?.tags ?? '',
    start: hhmmLocal(initial?.start_at)
  })
  const [err, setErr] = useState(''); const [bad, setBad] = useState<'title' | 'dur' | null>(null); const [open, setOpen] = useState(!compact)
  const titleRef = useRef<HTMLInputElement>(null); const durRef = useRef<HTMLInputElement>(null)
  /** Show an error, mark the offending field (aria-invalid + aria-describedby) and move focus to it. */
  const fail = (m: string, field: 'title' | 'dur' | null = null) => { setErr(m); setBad(field); (field === 'dur' ? durRef : titleRef).current?.focus() }
  const a11y = (field: 'title' | 'dur') => ({ 'aria-invalid': bad === field || undefined, 'aria-describedby': bad === field ? 'entry-err' : undefined } as const)
  useEffect(() => { if (autoFocus) titleRef.current?.focus() }, [focusSignal, autoFocus])
  useEffect(() => { if (!compact) return; const h = () => titleRef.current?.focus(); window.addEventListener('ts-focus-quicklog', h); return () => window.removeEventListener('ts-focus-quicklog', h) }, [compact])
  const set = (k: keyof typeof f, v: any) => setF(p => ({ ...p, [k]: v }))

  // Voice: the title mic fills title (+ duration, project and details when they are spoken); the details mic just appends.
  const dTitle = useDictation(text => {
    const r = interpretSpoken(text, (lists?.projects ?? []).map((p: any) => p.name))
    const got: string[] = []
    setF(p => ({ ...p,
      title: p.title.trim() ? `${p.title.trim()} ${r.title}` : r.title,
      dur: !p.dur && r.minutes ? (got.push(hm(r.minutes)), minsToInput(r.minutes)) : p.dur,
      project: !p.project && r.project ? (got.push(r.project), r.project) : p.project,
      details: r.details ? (got.push('details'), p.details ? `${p.details}\n${r.details}` : r.details) : p.details }))
    if (r.details) setOpen(true)
    toast(`Heard: “${text.length > 90 ? text.slice(0, 90) + '…' : text}”${got.length ? ' · filled ' + got.join(', ') : ''}`, { kind: 'info' })
    titleRef.current?.focus()
  })
  const dDet = useDictation(text => { setF(p => ({ ...p, details: p.details ? `${p.details}\n${text}` : text })); toast('Added to details', { kind: 'info' }) })
  useEffect(() => { const h = () => dTitle.toggle(); window.addEventListener('ts-dictate', h); return () => window.removeEventListener('ts-dictate', h) })

  function payload(minutes?: number) {
    let start_at: string | null = null, end_at: string | null = null
    if (running) { start_at = initial!.start_at!; end_at = null }
    else if (f.start && minutes) { const s = new Date(`${f.date}T${f.start}`); start_at = s.toISOString(); end_at = new Date(+s + minutes * 60000).toISOString() }
    return { id: initial?.id, title: f.title, minutes, start_at, end_at, details: f.details || null, impact: f.impact || null, project: f.project || null,
      category: f.category || null, source: f.source || null, external_ref: f.ref || null, is_achievement: f.star, local_date: f.date,
      tags: f.tags.split(',').map(s => s.trim()).filter(Boolean) }
  }
  const remember = () => localStorage.setItem(LAST, JSON.stringify({ project: f.project, category: f.category, source: f.source }))
  const reset = () => { setF(p => ({ ...p, title: '', dur: '', details: '', impact: '', ref: '', star: false, tags: '', start: '' })); titleRef.current?.focus() }

  async function save() {
    setErr(''); setBad(null)
    const minutes = f.dur ? parseDuration(f.dur) : 0
    if (!f.title.trim()) return fail('What did you do? Add a short title.', 'title')
    if (Number.isNaN(minutes)) return fail('Duration: try 90, 1.5h, 1h30 or 45m', 'dur')
    if (!edit && minutes === 0) return fail('Add a duration (or use Start timer).', 'dur')
    try { await call('saveEntry', payload(running ? 0 : minutes)); remember(); toast(edit ? 'Entry updated' : `Logged ${hm(minutes)} · ${f.title.trim()}`, { kind: 'ok' }); if (!edit) reset(); onDone?.() }
    catch (e: any) { fail(e.message) }
  }
  async function startTimer() {
    setErr(''); setBad(null); if (!f.title.trim()) return fail('What are you starting? Add a short title.', 'title')
    try { await call('startTimer', payload()); remember(); toast('Timer started', { kind: 'ok' }); reset(); onDone?.() } catch (e: any) { fail(e.message) }
  }
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); (e.target instanceof HTMLTextAreaElement ? dDet : dTitle).toggle(); return }
    if (e.key !== 'Enter') return
    const ta = e.target instanceof HTMLTextAreaElement
    if (ta && !e.ctrlKey) return
    e.preventDefault(); if (e.shiftKey && allowTimer && !edit) startTimer(); else save()
  }

  const opt = (id: string, xs?: any[]) => <datalist id={id}>{xs?.map(x => <option key={x.id} value={x.name} />)}</datalist>
  const details = <>
    <label>Category<input list="dl-c" value={f.category} onChange={e => set('category', e.target.value)} /></label>
    <label>Tracked in<input list="dl-s" value={f.source} onChange={e => set('source', e.target.value)} placeholder="Azure DevOps, Teams…" /></label>
    <label className="full">Impact / outcome (what changed because of it?)<input value={f.impact} onChange={e => set('impact', e.target.value)} placeholder="Optional, but this is what makes reviews easy" /></label>
    <label>Date<input type="date" value={f.date} onChange={e => set('date', e.target.value)} /></label>
    <label>Start time (optional)<input type="time" value={f.start} onChange={e => set('start', e.target.value)} /></label>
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
          <label>Duration<input ref={durRef} {...a11y('dur')} value={f.dur} onChange={e => set('dur', e.target.value)} placeholder="1h30 · 45m" /></label>
          <label>Project<input list="dl-p" value={f.project} onChange={e => set('project', e.target.value)} /></label>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <button className="btn pri" onClick={save}><Icon name="plus" /> Log</button>
            {allowTimer && !edit && <button className="btn" onClick={startTimer} title="Start timer (Shift+Enter)"><Icon name="play" /> Timer</button>}</div>
        </div>
      ) : (
        <div className="grid">
          <div className="micwrap full"><label>What did you do / are doing?<input ref={titleRef} {...a11y('title')} value={f.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Fixed stock posting bug in rice mill flow" /></label><MicButton d={dTitle} /></div>
          <label>{running ? 'Duration (timer running)' : 'Duration'}<input ref={durRef} {...a11y('dur')} disabled={running} value={f.dur} onChange={e => set('dur', e.target.value)} placeholder="1h30 · 45m · 90" /></label>
          <label>Project<input list="dl-p" value={f.project} onChange={e => set('project', e.target.value)} /></label>
          {details}
        </div>
      )}
      {compact && open && <div className="grid" style={{ marginTop: 10 }}>{details}</div>}
      <DictationStatus d={dTitle} /><DictationStatus d={dDet} />
      {err && <div id="entry-err" role="alert" style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
      <div className="row" style={{ marginTop: 10 }}>
        {!compact && <button className="btn pri" onClick={save}>{edit ? 'Save changes' : <><Icon name="plus" /> Log it</>}</button>}
        {!compact && allowTimer && !edit && <button className="btn" onClick={startTimer}><Icon name="play" /> Start timer</button>}
        <label className="inline"><input type="checkbox" checked={f.star} onChange={e => set('star', e.target.checked)} /><Icon name="star" size={14} fill={f.star} /> Achievement</label>
        {compact && <button className="btn ghost right" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Fewer details' : 'More details'}</button>}
        {compact && <span className="mute small"><kbd>Enter</kbd> log · <kbd>Shift</kbd>+<kbd>Enter</kbd> timer</span>}
      </div>
    </div>
  )
}
