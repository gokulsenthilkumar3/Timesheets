import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import { openDb, getDb } from './main/db'
import * as api from './main/api'

const MIN = 60_000
const iso = (ms: number) => new Date(ms).toISOString()
beforeEach(() => { openDb(':memory:') })
const spans = (entry: number) => getDb().prepare('SELECT start_at, end_at, seconds FROM entry_span WHERE entry_id=? ORDER BY start_at').all(entry) as any[]

/** A timer that has been running for 2 hours, and an away period from 90 to 30 minutes ago. */
function setup() {
  const now = Date.now()
  api.checkIn()
  const e = api.saveEntry({ title: 'Deep work', sessions: [{ start_at: iso(now - 120 * MIN), end_at: null }] })
  const away = { from: now - 90 * MIN, to: now - 30 * MIN }
  api.recordAway(away.from, away.to)
  return { e, away, now }
}

describe('away periods', () => {
  it('are stored until answered, and survive (it is just data in settings)', () => {
    const { away } = setup()
    const p = api.getIdlePending(); expect(p).toHaveLength(1)
    expect(p[0]).toMatchObject({ seconds: 3600, timer: { title: 'Deep work' } }); expect(p[0].start).toBe(iso(away.from))
  })
  it('keep changes nothing and clears the question', () => {
    const { e } = setup(); const id = api.getIdlePending()[0].id
    expect(api.resolveIdle(id, 'keep')).toEqual([]); expect(spans(e.id)).toHaveLength(1); expect(spans(e.id)[0].end_at).toBeNull()
  })
  it('discard splits the running timer around the away time and carries on', () => {
    const { e, away } = setup(); api.resolveIdle(api.getIdlePending()[0].id, 'discard')
    const s = spans(e.id); expect(s).toHaveLength(2)
    expect(s[0]).toMatchObject({ start_at: expect.any(String), end_at: iso(away.from), seconds: 30 * 60 })   // 2h ago -> start of away = 30 min worked
    expect(s[1]).toMatchObject({ start_at: iso(away.to), end_at: null })                                      // running again from the return
    expect(api.today().running!.title).toBe('Deep work')
    api.stopTimer(); const total = (getDb().prepare('SELECT seconds FROM entry WHERE id=?').get(e.id) as any).seconds
    expect(total).toBeGreaterThanOrEqual(30 * 60 + 29 * 60); expect(total).toBeLessThan(30 * 60 + 31 * 60)   // 30 min + ~30 min since the return, NOT 2h
  })
  it('break = discard + an "Away" break the same length', () => {
    const { e } = setup(); api.resolveIdle(api.getIdlePending()[0].id, 'break')
    expect(spans(e.id)).toHaveLength(2)
    const b = getDb().prepare('SELECT label, start_at, end_at FROM day_break').all() as any[]
    expect(b).toHaveLength(1); expect(b[0].label).toBe('Away'); expect(Date.parse(b[0].end_at) - Date.parse(b[0].start_at)).toBe(60 * MIN)
  })
  it('a timer started DURING the away time begins when the user is back', () => {
    const now = Date.now(); api.checkIn()
    const e = api.saveEntry({ title: 'X', sessions: [{ start_at: iso(now - 60 * MIN), end_at: null }] })
    api.recordAway(now - 90 * MIN, now - 30 * MIN); api.resolveIdle(api.getIdlePending()[0].id, 'discard')
    expect(spans(e.id)).toHaveLength(1); expect(spans(e.id)[0].start_at).toBe(iso(now - 30 * MIN))
  })
  it('with no timer: keep leaves it as present time, break records it, discard does nothing', () => {
    const now = Date.now(); api.checkIn()
    api.recordAway(now - 90 * MIN, now - 30 * MIN); api.resolveIdle(api.getIdlePending()[0].id, 'discard')
    expect(getDb().prepare('SELECT COUNT(*) c FROM day_break').get()).toEqual({ c: 0 })
    api.recordAway(now - 90 * MIN, now - 30 * MIN); api.resolveIdle(api.getIdlePending()[0].id, 'break')
    expect(getDb().prepare('SELECT COUNT(*) c FROM day_break').get()).toEqual({ c: 1 })
  })
  it('an away period across midnight: the timer ends, the break is clipped to that day', () => {
    const t = new Date(); const y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1)
    const at = (d: Date, h: number, m = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime()
    api.checkIn()
    getDb().prepare('UPDATE work_day SET checkin_at=?').run(iso(at(y, 9)))     // pretend we checked in yesterday morning
    const e = api.saveEntry({ title: 'Overnight', sessions: [{ start_at: iso(at(y, 20)), end_at: null }] })
    api.recordAway(at(y, 22), at(t, 0, 2))
    api.resolveIdle(api.getIdlePending()[0].id, 'discard')
    const s = spans(e.id); expect(s).toHaveLength(1); expect(s[0].end_at).toBe(iso(at(y, 22))); expect(api.today().running).toBeNull()
  })
  it('rejects unknown actions and unknown ids are harmless', () => {
    setup(); expect(() => api.resolveIdle('x', 'delete' as any)).toThrow(/Bad action/)
    expect(api.resolveIdle('nope', 'discard')).toHaveLength(1)
  })
  it('keeps at most the 5 newest questions', () => {
    const now = Date.now(); for (let i = 0; i < 8; i++) api.recordAway(now - (200 - i * 20) * MIN, now - (190 - i * 20) * MIN)
    expect(api.getIdlePending()).toHaveLength(5)
  })
})

describe('the same absence is never asked twice', () => {
  const T = Date.UTC(2026, 11, 21, 9, 0, 0)
  it('an overlapping event is merged into the pending one (widest span)', () => {
    api.recordAway(T, T + 565_000); const l = api.recordAway(T - 800, T + 580_000)
    expect(l).toHaveLength(1); expect(l[0].seconds).toBe(581); expect(Date.parse(l[0].start)).toBe(T - 800); expect(Date.parse(l[0].end)).toBe(T + 580_000)
  })
  it('separate absences stay separate', () => {
    api.recordAway(T, T + 700_000); const l = api.recordAway(T + 3_600_000, T + 3_600_000 + 900_000); expect(l).toHaveLength(2)
  })
  it('one event bridging two pending ones merges all three', () => {
    api.recordAway(T, T + 700_000); api.recordAway(T + 1_000_000, T + 1_700_000); const l = api.recordAway(T + 500_000, T + 1_200_000)
    expect(l).toHaveLength(1); expect(l[0].seconds).toBe(1700)
  })
})
