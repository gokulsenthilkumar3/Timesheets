import { localDate, parseDurationSec, weekStart } from './time'

/** Task rules without database or screen, so both sides and the tests share them. */
export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'
export type Bucket = 'late' | 'today' | 'week' | 'month' | 'later' | 'none'
export const BUCKETS: [Bucket, string][] = [['late', 'Delayed'], ['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['later', 'Later'], ['none', 'No due date']]

const at = (d: string) => { const [y, m, x] = d.split('-').map(Number); return new Date(y, m - 1, x) }
export const addDays = (d: string, n: number) => { const t = at(d); t.setDate(t.getDate() + n); return localDate(t) }
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate()
const monthEnd = (d: string) => { const t = at(d); return localDate(new Date(t.getFullYear(), t.getMonth() + 1, 0)) }

export function dueBucket(due: string | null, today: string): Bucket {
  if (!due) return 'none'
  if (due < today) return 'late'
  if (due === today) return 'today'
  if (due <= addDays(weekStart(today), 6)) return 'week'
  return due <= monthEnd(today) ? 'month' : 'later'
}
/** The due date a task gets when it is dropped on a section. undefined = tasks cannot be dropped there. */
export function bucketDate(b: Bucket, today: string): string | null | undefined {
  switch (b) {
    case 'late': return undefined
    case 'today': return today
    case 'week': return addDays(weekStart(today), 6)
    case 'month': return monthEnd(today)
    case 'later': return addDays(monthEnd(today), 1)
    case 'none': return null
  }
}

/** The next date of a repeating task: always after today, so a task that was late does not come back late. */
export function nextDue(due: string, r: Repeat, today: string, repeatDay?: number | null): string {
  const s = at(due); const day = repeatDay ?? s.getDate(); let out = due
  for (let i = 1; out <= today || out <= due; i++) {
    if (r === 'daily') out = due < today ? addDays(today, 1) : addDays(due, i)
    else if (r === 'weekdays') { out = due < today ? addDays(today, i) : addDays(due, i); if ([0, 6].includes(at(out).getDay())) out = due }
    else if (r === 'weekly') out = addDays(due, 7 * i)
    else { const m = s.getMonth() + (r === 'yearly' ? 12 * i : i), y = s.getFullYear() + Math.floor(m / 12); out = localDate(new Date(y, m % 12, Math.min(day, daysIn(y, m % 12)))) }
  }
  return out
}

const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
/** today, tomorrow, fri, +3, 25/12, 25/12/2027, 2026-12-25. null = not a date. */
export function parseDue(text: string, today: string): string | null {
  const t = text.toLowerCase()
  if (t === 'today') return today
  if (t === 'tomorrow' || t === 'tom') return addDays(today, 1)
  if (/^\+\d{1,3}$/.test(t)) return addDays(today, +t.slice(1))
  const w = WD.findIndex(x => t === x || (t.length > 3 && /^(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/.test(t) && t.startsWith(x)))
  if (w >= 0) return addDays(today, ((w - at(today).getDay() + 6) % 7) + 1)      // the next one, never today
  let y: number, m: number, d: number; let x = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (x) [y, m, d] = [+x[1], +x[2], +x[3]]
  else if ((x = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/))) [d, m, y] = [+x[1], +x[2], x[3] ? +x[3] : +today.slice(0, 4)]
  else return null
  const ok = (yy: number) => { const r = new Date(yy, m - 1, d); return r.getMonth() === m - 1 && r.getDate() === d ? localDate(r) : null }
  const r = ok(y); return r && r < today && t.includes('/') && !x[3] ? ok(y + 1) : r      // 5/1 typed in December means next January
}

export interface Quick { title: string; tags: string[]; priority?: number; due_date?: string; estimate_min?: number; assignee?: string }
/** "Fix login #bug !high ^fri ~2h @Ravi": marked words become fields, everything else stays the title. */
export function parseQuick(text: string, today: string): Quick {
  const q: Quick = { title: '', tags: [] }; const rest: string[] = []
  for (const w of text.trim().split(/\s+/)) {
    let m: RegExpMatchArray | null
    if ((m = w.match(/^#(\p{L}[\p{L}\p{N}_-]*)$/u))) q.tags.push(m[1])
    else if ((m = w.match(/^!(high|medium|low)$/i))) q.priority = { low: 1, medium: 2, high: 3 }[m[1].toLowerCase()]!
    else if ((m = w.match(/^@(\p{L}[\p{L}\p{N}_-]*)$/u))) q.assignee = m[1].replace(/_/g, ' ')
    else if ((m = w.match(/^\^(.+)$/)) && parseDue(m[1], today)) q.due_date = parseDue(m[1], today)!
    else if ((m = w.match(/^~(.+)$/)) && parseDurationSec(m[1]) >= 60) q.estimate_min = Math.round(parseDurationSec(m[1]) / 60)
    else rest.push(w)
  }
  q.title = rest.join(' '); return q
}
