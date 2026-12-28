import type { DatabaseSync } from 'node:sqlite'
import { shareTime, ShareResult } from '../core/share'

/** Split one day's focus time between its tasks. `now` = count a running session up to that moment (left out when null). */
export function dayShares(d: DatabaseSync, date: string, now: number | null): ShareResult {
  const rows = d.prepare(`SELECT s.id, s.entry_id, s.start_at, s.end_at, e.share_weight w FROM entry_span s JOIN entry e ON e.id=s.entry_id
    WHERE e.local_date=? AND e.deleted_at IS NULL AND s.is_background=0`).all(date) as any[]
  return shareTime(rows.filter(r => r.end_at || now !== null).map(r => ({ id: r.id, entry: r.entry_id, start: Date.parse(r.start_at), end: r.end_at ? Date.parse(r.end_at) : now!, weight: r.w })))
}

/** An entry's first start and last end follow from its sessions. */
export function refreshEntry(d: DatabaseSync, id: number) {
  const sp = d.prepare('SELECT start_at,end_at FROM entry_span WHERE entry_id=? ORDER BY start_at').all(id) as any[]; if (!sp.length) return false
  const end = sp.some(x => !x.end_at) ? null : sp.reduce((m: string, x) => (x.end_at > m ? x.end_at : m), '')
  d.prepare('UPDATE entry SET start_at=?, end_at=? WHERE id=?').run(sp[0].start_at, end, id); return true
}

/** Store what every timed entry of a day earns. Reports, Week and Insights all read this, so shared time is never counted twice. */
export function recomputeDay(d: DatabaseSync, date: string) {
  const { entry } = dayShares(d, date, null)
  const rows = d.prepare('SELECT DISTINCT e.id, e.seconds FROM entry e JOIN entry_span s ON s.entry_id=e.id WHERE e.local_date=? AND e.deleted_at IS NULL').all(date) as any[]
  const up = d.prepare('UPDATE entry SET seconds=?, minutes=? WHERE id=?')
  for (const r of rows) { const s = entry.get(r.id) ?? 0; if (s !== r.seconds) up.run(s, s / 60, r.id) }
}
