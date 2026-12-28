import { createPortal } from 'react-dom'
import { parseClock, fmtClockSec } from '../../core/time'
import { createContext, ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'

// ---------- icons (stroke icons, 24px grid) ----------
const P: Record<string, string> = {
  pin: 'M12 17v5M9 10.8V4h6v6.8l3 3.2v3H6v-3z', layers: 'M12 2l10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  check: 'M20 6 9 17l-5-5', play: 'M6 4l14 8-14 8z', stop: 'M6 6h12v12H6z', plus: 'M12 5v14M5 12h14', x: 'M18 6 6 18M6 6l12 12',
  coffee: 'M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v3M10 2v3M14 2v3',
  star: 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14', edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3', clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4', chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H3v2a4 4 0 0 0 4 4M17 6h4v2a4 4 0 0 1-4 4',
  book: 'M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4zM4 16a4 4 0 0 1 4-4h12', file: 'M14 3H6v18h12V7zM14 3v4h4',
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4', sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z', undo: 'M3 7v6h6M3 13a9 9 0 1 0 3-7',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z', home: 'M3 11 12 3l9 8v10H3z', chevL: 'm15 18-6-6 6-6', chevR: 'm9 18 6-6-6-6', chevD: 'm6 9 6 6 6-6', flag: 'M5 21V4h13l-2.5 4.5L18 13H5', filter: 'M4 6h16M7 12h10M10 18h4', repeat: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3', chat: 'M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.6A8 8 0 1 1 21 12z',
  cmd: 'M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z', list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM19 11a7 7 0 0 1-14 0M12 18v4M8 22h8',
  more: 'M12 12h.01M5 12h.01M19 12h.01', alert: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z'
}
export function Icon({ name, size = 16, fill = false }: { name: keyof typeof P | string; size?: number; fill?: boolean }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name] ?? ''} /></svg>
}

// ---------- toasts ----------
interface ToastOpts { undo?: () => void; kind?: 'ok' | 'bad' | 'info'; actions?: { label: string; run: () => void }[] }
type ToastFn = (msg: string, opts?: ToastOpts) => void
const ToastCtx = createContext<ToastFn>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string; opts?: ToastOpts }[]>([])
  const id = useRef(0)
  const dismiss = (i: number) => setItems(x => x.filter(t => t.id !== i))
  const toast = useCallback<ToastFn>((msg, opts) => {
    const i = ++id.current; setItems(x => [...x.slice(-3), { id: i, msg, opts }])
    setTimeout(() => dismiss(i), opts?.actions ? 25000 : opts?.undo ? 7000 : 3500)
  }, [])
  useEffect(() => {   // failures nobody handled (rejected promises / IPC errors) must not be silent
    const onErr = (e: Event) => toast('Something went wrong: ' + (e as CustomEvent).detail, { kind: 'bad' })
    const onRej = (e: PromiseRejectionEvent) => { const m = String(e.reason?.message ?? e.reason); if (!m.includes('LOCKED')) toast('Something went wrong: ' + m.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), { kind: 'bad' }) }
    window.addEventListener('ts-error', onErr); window.addEventListener('unhandledrejection', onRej)
    return () => { window.removeEventListener('ts-error', onErr); window.removeEventListener('unhandledrejection', onRej) }
  }, [toast])
  return (<ToastCtx.Provider value={toast}>{children}
    {createPortal(<div className="toasts" role="status" aria-live="polite">
      {items.map(t => <div key={t.id} className={'toast ' + (t.opts?.kind ?? '')}>
        <span>{t.msg}</span>
        {t.opts?.actions?.map(a => <button key={a.label} className="btn" onClick={() => { a.run(); dismiss(t.id) }}>{a.label}</button>)}
        {t.opts?.undo && <button className="link" onClick={() => { t.opts!.undo!(); dismiss(t.id) }}><Icon name="undo" size={13} /> Undo</button>}
        <button className="iconbtn" aria-label="Dismiss" onClick={() => dismiss(t.id)}><Icon name="x" size={13} /></button>
      </div>)}
    </div>, document.body)}</ToastCtx.Provider>)
}

/** Phones and tablets: focusing a field opens the keyboard over the page, so nothing is focused automatically there. */
export const TOUCH = window.matchMedia('(hover: none)').matches

// ---------- modal (focus moves in, is trapped, and returns to the trigger; Esc closes) ----------
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
/** A form inside a Modal calls this with true while it has unsaved changes; closing then asks first. */
export const DirtyCtx = createContext<(dirty: boolean) => void>(() => {})
export function Modal({ title, onClose, children, width = 620 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const dirty = useRef(false); const [ask, setAsk] = useState(false)
  const setDirty = useCallback((d: boolean) => { dirty.current = d }, [])
  const requestClose = useRef(() => {}); requestClose.current = () => { if (dirty.current) setAsk(true); else close.current() }
  const prev = useRef<Element | null>(document.activeElement)   // captured during first render, before anything inside takes focus
  const close = useRef(onClose); close.current = onClose
  const titleId = useId()
  useEffect(() => {
    const el = ref.current!
    const items = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(n => n.offsetParent !== null)
    if (!el.contains(document.activeElement)) { const l = items(); (TOUCH ? el : l.find(n => n.getAttribute('aria-label') !== 'Close') ?? l[0] ?? el).focus({ preventScroll: true }) }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); requestClose.current(); return }
      if (e.key !== 'Tab') return
      const l = items(); if (!l.length) { e.preventDefault(); return }
      const inside = el.contains(document.activeElement)
      if (e.shiftKey && (!inside || document.activeElement === l[0])) { e.preventDefault(); l[l.length - 1].focus() }
      else if (!e.shiftKey && (!inside || document.activeElement === l[l.length - 1])) { e.preventDefault(); l[0].focus() }
    }
    document.addEventListener('keydown', key, true)
    // the page behind a dialog must not be reachable (screen reader virtual cursor, Tab, clicks): make it inert while any dialog is open
    const root = document.getElementById('root'); const n = Number(root?.dataset.modals ?? 0) + 1
    if (root) { root.dataset.modals = String(n); root.inert = true; root.setAttribute('aria-hidden', 'true') }
    return () => { document.removeEventListener('keydown', key, true)
      if (root) { const left = Number(root.dataset.modals ?? 1) - 1; root.dataset.modals = String(left); if (left <= 0) { root.inert = false; root.removeAttribute('aria-hidden'); delete root.dataset.modals } } const p = prev.current as HTMLElement | null; if (p && p !== document.body && document.contains(p)) p.focus() }
  }, [])
  return createPortal(
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && requestClose.current()}>
      <div className="modal" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} style={{ width }}>
        <div className="row" style={{ marginBottom: 12 }}><h2 id={titleId} style={{ margin: 0, fontSize: 17 }}>{title}</h2>
          <button className="iconbtn right" aria-label="Close" onClick={() => requestClose.current()}><Icon name="x" /></button></div>
        {ask && <div className="banner" role="alertdialog" aria-label="Discard changes?"><Icon name="alert" /><span>Discard your unsaved changes?</span>
          <button className="btn" autoFocus onClick={() => setAsk(false)}>Keep editing</button><button className="btn bad" onClick={() => close.current()}>Discard</button></div>}
        <DirtyCtx.Provider value={setDirty}>{children}</DirtyCtx.Provider>
      </div></div>, document.body)
}

// ---------- small pieces ----------
export function Chips<T extends string | number>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return <div className="chips" role="group">{options.map(o => <button key={String(o.v)} className={'chip' + (o.v === value ? ' on' : '')} aria-pressed={o.v === value} onClick={() => onChange(o.v)}>{o.label}</button>)}</div>
}
/** A button that opens a small panel; closes on Esc, a click elsewhere, or (menu) after a choice. */
export function Pop({ label, icon, count, menu, children }: { label: string; icon: string; count?: number; menu?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus() } }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc); return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) } }, [open])
  return <div className="popw" ref={ref}><button type="button" className={'btn quiet' + (count ? ' on' : '')} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={icon} /> {label}{!!count && <span className="cnt2">{count}</span>}</button>
    {open && <div className={'pop' + (menu ? ' menu' : '')} onClick={() => menu && setOpen(false)}>{children}</div>}</div>
}
/** The project's name on its own colour: the one place project colours are used for fill. */
export const Tag = ({ color, children }: { color?: string | null; children: ReactNode }) => <span className="ptag" style={{ ['--c' as any]: color || 'var(--ctl)' }}>{children}</span>
export const Dot = ({ color, size = 9 }: { color?: string | null; size?: number }) =>
  <i className="cdot" style={{ width: size, height: size, background: color || 'var(--mute)' }} />
export function Empty({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return <div className="empty"><Icon name={icon} size={26} /><b>{title}</b>{hint && <span>{hint}</span>}</div>
}

// ---------- 24-hour time input ----------
/**
 * Always 24-hour, independent of Windows' regional settings. Accepts "14", "1430", "14:30", "14:30:15", "2:30pm" and
 * normalises to HH:MM:SS (or HH:MM when seconds=false). Up/Down nudge by a minute (Shift = 15 min, Ctrl = 1 second).
 * onChange fires with a normalised value as soon as the text is a complete time, or with '' when cleared.
 */
export function TimeInput({ value, onChange, seconds = true, disabled, placeholder, className, ...aria }:
  { value: string; onChange: (v: string) => void; seconds?: boolean; disabled?: boolean; placeholder?: string; className?: string } & Record<string, any>) {
  const [t, setT] = useState(value); const [focus, setFocus] = useState(false); const [bad, setBad] = useState(false)
  useEffect(() => { if (!focus) { setT(value); setBad(false) } }, [value, focus])
  const norm = (sec: number) => fmtClockSec(sec, seconds)
  const commit = () => {
    setFocus(false); const x = t.trim()
    if (!x) { setBad(false); setT(''); if (value) onChange(''); return }
    const sec = parseClock(x); if (sec === null) { setBad(true); return }
    const n = norm(sec); setBad(false); setT(n); if (n !== value) onChange(n)
  }
  const nudge = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault(); const cur = parseClock(t) ?? parseClock(value) ?? 0
    const step = e.ctrlKey ? 1 : e.shiftKey ? 900 : 60; const next = (cur + (e.key === 'ArrowUp' ? step : -step) + 86400) % 86400
    setT(norm(next)); onChange(norm(next))
  }
  return <input {...aria} className={className} inputMode="numeric" autoComplete="off" spellCheck={false} disabled={disabled} maxLength={11}
    value={t} placeholder={placeholder ?? (seconds ? 'HH:MM:SS' : 'HH:MM')} aria-invalid={bad || undefined} title={aria.title ?? '24-hour time. Up/Down arrows adjust.'}
    onFocus={() => setFocus(true)} onBlur={commit}
    onChange={e => {
      const v = e.target.value; setT(v); setBad(false)
      // push complete times live so duration fields update while typing ("14:30", "14:30:15", "1430", "143015")
      if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(v) || /^\d{4}(\d{2})?$/.test(v)) { const sec = parseClock(v); if (sec !== null) onChange(norm(sec)) }
    }}
    onKeyDown={e => { nudge(e); if (e.key === 'Enter') commit() }} />
}
