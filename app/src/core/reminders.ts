import { hhmm, isoWeekday, minutesOfDay } from './time'

export type ReminderKind = 'checkin' | 'checkout' | 'log_nudge' | 'idle' | 'timer_running' | 'break_over' | 'weekly_review' | 'custom'

export interface Rule {
  id: number; kind: ReminderKind; label: string | null
  time_local: string | null; interval_min: number | null
  weekdays: string; is_enabled: number; snooze_min: number
}

export interface DayState {
  now: Date
  dayType: string                       // work | leave | holiday | ...
  checkedIn: boolean
  checkedOut: boolean
  onBreak: boolean
  checkinAt: Date | null
  lastEntryEnd: Date | null             // most recent finished entry end (or null)
  timerStartedAt: Date | null
  /** last time each rule fired (any day), by rule id */
  lastFired: Record<number, Date | undefined>
  /** if true, a snooze is active until this time for the rule */
  snoozedUntil: Record<number, Date | undefined>
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
const minsSince = (a: Date, now: Date) => (now.getTime() - a.getTime()) / 60000

/**
 * Decide which rules should fire right now. Pure & idempotent given lastFired,
 * so calling it on app launch / resume-from-sleep naturally catches up without spam:
 * fixed-time rules fire at most once per day.
 */
export function dueReminders(rules: Rule[], s: DayState): Rule[] {
  const wd = isoWeekday(s.now)
  const out: Rule[] = []
  for (const r of rules) {
    if (!r.is_enabled) continue
    if (!r.weekdays.split(',').map(Number).includes(wd)) continue
    if (s.dayType !== 'work' && s.dayType !== 'wfh' && s.dayType !== 'travel') continue
    const snooze = s.snoozedUntil[r.id]
    if (snooze && snooze > s.now) continue
    const last = s.lastFired[r.id]
    const nowMin = minutesOfDay(s.now)

    switch (r.kind) {
      case 'checkin':
        if (!s.checkedIn && r.time_local && nowMin >= hhmm(r.time_local) && !(last && sameDay(last, s.now))) out.push(r)
        break
      case 'checkout':
      case 'weekly_review':
        if ((r.kind === 'weekly_review' || (s.checkedIn && !s.checkedOut)) &&
            r.time_local && nowMin >= hhmm(r.time_local) && !(last && sameDay(last, s.now))) out.push(r)
        break
      case 'log_nudge': {
        if (!s.checkedIn || s.checkedOut || s.onBreak || s.timerStartedAt || !r.interval_min) break
        const anchors = [s.checkinAt, s.lastEntryEnd, last && sameDay(last, s.now) ? last : null].filter(Boolean) as Date[]
        const ref = anchors.length ? new Date(Math.max(...anchors.map(d => d.getTime()))) : null
        if (ref && minsSince(ref, s.now) >= r.interval_min) out.push(r)
        break
      }
      case 'timer_running': {
        if (!s.timerStartedAt || !r.interval_min) break
        const ref = last && last > s.timerStartedAt ? last : s.timerStartedAt
        if (minsSince(ref, s.now) >= r.interval_min) out.push(r)
        break
      }
      default: break
    }
  }
  return out
}
