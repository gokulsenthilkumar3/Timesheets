import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import { openDb, getDb } from './main/db'
import * as api from './main/api'
import { shareTime } from './core/share'

const D = '2026-12-21'
const T = (h: number, m = 0, day = 21) => new Date(2026, 11, day, h, m)
const at = (h: number, m = 0, day = 21) => vi.setSystemTime(T(h, m, day))
const span = (a: number, b: number) => [{ start_at: T(a).toISOString(), end_at: T(b).toISOString() }]
const sec = (id: number) => (getDb().prepare('SELECT seconds s FROM entry WHERE id=?').get(id) as any).s
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); at(18); openDb(':memory:') })
afterEach(() => vi.useRealTimers())

describe('quick switch', () => {
  it('lists a task once however often it was logged; pinned first, then latest', () => {
    const a = api.saveEntry({ title: 'Alpha', project: 'P', sessions: span(9, 10) }); api.saveEntry({ title: 'alpha ', project: 'P', sessions: span(11, 12) })
    api.saveEntry({ title: 'Alpha', project: 'Other', sessions: span(12, 13) }); api.saveEntry({ title: 'Beta', sessions: span(14, 15) })
    expect(api.quickTasks().map(q => `${q.title.trim()}/${q.project}`)).toEqual(['Beta/null', 'Alpha/Other', 'alpha/P'])
    expect(api.togglePin(a.id)).toBe(true); expect(api.quickTasks()[0]).toMatchObject({ project: 'P', pinned: true, todaySec: 7200 })
    expect(api.togglePin(api.quickTasks()[0].id)).toBe(false); expect(api.quickTasks().some(q => q.pinned)).toBe(false)
  })
  it('a pinned task stays even past the limit and after 60 days', () => {
    const old = api.saveEntry({ title: 'Old', local_date: '2026-06-01', minutes: 5 }); expect(api.quickTasks().length).toBe(0); api.togglePin(old.id)
    for (let i = 0; i < 5; i++) api.saveEntry({ title: 'n' + i, minutes: 1 })
    const l = api.quickTasks(3); expect(l).toHaveLength(3); expect(l[0].title).toBe('Old')
  })
  it('switching back and forth keeps one timer and one entry per task', () => {
    at(9); api.startTimer({ title: 'A' }); at(10); api.startTimer({ title: 'B' }); at(11)
    const a = api.quickTasks().find(q => q.title === 'A')!; api.continueEntry(a.id); api.continueEntry(a.id)      // the second click changes nothing
    at(12); const t = api.today(); expect(t.running!.title).toBe('A'); expect(t.entries).toHaveLength(2); expect(t.loggedMin).toBe(180)
    expect(t.entries.find(e => e.title === 'A')!.spans).toHaveLength(2)
  })
})

describe('shared time', () => {
  it('two tasks at once count once: equal split, everywhere', () => {
    const a = api.saveEntry({ title: 'A', project: 'P', sessions: span(10, 12) }), b = api.saveEntry({ title: 'B', project: 'Q', sessions: span(10, 12) })
    expect([sec(a.id), sec(b.id)]).toEqual([3600, 3600]); expect(api.today().loggedMin).toBe(120)
    expect(api.dayLog(D).totals.workedSec).toBe(7200); expect(api.insights(D, D).totalLoggedMin).toBe(120); expect(api.weekGrid(D).grandTotal).toBe(120)
  })
  it('only the overlapping part is shared, and 70/30 applies to it', () => {
    const a = api.saveEntry({ title: 'A', sessions: span(9, 12) }), b = api.saveEntry({ title: 'B', sessions: span(11, 13) })
    api.setShares([{ id: a.id, share: 70 }, { id: b.id, share: 30 }])
    expect(sec(a.id)).toBe(7200 + 2520); expect(sec(b.id)).toBe(3600 + 1080)
    expect(api.dayLog(D).shared).toMatchObject([{ seconds: 3600, tasks: [{ share: 70 }, { share: 30 }] }])
  })
  it('deleting, restoring or moving one task gives the time back to the other', () => {
    const a = api.saveEntry({ title: 'A', sessions: span(10, 12) }), b = api.saveEntry({ title: 'B', sessions: span(10, 12) })
    api.deleteEntry(b.id); expect(sec(a.id)).toBe(7200); api.restoreEntry(b.id); expect(sec(a.id)).toBe(3600)
    api.saveEntry({ id: b.id, title: 'B', sessions: span(13, 14) }); expect(sec(a.id)).toBe(7200)
    api.saveEntry({ id: b.id, title: 'B', sessions: span(10, 12) }); api.saveEntry({ id: b.id, title: 'B', sessions: [], seconds: 600 }); expect(sec(a.id)).toBe(7200)
  })
  it('a running timer shares live with something logged over it', () => {
    at(9); const a = api.startTimer({ title: 'A' }).running!; at(11); api.saveEntry({ title: 'B', sessions: span(10, 11) })
    const t = api.today(); expect(t.loggedMin).toBe(120); expect(t.entries.find(e => e.id === a.id)!.live_sec).toBe(5400)
    api.stopTimer(); expect(sec(a.id)).toBe(5400)
  })
  it('refuses nonsense shares', () => {
    expect(() => api.setShares([{ id: 1, share: 1 }])).toThrow('two'); expect(() => api.setShares([{ id: 1, share: 0 }, { id: 2, share: 0 }])).toThrow('more than 0'); expect(() => api.setShares([{ id: 1, share: NaN }, { id: 2, share: 1 }])).toThrow('0 or more')
  })
  it('random days: the parts always add up to the time covered', () => {
    let s = 7; const r = (n: number) => (s = (s * 1103515245 + 12345) % 2147483648) % n
    for (let k = 0; k < 200; k++) {
      const spans = Array.from({ length: 2 + r(5) }, (_, i) => { const start = r(500) * 1000; return { id: i, entry: r(4), start, end: start + (1 + r(300)) * 1000, weight: r(3) * 10 } })
      const covered = new Set<number>(); for (const x of spans) for (let t = x.start; t < x.end; t += 1000) covered.add(t)
      expect([...shareTime(spans).entry.values()].reduce((a, b) => a + b, 0)).toBe(covered.size)
    }
  })
})

describe('background tasks', () => {
  it('run beside the timer, several at once, and add no hours', () => {
    at(9); api.startTimer({ title: 'Focus' }); api.startTimer({ title: 'Build', project: 'P', is_background: true }); api.startTimer({ title: 'Agent', is_background: true }); at(11)
    const t = api.today(); expect(t.running!.title).toBe('Focus'); expect(t.background.map(b => b.title)).toEqual(['Build', 'Agent']); expect(t.loggedMin).toBe(120)
    const u = api.stopEntry(t.background[0].id); expect(u.background).toHaveLength(1); expect(u.running!.title).toBe('Focus')
    const b = u.entries.find(e => e.title === 'Build')!; expect(b).toMatchObject({ seconds: 0, live_sec: 0, wall_sec: 7200 })
    expect(api.insights(D, D).byProject.map(p => p.name)).toEqual(['(none)']); expect(api.dayLog(D).shared).toEqual([]); expect(api.quickTasks().map(q => q.title)).toEqual(['Focus'])
  })
  it('do not check me in, survive breaks and check-out, and may end the next day', () => {
    at(17); api.startTimer({ title: 'Soak test', is_background: true }); expect(api.today().day!.checkin_at).toBeNull()
    api.checkIn(); at(18); api.startBreak(); api.endBreak(); api.checkOut(); at(8, 0, 22)
    const t = api.today(); expect(t.background).toHaveLength(1); expect(t.running).toBeNull(); api.stopEntry(t.background[0].id)
    expect(api.day(D).entries[0].wall_sec).toBe(15 * 3600); expect(api.day(D).loggedMin).toBe(0)
  })
  it('an entry can be changed to background and back; duration-only is refused', () => {
    const a = api.saveEntry({ title: 'A', sessions: span(10, 12) }), b = api.saveEntry({ title: 'B', sessions: span(10, 12) })
    api.saveEntry({ id: b.id, title: 'B', is_background: true }); expect([sec(a.id), sec(b.id)]).toEqual([7200, 0])
    api.saveEntry({ id: b.id, title: 'B', is_background: false, sessions: span(10, 12) }); expect([sec(a.id), sec(b.id)]).toEqual([3600, 3600])
    expect(() => api.saveEntry({ title: 'C', minutes: 5, is_background: true })).toThrow('start and an end')
  })
  it('a running background task cannot become a second focus timer', () => {
    api.startTimer({ title: 'F' }); const b = api.startTimer({ title: 'B', is_background: true }).background[0]
    expect(() => api.saveEntry({ id: b.id, title: 'B', is_background: false })).toThrow('already running: F'); expect(api.today().running!.title).toBe('F')
  })
})
