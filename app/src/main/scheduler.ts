import { Notification } from 'electron'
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

/** Evaluate all rules and show a toast for each due one. Called every 30s and on resume/unlock. */
export function tick(onClick: (rule: Rule) => void, onFire?: (due: Rule[]) => void) {
  const now = new Date()
  const due = dueReminders(api.listReminders() as unknown as Rule[], buildState(now))
  if (!due.length) return
  // Catch-up (e.g. after sleep): several rules may be due at once -> record all, show ONE combined toast.
  const ins = getDb().prepare('INSERT INTO reminder_fire(reminder_id,fired_at,outcome) VALUES (?,?,?)')
  for (const r of due) ins.run(r.id, now.toISOString(), 'ignored')
  const body = due.map(r => r.label ?? r.kind).join('\n')
  const n = new Notification({ title: 'Timesheets', body })
  n.on('click', () => {
    for (const r of due) getDb().prepare(`UPDATE reminder_fire SET outcome='acted' WHERE id=(SELECT MAX(id) FROM reminder_fire WHERE reminder_id=?)`).run(r.id)
    onClick(due[0])
  })
  n.on('failed', (_e, err) => console.error('Notification failed:', err))
  n.show()
  onFire?.(due)
}
