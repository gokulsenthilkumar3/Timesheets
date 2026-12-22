import { useCallback, useEffect, useState } from 'react'

export const call = <T = any>(name: string, ...a: unknown[]) => window.ts.call<T>(name, ...a)

/** Load data from the main process; reloads whenever any window changes data. */
export function useData<T>(name: string, ...args: unknown[]): [T | null, () => void] {
  const [d, setD] = useState<T | null>(null)
  const key = JSON.stringify(args)
  const load = useCallback(() => { call<T>(name, ...args).then(setD).catch(console.error) }, [name, key])
  useEffect(() => { load(); return window.ts.onChanged(load) }, [load])
  return [d, load]
}

export const hm = (min: number | null | undefined) => min == null ? '–' : `${Math.floor(Math.abs(min) / 60)}h ${String(Math.round(Math.abs(min) % 60)).padStart(2, '0')}m`
export const hrs = (min: number | null | undefined) => min == null ? '–' : (min / 60).toFixed(1) + ' h'
export const pct = (x: number | null | undefined) => x == null ? '–' : Math.round(x * 100) + '%'
export const clock = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '–'
export function ymd(d = new Date()) { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` }
export function daysAgo(n: number) { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d) }
