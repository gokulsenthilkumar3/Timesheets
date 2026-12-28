import { flushSync } from 'react-dom'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { atLocal, fmtDur, parseSpent } from '../../core/time'
import { interpretSpoken } from '../../core/spoken'
import { EntryForm, Initial, LAST } from './EntryForm'
import { call, clock, useData, ymd } from './hooks'
import { Dot, Icon, Modal, useToast } from './ui'
import { errText } from './TaskForm'
import { DictationStatus, MicButton, useDictation } from './voice'

/** Time since `from`, counting every second. */
export function Elapsed({ from }: { from: string }) {
  const [, tick] = useState(0); useEffect(() => { const i = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(i) }, [])
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(from)) / 1000)), p = (n: number) => String(n).padStart(2, '0')
  return <span className="elapsed">{Math.floor(s / 3600)}:{p(Math.floor(s / 60) % 60)}:{p(s % 60)}</span>
}

/** On every page: what is running, and one line to start the next thing or log something already done.
 *  While a timer runs, that line folds behind "Switch" (everywhere but Today on a wide screen; see .runs in the styles). */
export function TimerBar() {
  const [unfold, setUnfold] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const show = () => flushSync(() => setUnfold(true)), focus = () => { show(); box.current?.querySelector<HTMLInputElement>('.cmain input')?.focus() }      // a hidden field cannot take the focus: unfold first
    window.addEventListener('ts-focus-quicklog', focus); window.addEventListener('ts-dictate', show); return () => { window.removeEventListener('ts-focus-quicklog', focus); window.removeEventListener('ts-dictate', show) }
  }, [])
  const [t] = useData<any>('today'); const toast = useToast(); const stop = (fn: string, msg: string, ...a: unknown[]) => call(fn, ...a).then(() => toast(msg)).catch(e => toast(errText(e), { kind: 'bad' }))
  const run = t?.running, bg: any[] = t?.background ?? []
  return <div ref={box} className={'timerbar' + (run ? ' runs' : '') + (unfold ? ' unfold' : '') + (run || bg.length ? '' : ' idle')}>
    {(run || bg.length > 0) && <div className="nowrow">
      {run && <div className="now" role="group" aria-label="Running timer"><i className="dot" /><Elapsed from={run.start_at} /><span className="nowt" title={`${run.title}, since ${clock(run.start_at)}`}>{run.title}</span>
        <button className="btn swb" aria-expanded={unfold} aria-label="Switch to something else" onClick={() => (unfold ? setUnfold(false) : window.dispatchEvent(new Event('ts-focus-quicklog')))}><Icon name="repeat" size={14} /> <span className="tl">Switch</span></button>
        <button className="btn stop" onClick={() => stop('stopTimer', 'Timer stopped')}><Icon name="stop" size={13} fill /> Stop</button></div>}
      {bg.map(b => <div className="now bg" key={b.id} title="In the background: adds no hours"><Icon name="layers" size={14} /><span className="nowt">{b.title}</span><Elapsed from={b.start_at} /><button className="iconbtn" aria-label={`Stop background task ${b.title}`} title="Stop" onClick={() => stop('stopEntry', 'Background task stopped', b.id)}><Icon name="stop" size={13} fill /></button></div>)}</div>}
    <Composer running={!!run} onDone={() => setUnfold(false)} />
  </div>
}

function Composer({ running, onDone }: { running: boolean; onDone: () => void }) {
  const toast = useToast(); const last = JSON.parse(localStorage.getItem(LAST) ?? '{}'); const id = useId()
  const [lists] = useData<any>('lists'); const [recent] = useData<any[]>('quickTasks', 40)
  const [title, setTitle] = useState(''); const [project, setProject] = useState<string>(last.project ?? ''); const [spent, setSpent] = useState(''); const [err, setErr] = useState('')
  const [open, setOpen] = useState(false); const [sel, setSel] = useState(-1); const [full, setFull] = useState<Initial | null>(null)
  const input = useRef<HTMLInputElement>(null), time = useRef<HTMLInputElement>(null)
  const list = useMemo(() => { const w = title.toLowerCase().split(/\s+/).filter(Boolean); return (recent ?? []).filter(q => !q.running && w.every(x => `${q.title} ${q.project ?? ''}`.toLowerCase().includes(x))).slice(0, 7) }, [recent, title])
  useEffect(() => setSel(-1), [title])
  const mic = useDictation(text => { const r = interpretSpoken(text, (lists?.projects ?? []).map((p: any) => p.name)); if (r.project) setProject(r.project)
    if (r.details) setFull({ title: r.title, details: r.details, minutes: r.minutes, project: r.project ?? project }); else { setTitle(r.title); if (r.minutes) setSpent(Math.round(r.minutes) + 'm') } input.current?.focus() })
  useEffect(() => { const h = () => mic.toggle(); window.addEventListener('ts-dictate', h); return () => window.removeEventListener('ts-dictate', h) })

  const done = () => { setTitle(''); setSpent(''); setErr(''); setOpen(false); onDone() }
  const fail = (m: string, r = input) => { setErr(m); setOpen(false); r.current?.focus() }
  const carryOn = (q: any) => call('continueEntry', q.id).then(() => { toast(`Now on: ${q.title}`, { kind: 'ok' }); done(); input.current?.blur() }).catch(e => fail(errText(e)))
  const go = async () => {
    if (open && sel >= 0 && list[sel]) return carryOn(list[sel])
    if (!title.trim()) return fail(spent ? 'What did you do? Add a short title.' : 'What are you working on? Add a short title.')
    const same = project === (last.project ?? ''); const base = { title: title.trim(), project: project || null, category: same ? last.category || null : null, source: same ? last.source || null : null }
    try {
      if (!spent.trim()) { await call('startTimer', base); toast(`Timer started: ${base.title}`, { kind: 'ok' }) }
      else {
        const p = parseSpent(spent); if (!p) return fail('Time: try 45m, 1h30 or 9:30-10:15', time)
        const day = ymd(); let secs: number
        if ('seconds' in p) { secs = p.seconds; await call('saveEntry', { ...base, seconds: secs, local_date: day }) }
        else { const a = atLocal(day, p.start), b = atLocal(day, p.end); if (b <= a) b.setDate(b.getDate() + 1); secs = (+b - +a) / 1000; await call('saveEntry', { ...base, local_date: day, sessions: [{ start_at: a.toISOString(), end_at: b.toISOString() }] }) }
        toast(`Logged ${fmtDur(secs)} · ${base.title}`, { kind: 'ok' })
      }
      localStorage.setItem(LAST, JSON.stringify({ project, category: base.category ?? '', source: base.source ?? '' })); done()
    } catch (e) { fail(errText(e)) }
  }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setSel(s => Math.min(list.length - 1, s + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(-1, s - 1)) }
    else if (e.key === 'Escape') { if (open) setOpen(false); else { input.current?.blur(); onDone() } } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'm') { e.preventDefault(); mic.toggle() }
  }
  const color = lists?.projects?.find((p: any) => p.name === project)?.color
  return <><form className="composer" onSubmit={e => { e.preventDefault(); go() }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false) }}>
    <div className="cmain micwrap"><input ref={input} value={title} aria-label="What are you working on?" placeholder={running ? 'Switch to something else, or log what you did' : 'What are you working on?'} role="combobox" aria-expanded={open && list.length > 0} aria-controls={id} aria-activedescendant={sel >= 0 ? `${id}-${sel}` : undefined} autoComplete="off" aria-invalid={!!err || undefined}
        onChange={e => { setTitle(e.target.value); setErr(''); setOpen(true) }} onClick={() => setOpen(true)} onKeyDown={key} /><MicButton d={mic} />
      {open && list.length > 0 && <div className="suggest"><div className="shead">Carry on with</div><ul id={id} role="listbox" aria-label="Recent work">{list.map((q, k) => <li key={q.id} id={`${id}-${k}`} role="option" aria-selected={k === sel} className={k === sel ? 'sel' : ''} onMouseEnter={() => setSel(k)} onMouseDown={e => e.preventDefault()} onClick={() => carryOn(q)}>
        <Dot color={q.color} size={8} /><span className="grow trunc">{q.title}</span><span className="mute small">{[q.project, q.todaySec > 0 && `${fmtDur(q.todaySec)} today`].filter(Boolean).join(' · ')}</span>
        <button type="button" tabIndex={-1} className={'iconbtn' + (q.pinned ? ' on' : '')} aria-label={`${q.pinned ? 'Unpin' : 'Pin'} ${q.title}`} title={q.pinned ? 'Unpin' : 'Pin: keep it first'} onClick={e => { e.stopPropagation(); call('togglePin', q.id) }}><Icon name="pin" size={13} fill={q.pinned} /></button></li>)}</ul></div>}</div>
    <label className="cproj"><Dot color={color} size={8} /><span className="sr">Project</span><input list="dl-bar" value={project} placeholder="Project" onChange={e => setProject(e.target.value)} /></label>
    <datalist id="dl-bar">{lists?.projects?.map((p: any) => <option key={p.id} value={p.name} />)}</datalist>
    <input ref={time} className="ctime" aria-label="Time already spent. Leave empty to start a timer" title="Leave empty to start a timer. Or type 45m, 1h30, 9:30-10:15" placeholder="e.g. 45m" value={spent} onChange={e => { setSpent(e.target.value); setErr('') }} />
    <button className={'btn cgo' + (running && !title.trim() && !spent.trim() ? '' : ' pri')}>{spent.trim() ? <><Icon name="plus" /> Log</> : <><Icon name="play" size={13} fill /> {running ? 'Switch' : 'Start timer'}</>}</button>
    <button type="button" className="iconbtn" aria-label="Log with all details" title="Log with all details (dates, sessions, outcome, tags)" onClick={() => setFull({ title, project, seconds: (() => { const p = spent ? parseSpent(spent) : null; return p && 'seconds' in p ? p.seconds : 0 })() })}><Icon name="more" /></button></form>
    {err && <div role="alert" className="cerr">{err}</div>}<DictationStatus d={mic} />
    {full && <Modal title="Log time" onClose={() => setFull(null)}><EntryForm initial={full} onDone={() => { setFull(null); done() }} /></Modal>}</>
}
