import { CSSProperties, KeyboardEvent as RKey, ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { addDays, parseDue } from '../../core/tasks'
import { durToInput, fmtDur, localDate, parseDurationSec, weekStart } from '../../core/time'
import { hm, useData, ymd } from './hooks'
import { Icon } from './icons'

/** Fields that open a small panel: date, period, project (with suggestions), tags and colour. They replace the browser's own, which look different everywhere. */

// ---------- the floating panel ----------
/** Keeps a panel next to its field, inside the window, whatever scrolls. Fixed, so a dialog's edges do not cut it off. */
function useFloat(anchor: React.RefObject<HTMLElement | null>, open: boolean, want = 340, match = false): CSSProperties {
  const [s, setS] = useState<CSSProperties>({ position: 'fixed', visibility: 'hidden' })
  useLayoutEffect(() => { if (!open) return
    const place = () => { const r = anchor.current?.getBoundingClientRect(); if (!r) return; const below = innerHeight - r.bottom - 12, up = below < Math.min(want, 240) && r.top > below, w = match ? Math.max(r.width, 180) : 0
      setS({ position: 'fixed', left: Math.max(8, Math.min(r.left, innerWidth - (w || 300) - 8)), ...(w && { width: w }), ...(up ? { bottom: innerHeight - r.top + 5 } : { top: r.bottom + 5 }), maxHeight: Math.max(160, Math.min(want + 80, up ? r.top - 12 : below)) }) }
    place(); const o = new ResizeObserver(place); anchor.current && o.observe(anchor.current); addEventListener('scroll', place, true); addEventListener('resize', place); return () => { o.disconnect(); removeEventListener('scroll', place, true); removeEventListener('resize', place) } }, [open])
  return s
}
/** Esc and a click elsewhere close the panel (and only the panel, not the dialog around it). */
function useDismiss(box: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  const c = useRef(close); c.current = close
  useEffect(() => { if (!open) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) c.current() }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); c.current(); box.current?.querySelector<HTMLElement>('button,input')?.focus() } }
    addEventListener('pointerdown', out, true); addEventListener('keydown', esc, true); return () => { removeEventListener('pointerdown', out, true); removeEventListener('keydown', esc, true) } }, [open])
}
/** A named field that is not one plain input, so a click inside its panel does not press the field again (which a label would do). */
export const Field = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => <div className={'fld' + (className ? ' ' + className : '')}><span aria-hidden="true">{label}</span>{children}</div>

// ---------- calendar ----------
const D = (s: string) => new Date(s + 'T12:00'), MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 15).toLocaleDateString([], { month: 'short' }))
const addMonths = (s: string, n: number) => { const d = D(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return localDate(d) }
export const niceDate = (s: string, year = s.slice(0, 4) !== ymd().slice(0, 4)) => D(s).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) })
const shortDate = (s: string, year: boolean) => D(s).toLocaleDateString([], { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) })

function Month({ start, from, to, onPick, min, max, dots }: { start: string; from?: string; to?: string; onPick: (d: string) => void; min?: string; max?: string; dots?: boolean }) {
  const [cur, setCur] = useState(start); const [jump, setJump] = useState(false); const grid = useRef<HTMLDivElement>(null); const today = ymd(), month = cur.slice(0, 7)
  const first = weekStart(month + '-01'), days = Array.from({ length: 42 }, (_, i) => addDays(first, i)).filter((d, i, a) => i < 35 || a[35].slice(0, 7) === month)
  const [logged] = useData<Record<string, number>>('listLoggedDays', dots ? first : '', dots ? addDays(first, 41) : '')
  const moved = useRef(true); useEffect(() => { if (moved.current && !jump) grid.current?.querySelector<HTMLElement>(`[data-d="${cur}"]`)?.focus({ preventScroll: true }) }, [cur, jump])
  const go = (d: string, focus = true) => { moved.current = focus; setCur(d) }; const off = (d: string) => (!!min && d < min) || (!!max && d > max)
  const key = (e: RKey) => { const n = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as any)[e.key]; if (n) { e.preventDefault(); go(addDays(cur, n)) } else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); go(addMonths(cur, (e.key === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1))) } else if (e.key === 'Home') { e.preventDefault(); go(weekStart(cur)) } else if (e.key === 'End') { e.preventDefault(); go(addDays(weekStart(cur), 6)) } }
  return <div className="mcal"><div className="mhead"><button type="button" className="iconbtn" aria-label={jump ? 'Previous year' : 'Earlier month'} onClick={() => go(addMonths(cur, jump ? -12 : -1), false)}><Icon name="chevL" /></button>
    <button type="button" className="btn quiet mname" aria-expanded={jump} title="Choose a month" onClick={() => setJump(!jump)}><span aria-live="polite">{jump ? month.slice(0, 4) : D(month + '-15').toLocaleDateString([], { month: 'long', year: 'numeric' })}</span> <Icon name="chevD" size={14} /></button>
    <button type="button" className="iconbtn" aria-label={jump ? 'Next year' : 'Later month'} onClick={() => go(addMonths(cur, jump ? 12 : 1), false)}><Icon name="chevR" /></button></div>
    {jump ? <div className="mjump">{MONTHS.map((m, i) => { const k = `${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`; return <button type="button" key={m} className={'mday' + (k === month ? ' sel' : '') + (k === today.slice(0, 7) ? ' now' : '')} onClick={() => { setJump(false); go(k + '-01') }}>{m}</button> })}</div>
      : <div className="mgrid" ref={grid} role="group" aria-label="Days" onKeyDown={key}>{['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => <span key={d} className="mwd">{d}</span>)}
        {days.map(d => <button type="button" key={d} data-d={d} tabIndex={d === cur ? 0 : -1} disabled={off(d)} aria-pressed={d === from || d === to} aria-label={D(d).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + (logged?.[d] ? `, ${hm(logged[d])} logged` : '')} title={logged?.[d] ? `${hm(logged[d])} logged` : undefined}
          className={'mday' + (d.slice(0, 7) !== month ? ' out' : '') + (d === today ? ' now' : '') + (d === from || d === to ? ' sel' : from && to && d > from && d < to ? ' mid' : '') + (logged?.[d] ? ' logd' : '')} onClick={() => onPick(d)}>{+d.slice(8)}</button>)}</div>}
  </div>
}

/** One date. Opens on a click anywhere on it; you can also type: fri, tomorrow, +3, 25/12. */
export function DateInput({ value, onChange, label, clear, future, min, max, dots, disabled, text }: { value: string; onChange: (d: string) => void; label: string; clear?: boolean; future?: boolean; min?: string; max?: string; dots?: boolean; disabled?: boolean; text?: string }) {
  const [open, setOpen] = useState(false); const [typed, setTyped] = useState(''); const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null); const style = useFloat(btn, open, 370); useDismiss(box, open, () => setOpen(false))
  const today = ymd(); const pick = (d: string) => { onChange(d); setOpen(false); setTyped(''); btn.current?.focus() }
  const quick: [string, string][] = (future ? [['Today', today], ['Tomorrow', addDays(today, 1)], ['Next Monday', addDays(weekStart(today), 7)]] : [['Today', today], ['Yesterday', addDays(today, -1)], ['Last Monday', weekStart(addDays(today, -7))]]).filter(([, d]) => !(max && d > max) && !(min && d < min)) as [string, string][]
  const read = typed.trim() ? parseDue(typed.trim(), today) : null, usable = read && !(max && read > max) && !(min && read < min) ? read : null
  return <div className="pick" ref={box}><button type="button" ref={btn} className={'dfield' + (value ? '' : ' none')} disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-label={`${label}: ${value ? niceDate(value, true) : 'none'}`} onClick={() => setOpen(!open)}><Icon name="calendar" size={15} /><span>{text ?? (value ? niceDate(value) : 'No date')}</span></button>
    {clear && value && !disabled && <button type="button" className="iconbtn dclear" aria-label={`Clear ${label.toLowerCase()}`} title="Clear" onClick={() => { onChange(''); btn.current?.focus() }}><Icon name="x" size={13} /></button>}
    {open && <div className="float dpanel" role="dialog" aria-label={label} style={style}><Month start={value || today} from={value} onPick={pick} min={min} max={max} dots={dots} />
      <div className="dquick">{quick.map(([l, d]) => <button type="button" key={l} className={'chip' + (d === value ? ' on' : '')} onClick={() => pick(d)}>{l}</button>)}</div>
      <input className="dtype" aria-label="Type a date" placeholder={future ? 'or type: fri, +3, 25/12' : 'or type: 25/12'} value={typed} aria-invalid={!!typed.trim() && !usable || undefined} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (usable) pick(usable) } }} />
      {usable && <span className="mute small">Enter for {niceDate(usable, true)}</span>}</div>}</div>
}

const yearAgo = (d: string) => addDays(addMonths(d, -12), 1), quarter = (d: string) => `${d.slice(0, 4)}-${String(Math.floor((+d.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`
/** The usual periods, always counted from today. */
export const PERIODS: { k: string; label: string; of: (t: string) => [string, string] }[] = [
  { k: 'week', label: 'This week', of: t => [weekStart(t), t] }, { k: 'lastweek', label: 'Last week', of: t => [addDays(weekStart(t), -7), addDays(weekStart(t), -1)] }, { k: '30', label: 'Last 30 days', of: t => [addDays(t, -29), t] },
  { k: 'month', label: 'This month', of: t => [t.slice(0, 8) + '01', t] }, { k: 'lastmonth', label: 'Last month', of: t => [addMonths(t, -1).slice(0, 8) + '01', addDays(t.slice(0, 8) + '01', -1)] }, { k: 'quarter', label: 'This quarter', of: t => [quarter(t), t] },
  { k: 'lastquarter', label: 'Last quarter', of: t => [addMonths(quarter(t), -3), addDays(quarter(t), -1)] }, { k: 'half', label: 'Last 6 months', of: t => [addDays(addMonths(t, -6), 1), t] }, { k: 'year', label: 'This year', of: t => [t.slice(0, 4) + '-01-01', t] }, { k: '365', label: 'Last 12 months', of: t => [yearAgo(t), t] }]
export interface Range { k: string; from: string; to: string }
export const period = (k: string): Range => { const [from, to] = PERIODS.find(p => p.k === k)!.of(ymd()); return { k, from, to } }
/** A period: one of the usual ones, or any two days on the calendar. */
export function RangeInput({ value, onChange, all }: { value: Range; onChange: (r: Range) => void; all?: boolean }) {
  const [open, setOpen] = useState(false); const [a, setA] = useState<string | null>(null); const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null); const style = useFloat(btn, open, 400); const close = () => { setOpen(false); setA(null) }; useDismiss(box, open, close)
  const done = (r: Range) => { onChange(r); close(); btn.current?.focus() }; const y = !!value.from && (value.from.slice(0, 4) !== value.to.slice(0, 4) || value.to.slice(0, 4) !== ymd().slice(0, 4))
  const dates = value.from ? (value.from === value.to ? shortDate(value.to, y) : `${shortDate(value.from, y && value.from.slice(0, 4) !== value.to.slice(0, 4))} – ${shortDate(value.to, y)}`) : ''
  const name = value.k === 'all' ? 'All time' : PERIODS.find(p => p.k === value.k)?.label
  return <div className="pick" ref={box}><button type="button" ref={btn} className="dfield range" aria-haspopup="dialog" aria-expanded={open} aria-label={`Period: ${[name, dates].filter(Boolean).join(', ')}`} onClick={() => (open ? close() : setOpen(true))}><Icon name="range" size={15} />{name && <b>{name}</b>}<span className={name ? 'mute' : ''}>{dates}</span><Icon name="chevD" size={14} /></button>
    {open && <div className="float dpanel rpanel" role="dialog" aria-label="Period" style={style}><div className="rlist">{PERIODS.map(p => <button type="button" key={p.k} className={p.k === value.k ? 'on' : ''} aria-pressed={p.k === value.k} onClick={() => done(period(p.k))}>{p.label}</button>)}{all && <button type="button" className={value.k === 'all' ? 'on' : ''} aria-pressed={value.k === 'all'} onClick={() => done({ k: 'all', from: '', to: '' })}>All time</button>}</div>
      <div><Month start={value.to || ymd()} from={a ?? value.from} to={a ? undefined : value.to} onPick={d => { if (!a) setA(d); else done({ k: 'custom', from: d < a ? d : a, to: d < a ? a : d }) }} /><p className="mute small" aria-live="polite">{a ? `From ${shortDate(a, true)}. Now choose the last day.` : 'Or choose the first and the last day.'}</p></div></div>}</div>
}

// ---------- text with suggestions ----------
export interface Option { name: string; color?: string | null }
/** A text field with a list: pick one, or type a new name. `plain` = no "new" hint. */
export function Combo({ value, onChange, options, placeholder, label, dot, className, plain }: { value: string; onChange: (v: string) => void; options: Option[]; placeholder?: string; label?: string; dot?: boolean; className?: string; plain?: boolean }) {
  const [open, setOpen] = useState(false); const [sel, setSel] = useState(-1); const [all, setAll] = useState(true); const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null); const id = useId(); const style = useFloat(input, open, 260, true); useDismiss(box, open, () => setOpen(false))
  const q = value.trim().toLowerCase(); const list = useMemo(() => (all || !q ? options : options.filter(o => o.name.toLowerCase().includes(q)).sort((a, b) => +b.name.toLowerCase().startsWith(q) - +a.name.toLowerCase().startsWith(q))).slice(0, 50), [options, q, all])
  const exact = options.find(o => o.name.toLowerCase() === q), show = open && (list.length > 0 || (!!q && !exact && !plain)); const pick = (n: string) => { onChange(n); setOpen(false); setSel(-1) }; const start = () => { setAll(true); setSel(-1); setOpen(true) }
  const key = (e: RKey) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) return start(); setSel(s => Math.max(0, Math.min(list.length - 1, s + (e.key === 'ArrowDown' ? 1 : -1)))) } else if (e.key === 'Enter' && show && sel >= 0 && list[sel]) { e.preventDefault(); e.stopPropagation(); pick(list[sel].name) } else if (e.key === 'Tab') setOpen(false) }
  useEffect(() => { if (sel >= 0) document.getElementById(`${id}-${sel}`)?.scrollIntoView({ block: 'nearest' }) }, [sel])
  return <div className={'pick combo' + (dot ? ' hasdot' : '') + (className ? ' ' + className : '')} ref={box}>{dot && <i className="cdot" style={{ background: exact?.color || 'var(--ctl)' }} />}
    <input ref={input} role="combobox" aria-label={label} aria-expanded={show} aria-controls={id} aria-activedescendant={sel >= 0 ? `${id}-${sel}` : undefined} autoComplete="off" spellCheck={false} placeholder={placeholder} value={value} onChange={e => { onChange(e.target.value); setAll(false); setSel(-1); setOpen(true) }} onFocus={start} onMouseDown={() => !open && start()} onBlur={() => setOpen(false)} onKeyDown={key} />
    <Icon name="chevD" size={14} />
    {show && <ul className="float opts" id={id} role="listbox" aria-label={label} style={style} onMouseDown={e => e.preventDefault()}>{list.map((o, i) => <li key={o.name} id={`${id}-${i}`} role="option" aria-selected={i === sel} className={(i === sel ? 'sel' : '') + (o.name === value ? ' cur' : '')} onMouseMove={() => sel !== i && setSel(i)} onClick={e => { e.preventDefault(); pick(o.name) }}>{o.color !== undefined && <i className="cdot" style={{ background: o.color || 'var(--ctl)' }} />}<span className="trunc">{o.name}</span>{o.name === value && <Icon name="check" size={14} />}</li>)}
      {!!q && !exact && !plain && <li className="new"><Icon name="plus" size={14} /> <span className="trunc">New: “{value.trim()}”</span></li>}</ul>}</div>
}
/** Tags as chips. The value stays a comma-separated text, as it is stored in the forms. */
export function TagInput({ value, onChange, options, label = 'Tags' }: { value: string; onChange: (v: string) => void; options: string[]; label?: string }) {
  const parts = value.split(','), text = parts.at(-1)!.trimStart(), tags = parts.slice(0, -1).map(t => t.trim()).filter(Boolean); const [open, setOpen] = useState(false); const [sel, setSel] = useState(-1); const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null); const id = useId(); const style = useFloat(box, open, 220, true); useDismiss(box, open, () => setOpen(false))
  const has = (t: string) => tags.some(x => x.toLowerCase() === t.toLowerCase()); const put = (t: string[], rest = '') => onChange([...t, rest].join(t.length ? ', ' : '')); const add = (t: string) => { const n = t.trim().replace(/^#/, ''); put(n && !has(n) ? [...tags, n] : tags); setSel(-1) }
  const list = options.filter(o => !has(o) && o.toLowerCase().includes(text.trim().toLowerCase().replace(/^#/, ''))).slice(0, 30)
  const word = text.trim().replace(/^#/, ''), fresh = word && !has(word) && !options.some(o => o.toLowerCase() === word.toLowerCase()) ? word : ''
  useEffect(() => { if (value && !value.trimEnd().endsWith(',') && document.activeElement !== input.current) onChange(value.trim() + ', ') }, [])      // tags that were already there start as chips
  const key = (e: RKey) => { if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey && (sel >= 0 || text.trim())) || (e.key === 'Tab' && text.trim())) { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation() } add(sel >= 0 && list[sel] ? list[sel] : text) } else if (e.key === 'Backspace' && !text && tags.length) { e.preventDefault(); put(tags.slice(0, -1)) } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setSel(s => Math.max(0, Math.min(list.length - 1, s + (e.key === 'ArrowDown' ? 1 : -1)))) } }
  return <div className="pick tagin" ref={box} onMouseDown={e => { if (e.target === e.currentTarget) { e.preventDefault(); input.current?.focus() } }}>{tags.map(t => <span className="tchip" key={t}>{t}<button type="button" aria-label={`Remove tag ${t}`} onClick={() => { put(tags.filter(x => x !== t), text); input.current?.focus() }}><Icon name="x" size={12} /></button></span>)}
    <input ref={input} role="combobox" aria-label={label} aria-expanded={open && list.length > 0} aria-controls={id} autoComplete="off" placeholder={tags.length ? '' : 'Type a tag, press Enter'} value={text} onChange={e => { const v = e.target.value; if (v.includes(',')) v.split(',').slice(0, -1).forEach(add); else put(tags, v); setOpen(true); setSel(-1) }} onFocus={() => setOpen(true)} onBlur={() => { setOpen(false); if (text.trim()) add(text) }} onKeyDown={key} />
    {open && (list.length > 0 || fresh) && <ul className="float opts" id={id} role="listbox" aria-label="Tags you have used" style={style} onMouseDown={e => e.preventDefault()}>{list.map((o, i) => <li key={o} role="option" aria-selected={i === sel} className={i === sel ? 'sel' : ''} onMouseMove={() => sel !== i && setSel(i)} onClick={() => add(o)}><Icon name="tag" size={13} /> {o}</li>)}{fresh && <li className="new act" onClick={() => add(text)}><Icon name="plus" size={14} /> <span className="trunc">New tag “{fresh}”: press Enter</span></li>}</ul>}</div>
}

export const COLORS: [string, string][] = [['#5aa2ff', 'Blue'], ['#4fd1c5', 'Teal'], ['#3ecf8e', 'Green'], ['#8bc34a', 'Lime'], ['#f5b84b', 'Amber'], ['#ff9f5a', 'Orange'], ['#ff7a90', 'Red'], ['#e879f9', 'Pink'], ['#b48cff', 'Violet'], ['#94a3b8', 'Grey']]
export function ColorInput({ value, onChange, label }: { value: string; onChange: (c: string) => void; label: string }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null); const style = useFloat(btn, open, 150); useDismiss(box, open, () => setOpen(false))
  return <div className="pick" ref={box}><button type="button" ref={btn} className="swatch" style={{ ['--c' as any]: value || '#94a3b8' }} aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} />
    {open && <div className="float cpanel" role="dialog" aria-label={label} style={style}>{COLORS.map(([c, n]) => <button type="button" key={c} className="swatch" style={{ ['--c' as any]: c }} aria-label={n} title={n} aria-pressed={c === value} onClick={() => { onChange(c); setOpen(false); btn.current?.focus() }}>{c === value && <Icon name="check" size={14} />}</button>)}</div>}</div>
}
/** An on/off setting that takes effect at once. */
export const Switch = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)}><i /></button>

const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 480]
/** A length of time: press one of the usual ones, count hours and minutes up or down, or type it (30, 1h30, 1.5h, 1:30). */
export function LengthInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null); const style = useFloat(input, open, 210); useDismiss(box, open, () => setOpen(false))
  const sec = value.trim() ? parseDurationSec(value) : 0, bad = Number.isNaN(sec), min = bad ? 0 : Math.round(sec / 60); const put = (m: number) => onChange(m > 0 ? durToInput(m * 60) : ''); const tidy = () => { if (value.trim() && !bad) put(min) }
  const step = (d: number) => put(Math.max(0, Math.min(999 * 60, d % 60 ? Math.round((min + d) / 5) * 5 : min + d)))
  const count = (name: string, n: number, d: number) => <div className="lstep" role="group" aria-label={name}><button type="button" className="iconbtn" aria-label={`Fewer ${name}`} disabled={min < d} onClick={() => step(-d)}><b aria-hidden="true">−</b></button><span><b>{n}</b> {name}</span><button type="button" className="iconbtn" aria-label={`More ${name}`} onClick={() => step(d)}><Icon name="plus" size={15} /></button></div>
  return <div className="pick combo" ref={box} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setOpen(false); tidy() } }}>
    <input ref={input} aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-invalid={bad || undefined} autoComplete="off" placeholder="How long?" value={value} onChange={e => onChange(e.target.value)} onFocus={() => setOpen(true)} onMouseDown={() => setOpen(true)} onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); step(e.key === 'ArrowUp' ? 15 : -15) } else if (e.key === 'Enter' && open && !e.ctrlKey) { e.preventDefault(); tidy(); setOpen(false) } }} /><Icon name="chevD" size={14} />
    {open && <div className="float lpanel" role="dialog" aria-label={label} style={style} onMouseDown={e => e.preventDefault()}><div className="lchips">{LENGTHS.map(m => <button type="button" key={m} className={'chip' + (m === min ? ' on' : '')} aria-pressed={m === min} onClick={() => { put(m); setOpen(false) }}>{fmtDur(m * 60).replace(' 00m', '')}</button>)}</div>
      <div className="lsteps">{count('hours', Math.floor(min / 60), 60)}{count('min', min % 60, 5)}</div><div className="row"><span className="mute small">{bad ? 'Try 30, 1h30 or 1.5h' : 'or type 30, 1h30, 1.5h'}</span>{min > 0 && <button type="button" className="link right" onClick={() => { put(0); setOpen(false) }}>Clear</button>}</div></div>}</div>
}
