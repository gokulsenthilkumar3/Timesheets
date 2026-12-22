import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import { openDb, getDb } from './main/db'
import * as api from './main/api'
const MIN = 60_000, iso = (ms: number) => new Date(ms).toISOString()
beforeEach(() => { openDb(':memory:') })

describe('one-key timer', () => {
  it('does nothing when there is no task yet', () => { expect(api.toggleTimer()).toEqual({ action: 'none' }) })
  it('starts a new session on the most recent task, then stops it', () => {
    const now = Date.now()
    api.saveEntry({ title: 'Older', minutes: 30 })
    const last = api.saveEntry({ title: 'Newest', sessions: [{ start_at: iso(now - 5 * 3600e3), end_at: iso(now - 4 * 3600e3) }] })
    getDb().prepare('UPDATE entry SET updated_at=? WHERE id=?').run(iso(now + 1000), last.id)
    expect(api.toggleTimer()).toEqual({ action: 'started', title: 'Newest' }); expect(api.today().running!.title).toBe('Newest')
    expect(api.toggleTimer()).toEqual({ action: 'stopped', title: 'Newest' }); expect(api.today().running).toBeNull()
    expect(api.entrySessions(last.id)).toHaveLength(2)
  })
})
describe('reminder snooze', () => {
  it('stores a snooze that expires; bounds the minutes', () => {
    api.snoozeReminders([1, 2], 10)
    const s = api.getSnoozes(); expect(Object.keys(s)).toEqual(['1', '2'])
    expect(Date.parse(s[1]) - Date.now()).toBeGreaterThan(9 * MIN); expect(Date.parse(s[1]) - Date.now()).toBeLessThanOrEqual(10 * MIN)
    api.snoozeReminders([3], 99999); expect(Date.parse(api.getSnoozes()[3]) - Date.now()).toBeLessThanOrEqual(240 * MIN)
    getDb().prepare("UPDATE setting SET value=? WHERE key='reminder_snooze'").run(JSON.stringify({ 1: iso(Date.now() - MIN) }))
    expect(api.getSnoozes()).toEqual({})
  })
})
describe('un-archive and short gaps', () => {
  it('archive can be undone', () => {
    api.addLookup('project', 'Old'); const id = api.lists().projects[0].id
    api.archiveLookup('project', id); expect(api.lists().projects).toHaveLength(0)
    api.unarchiveLookup('project', id); expect(api.lists().projects).toHaveLength(1)
    expect(() => api.unarchiveLookup('x; DROP' as any, id)).toThrow(/Bad table/)
  })
  it('shows gaps down to 5 seconds, not 4', () => {
    const D = '2026-12-21', L = (h: number, m: number, s: number) => new Date(2026, 11, 21, h, m, s).toISOString()
    api.setDayTimes(D, '09:00', '10:00')
    api.saveEntry({ title: 'a', sessions: [{ start_at: L(9, 0, 0), end_at: L(9, 20, 0) }] })
    api.saveEntry({ title: 'b', sessions: [{ start_at: L(9, 20, 5), end_at: L(9, 40, 0) }] })      // 5 s gap
    api.saveEntry({ title: 'c', sessions: [{ start_at: L(9, 40, 4), end_at: L(10, 0, 0) }] })      // 4 s gap
    expect(api.dayLog(D).items.filter(i => i.kind === 'gap').map(g => g.seconds)).toEqual([5])
  })
})
