/** Pure time helpers. No Electron/DB imports so they stay unit-testable. */

export function pad(n: number): string { return String(n).padStart(2, '0') }

/** Local calendar date (YYYY-MM-DD) - never shifts with UTC. */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** ISO weekday: 1 = Mon .. 7 = Sun. */
export function isoWeekday(d: Date): number { return d.getDay() === 0 ? 7 : d.getDay() }

/** Monday of the week containing the given local date string. */
export function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() - (isoWeekday(dt) - 1))
  return localDate(dt)
}

export function minutesBetween(startIso: string, endIso: string): number {
  return Math.max(0, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000))
}

export interface Span { start_at: string; end_at: string | null }

/** Present minutes = (checkout or now) - checkin - completed breaks (+ open break up to now). */
export function presentMinutes(checkin: string | null, checkout: string | null, breaks: Span[], now: Date = new Date()): number {
  if (!checkin) return 0
  const end = checkout ?? now.toISOString()
  const brk = breaks.reduce((s, b) => s + minutesBetween(b.start_at, b.end_at ?? now.toISOString()), 0)
  return Math.max(0, minutesBetween(checkin, end) - brk)
}

/** Logged / present, 0..n. Returns null if nothing present. */
export function coverage(loggedMin: number, presentMin: number): number | null {
  return presentMin > 0 ? loggedMin / presentMin : null
}

export function fmtHM(min: number): string {
  const m = Math.round(min)
  return `${Math.floor(m / 60)}h ${pad(m % 60)}m`
}

/** 'HH:MM' -> minutes since midnight. */
export function hhmm(s: string): number { const [h, m] = s.split(':').map(Number); return h * 60 + m }
export function minutesOfDay(d: Date): number { return d.getHours() * 60 + d.getMinutes() }

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Parse "90", "1.5h", "1h30", "1h 30m", "45m", "1:30" -> minutes (NaN if invalid). */
export function parseDuration(s: string): number {
  const t = s.trim().toLowerCase()
  if (!t) return NaN
  let m = t.match(/^(\d+):(\d{1,2})$/); if (m) return +m[1] * 60 + +m[2]
  m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*(?:m(?:in(?:ute)?s?)?)?)?$/)
  if (m && (m[1] || m[2])) return Math.round(+(m[1] ?? 0) * 60 + +(m[2] ?? 0))
  m = t.match(/^(\d+(?:\.\d+)?)$/); if (m) return Math.round(+m[1])  // bare number = minutes
  return NaN
}

/** ISO week id like 2026-W52 (weeks start Monday). */
export function isoWeekId(date: string): string {
  const [y, mo, d] = date.split('-').map(Number)
  const dt = new Date(Date.UTC(y, mo - 1, d)); const day = dt.getUTCDay() || 7
  dt.setUTCDate(dt.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1))
  return `${dt.getUTCFullYear()}-W${pad(Math.ceil(((+dt - +yearStart) / 864e5 + 1) / 7))}`
}
