import { useCallback, useEffect, useState } from 'react'

/** true on the website, false in the desktop app. Global shortcuts, tray, voice, PIN and away detection exist only in the desktop app. */
export const WEB = !!window.ts?.web

export const call = <T = any>(name: string, ...a: unknown[]) => window.ts.call<T>(name, ...a)

/** Turn a rejected IPC call into a visible toast (LOCKED is handled by the lock screen instead). */
export function reportError(e: unknown) {
  const msg = String((e as any)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
  if (msg.includes('LOCKED')) return
  window.dispatchEvent(new CustomEvent('ts-error', { detail: msg }))
}

/** Load data from the main process; reloads whenever any window changes data. */
export function useData<T>(name: string, ...args: unknown[]): [T | null, () => void] {
  const [d, setD] = useState<T | null>(null)
  const key = JSON.stringify(args)
  const load = useCallback(() => { call<T>(name, ...args).then(setD).catch(reportError) }, [name, key])
  useEffect(() => { load(); return window.ts.onChanged(load) }, [load])
  return [d, load]
}

export const hm = (min: number | null | undefined) => min == null ? '–' : `${Math.floor(Math.abs(min) / 60)}h ${String(Math.round(Math.abs(min) % 60)).padStart(2, '0')}m`
/** Like hm, but without a leading "0h". */
export const hms = (min: number) => { const m = Math.round(min); return m < 60 ? `${m}m` : hm(m) }
export const hrs = (min: number | null | undefined) => min == null ? '–' : (min / 60).toFixed(1) + ' h'
export const pct = (x: number | null | undefined) => x == null ? '–' : Math.round(x * 100) + '%'
const p2 = (n: number) => String(n).padStart(2, '0')
/** 24-hour clock, always (never AM/PM, whatever Windows' regional setting says). */
export const clock = (iso?: string | null) => { if (!iso) return '–'; const d = new Date(iso); return `${p2(d.getHours())}:${p2(d.getMinutes())}` }
/** 24-hour clock with seconds. */
export const clockS = (iso?: string | null) => { if (!iso) return '–'; const d = new Date(iso); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}` }
/** Open the Day log page on a date (from the Week grid, Entries, …). */
export const openDay = (date: string) => window.dispatchEvent(new CustomEvent('ts-cmd', { detail: { name: 'openday', detail: date } }))
export function ymd(d = new Date()) { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }
export function daysAgo(n: number) { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d) }

/** minutes -> text the duration parser accepts ("1h30", "45m", "2h"). */
export function minsToInput(min?: number | null) {
  if (!min) return ''
  const h = Math.floor(min / 60), m = Math.round(min % 60)
  return h && m ? `${h}h${String(m).padStart(2, '0')}` : h ? `${h}h` : `${m}m`
}
/** hours with at most 1 decimal, blank for 0 */
export const h1 = (min: number) => (min ? String(Math.round(min / 6) / 10) : '')
export const hhmmLocal = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${p2(d.getHours())}:${p2(d.getMinutes())}` }
export const hhmmssLocal = (iso?: string | null) => clockS(iso) === '–' ? '' : clockS(iso)
export const secOfDayLocal = (iso: string) => { const d = new Date(iso); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() }
export const fmtDate = (d: string) => new Date(d + 'T00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
export const cmd = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent('ts-cmd', { detail: { name, detail } }))
