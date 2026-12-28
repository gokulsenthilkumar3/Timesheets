import { getDb } from './db'
import { dueReminders, DayState, Rule } from '../core/reminders'
import { localDate } from '../core/time'
import * as api from './api'

const d = (s?: string | null) => (s ? new Date(s) : null)

function buildState(now: Date): DayState {
  const t = api.today()
  // an entry with only a duration has no end time: the moment it was logged counts, or the nudge fires right after logging
  const lastEntry = getDb().prepare(
    `SELECT MAX(COALESCE(end_at, CASE WHEN start_at IS NULL THEN created_at END)) m FROM entry WHERE local_date=? AND deleted_at IS NULL AND is_background=0`).get(localDate(now)) as { m: string | null }
  const fired = getDb().prepare('SELECT reminder_id id, MAX(fired_at) at FROM reminder_fire GROUP BY reminder_id').all() as { id: number; at: string }[]
  return {
    now, dayType: t.day?.day_type ?? 'work', checkedIn: !!t.day?.checkin_at, checkedOut: !!t.day?.checkout_at,
    onBreak: t.onBreak, checkinAt: d(t.day?.checkin_at), lastEntryEnd: d(lastEntry.m),
    timerStartedAt: d(t.running?.start_at), lastFired: Object.fromEntries(fired.map(f => [f.id, new Date(f.at)])),
    snoozedUntil: Object.fromEntries(Object.entries(api.getSnoozes()).map(([k, v]) => [+k, new Date(v)]))
  }
}

/** Rules that are due now; each firing is recorded so it is not repeated. */
export function collectDue(now = new Date()): Rule[] {
  const due = dueReminders(api.listReminders() as unknown as Rule[], buildState(now))
  const ins = getDb().prepare('INSERT INTO reminder_fire(reminder_id,fired_at,outcome) VALUES (?,?,?)')
  for (const r of due) ins.run(r.id, now.toISOString(), 'ignored')
  // tasks with a due time: a negative id tells them apart from the rules
  for (const t of getDb().prepare('SELECT id, title FROM task WHERE remind_at<=? AND completed_at IS NULL AND deleted_at IS NULL').all(now.toISOString()) as { id: number; title: string }[]) {
    getDb().prepare('UPDATE task SET remind_at=NULL WHERE id=?').run(t.id)
    due.push({ id: -t.id, kind: 'custom', label: `Task due: ${t.title}`, time_local: null, interval_min: null, weekdays: '', is_enabled: 1, snooze_min: 10 })
  }
  return due
}
