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

/**
 * Parse a duration into SECONDS (NaN if invalid). Accepts "90" (minutes), "1.5h", "1h30", "1h 30m", "45m", "30s",
 * "1h 1m 1s", "1 hour 5 minutes 10 seconds", "1:30" (h:mm) and "1:01:01" (h:mm:ss).
 */
export function parseDurationSec(input: string): number {
  const t = input.trim().toLowerCase().replace(/\band\b|,/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return NaN
  let m = t.match(/^(\d+):(\d{1,2}):(\d{1,2})$/); if (m) return +m[1] * 3600 + +m[2] * 60 + +m[3]
  m = t.match(/^(\d+):(\d{1,2})$/); if (m) return +m[1] * 3600 + +m[2] * 60
  const toks = [...t.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]*)/g)]
  if (!toks.length || toks.map(x => x[0]).join('').replace(/\s/g, '') !== t.replace(/\s/g, '')) return NaN
  const seen = new Set<string>(); let total = 0
  for (let i = 0; i < toks.length; i++) {
    const n = +toks[i][1]; let u = toks[i][2]; const last = i === toks.length - 1
    const k = /^h(?:ours?|rs?)?$/.test(u) ? 'h' : /^m(?:in(?:ute)?s?)?$/.test(u) ? 'm' : /^s(?:ec(?:ond)?s?)?$/.test(u) ? 's' : u === '' ? '' : null
    if (k === null) return NaN
    // a bare trailing number means minutes after hours ("1h30") or seconds after minutes ("1m30"); alone it is minutes ("90")
    const unit = k !== '' ? k : toks.length === 1 ? 'm' : last && i > 0 ? (toks[i - 1][2].startsWith('m') ? 's' : 'm') : null
    if (!unit || seen.has(unit) || !Number.isFinite(n)) return NaN
    seen.add(unit); total += n * (unit === 'h' ? 3600 : unit === 'm' ? 60 : 1)
  }
  return Math.round(total)
}
/** Same, in whole minutes (kept for older callers). */
export function parseDuration(s: string): number { const x = parseDurationSec(s); return Number.isNaN(x) ? NaN : Math.round(x / 60) }

/** Flexible 24-hour clock input: "14", "1430", "14:30", "14:30:15", "2:30pm", "9.5"? no. Returns seconds since midnight, or null. */
export function parseClock(input: string): number | null {
  const t = input.trim().toLowerCase().replace(/\./g, ':')
  let m = t.match(/^(\d{1,2})(?::?(\d{2}))?(?::?(\d{2}))?\s*(am|pm|a|p)?$/)
  if (!m) return null
  let h = +m[1]; const mi = m[2] ? +m[2] : 0, se = m[3] ? +m[3] : 0; const ap = m[4]
  if (ap) { if (h < 1 || h > 12) return null; h = (h % 12) + (ap.startsWith('p') ? 12 : 0) }
  if (h > 23 || mi > 59 || se > 59) return null
  return h * 3600 + mi * 60 + se
}
export const fmtClockSec = (sec: number, withSec = true) => `${pad(Math.floor(sec / 3600))}:${pad(Math.floor(sec / 60) % 60)}${withSec ? ':' + pad(sec % 60) : ''}`

/** Whole seconds between two ISO instants (never negative). */
export function secondsBetween(startIso: string, endIso: string): number { return Math.max(0, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 1000)) }

/** Local date + seconds-since-midnight -> Date. */
export function atLocal(date: string, secOfDay: number): Date {
  const [y, mo, d] = date.split('-').map(Number)
  return new Date(y, mo - 1, d, Math.floor(secOfDay / 3600), Math.floor(secOfDay / 60) % 60, secOfDay % 60)
}

/** Split [start,end) at local midnights so each piece belongs to exactly one calendar day. */
export function splitAtMidnight(startIso: string, endIso: string): Array<{ date: string; start: string; end: string }> {
  const out: Array<{ date: string; start: string; end: string }> = []
  let s = new Date(startIso); const e = new Date(endIso)
  while (+s < +e) {
    const next = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1)
    const stop = +next < +e ? next : e
    out.push({ date: localDate(s), start: s.toISOString(), end: stop.toISOString() })
    s = stop
  }
  return out
}

/** 3661 -> "1h 01m 01s", 2700 -> "45m", 2730 -> "45m 30s", 45 -> "45s", 3600 -> "1h 00m", 0 -> "0m". */
export function fmtDur(sec: number): string {
  const t = Math.max(0, Math.round(sec)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60
  if (t === 0) return '0m'
  if (h) return `${h}h ${pad(m)}m${s ? ` ${pad(s)}s` : ''}`
  return `${m ? m + 'm' : ''}${m && s ? ' ' : ''}${s ? s + 's' : ''}`
}
/** Seconds -> text the parser accepts ("1h 1m 1s"). */
export function durToInput(sec: number): string {
  const t = Math.max(0, Math.round(sec)); if (!t) return ''
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60
  return [h && h + 'h', m && m + 'm', s && s + 's'].filter(Boolean).join(' ')
}

/** ISO week id like 2026-W52 (weeks start Monday). */
export function isoWeekId(date: string): string {
  const [y, mo, d] = date.split('-').map(Number)
  const dt = new Date(Date.UTC(y, mo - 1, d)); const day = dt.getUTCDay() || 7
  dt.setUTCDate(dt.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1))
  return `${dt.getUTCFullYear()}-W${pad(Math.ceil(((+dt - +yearStart) / 864e5 + 1) / 7))}`
}

/** Time typed in one box: "45m", "1h30", or a range "9:30-10:15" / "9 to 10". null = not understood. */
export function parseSpent(input: string): { seconds: number } | { start: number; end: number } | null {
  const m = /^\s*([\d:.\sapm]+?)\s*(?:-|–|→|\bto\b)\s*([\d:.\sapm]+?)\s*$/i.exec(input)
  if (m) { const start = parseClock(m[1]), end = parseClock(m[2]); return start === null || end === null || start === end ? null : { start, end } }
  const seconds = parseDurationSec(input); return Number.isNaN(seconds) || seconds <= 0 ? null : { seconds }
}
