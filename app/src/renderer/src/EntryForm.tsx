import { useEffect, useRef, useState } from 'react'
import { parseDuration } from '../../core/time'
import { call, useData, ymd } from './hooks'

export interface Initial { id?: number; title?: string; minutes?: number; details?: string; impact?: string; project?: string; category?: string
  source?: string; external_ref?: string; is_achievement?: number | boolean; local_date?: string; tags?: string | null }

const LAST = 'ts.last'

/** Shared by Today, Entries (edit) and the Quick-add window. */
export function EntryForm({ initial, onDone, allowTimer = true, focusSignal }: { initial?: Initial; onDone?: () => void; allowTimer?: boolean; focusSignal?: number }) {
  const [lists] = useData<any>('lists')
  const last = JSON.parse(localStorage.getItem(LAST) ?? '{}')
  const edit = !!initial?.id
  const [f, setF] = useState({
    title: initial?.title ?? '', dur: initial?.minutes ? String(initial.minutes) : '', details: initial?.details ?? '', impact: initial?.impact ?? '',
    project: initial?.project ?? last.project ?? '', category: initial?.category ?? last.category ?? '', source: initial?.source ?? last.source ?? '',
    ref: initial?.external_ref ?? '', star: !!initial?.is_achievement, date: initial?.local_date ?? ymd(), tags: initial?.tags ?? ''
  })
  const [err, setErr] = useState(''); const [more, setMore] = useState(edit)
  const titleRef = useRef<HTMLInputElement>(null)
  useEffect(() => { titleRef.current?.focus() }, [focusSignal])
  const set = (k: keyof typeof f, v: any) => setF(p => ({ ...p, [k]: v }))

  const payload = (minutes?: number) => ({
    id: initial?.id, title: f.title, minutes, details: f.details || null, impact: f.impact || null, project: f.project || null,
    category: f.category || null, source: f.source || null, external_ref: f.ref || null, is_achievement: f.star, local_date: f.date,
    tags: f.tags.split(',').map(s => s.trim()).filter(Boolean)
  })
  const remember = () => localStorage.setItem(LAST, JSON.stringify({ project: f.project, category: f.category, source: f.source }))
  const reset = () => setF(p => ({ ...p, title: '', dur: '', details: '', impact: '', ref: '', star: false, tags: '' }))

  async function save() {
    setErr('')
    const minutes = f.dur ? parseDuration(f.dur) : 0
    if (!f.title.trim()) return setErr('What did you do? (title)')
    if (Number.isNaN(minutes)) return setErr('Duration: try 90, 1.5h, 1h30 or 45m')
    if (!edit && minutes === 0) return setErr('Add a duration, or use "Start timer"')
    try { await call('saveEntry', payload(minutes)); remember(); reset(); onDone?.() } catch (e: any) { setErr(e.message) }
  }
  async function startTimer() {
    setErr(''); if (!f.title.trim()) return setErr('What are you starting? (title)')
    try { await call('startTimer', payload()); remember(); reset(); onDone?.() } catch (e: any) { setErr(e.message) }
  }
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && (e.ctrlKey || !(e.target instanceof HTMLTextAreaElement))) { e.preventDefault(); save() } }

  return (
    <div onKeyDown={onKey}>
      <datalist id="dl-p">{lists?.projects.map((x: any) => <option key={x.id} value={x.name} />)}</datalist>
      <datalist id="dl-c">{lists?.categories.map((x: any) => <option key={x.id} value={x.name} />)}</datalist>
      <datalist id="dl-s">{lists?.sources.map((x: any) => <option key={x.id} value={x.name} />)}</datalist>
      <div className="grid">
        <label className="full">What did you do / are doing?<input ref={titleRef} value={f.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Fixed stock posting bug in rice mill flow" /></label>
        <label>Duration<input value={f.dur} onChange={e => set('dur', e.target.value)} placeholder="1h30, 45m, 90" /></label>
        <label>Project<input list="dl-p" value={f.project} onChange={e => set('project', e.target.value)} /></label>
        <label>Category<input list="dl-c" value={f.category} onChange={e => set('category', e.target.value)} /></label>
        <label>Tracked in<input list="dl-s" value={f.source} onChange={e => set('source', e.target.value)} /></label>
        <label className="full">Impact / outcome (what changed because of it?)<input value={f.impact} onChange={e => set('impact', e.target.value)} placeholder="optional, but gold for reviews" /></label>
        {more && <>
          <label>Date<input type="date" value={f.date} onChange={e => set('date', e.target.value)} /></label>
          <label>Ref (ticket id)<input value={f.ref} onChange={e => set('ref', e.target.value)} placeholder="AB#1234" /></label>
          <label>Tags (comma)<input value={f.tags} onChange={e => set('tags', e.target.value)} /></label>
          <label className="full">Details<textarea rows={3} value={f.details} onChange={e => set('details', e.target.value)} /></label>
        </>}
      </div>
      {err && <div style={{ color: 'var(--bad)', marginTop: 8 }}>{err}</div>}
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn pri" onClick={save}>{edit ? 'Save changes' : 'Log it'}</button>
        {!edit && allowTimer && <button className="btn" onClick={startTimer}>▶ Start timer</button>}
        <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><input type="checkbox" checked={f.star} onChange={e => set('star', e.target.checked)} />★ achievement</label>
        <button className="btn right" onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</button>
      </div>
    </div>
  )
}
