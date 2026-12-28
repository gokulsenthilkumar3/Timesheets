import { Notification } from 'electron'
import { getDb } from './db'
import { collectDue } from './due'
import type { Rule } from '../core/reminders'

/** Evaluate all rules and show a toast for each due one. Called every 30s and on resume/unlock. */
export function tick(onClick: (rule: Rule) => void, onFire?: (due: Rule[]) => void) {
  // Catch-up (e.g. after sleep): several rules may be due at once -> all are recorded, ONE combined toast is shown.
  const due = collectDue(); if (!due.length) return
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
