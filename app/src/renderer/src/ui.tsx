import { createPortal } from 'react-dom'
import { Icon } from './icons'
import { parseClock, fmtClockSec } from '../../core/time'
import { createContext, ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'

export { Icon }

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
/** An empty page says why it is empty and offers the next step (children = buttons). `ghost` draws faint columns behind it: what will be here. */
export function Empty({ icon, title, hint, ghost, children }: { icon: string; title: string; hint?: string; ghost?: boolean; children?: ReactNode }) {
  return <div className={'empty' + (ghost ? ' ghost' : '')}>{ghost && <div className="gbars" aria-hidden="true">{[38, 62, 50, 78, 56, 18, 12, 46, 70, 64, 88, 60, 22, 14, 52, 74, 58, 82, 66].map((h, i) => <i key={i} style={{ height: h + '%' }} />)}</div>}
    <Icon name={icon} size={26} /><b>{title}</b>{hint && <span>{hint}</span>}{children && <div className="eacts">{children}</div>}</div>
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
