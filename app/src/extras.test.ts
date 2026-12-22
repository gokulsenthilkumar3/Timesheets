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

describe('input validation (found by the scenario run)', () => {
  it('rejects negative, NaN and over-24h durations', () => {
    expect(() => api.saveEntry({ title: 'n', minutes: -5 })).toThrow(/positive/)
    expect(() => api.saveEntry({ title: 'n', minutes: NaN })).toThrow(/positive/)
    expect(() => api.saveEntry({ title: 'n', minutes: 60 * 24 * 30 })).toThrow(/24 hours/)
    expect(api.saveEntry({ title: 'ok', minutes: 60 * 24 }).seconds).toBe(86400)
  })
  it('rejects impossible dates everywhere a day is created', () => {
    for (const d of ['2026-02-30', '2025-13-45', 'garbage', '', '1850-01-01']) expect(api.isRealDate(d)).toBe(false)
    expect(api.isRealDate('2028-02-29')).toBe(true); expect(api.isRealDate('2027-02-29')).toBe(false)
    expect(() => api.saveEntry({ title: 'x', minutes: 5, local_date: '2026-02-30' })).toThrow(/valid date/)
    expect(() => api.setDayTimes('nope', '09:00', null)).toThrow()
  })
  it('CSV export neutralises spreadsheet formulas but keeps normal text and numbers', () => {
    api.saveEntry({ title: '=HYPERLINK("http://x","y")', minutes: 5 }); api.saveEntry({ title: '+cmd|calc', minutes: 5 }); api.saveEntry({ title: '@SUM(A1)', minutes: 5 }); api.saveEntry({ title: 'plain, "q"', minutes: 5 })
    const csv = api.entriesCsv('2000-01-01', '2100-01-01')
    expect(csv).toContain(`"'=HYPERLINK(""http://x"",""y"")"`); expect(csv).toContain(`"'+cmd|calc"`); expect(csv).toContain(`"'@SUM(A1)"`)
    expect(csv).toContain('"plain, ""q"""'); expect(csv).not.toMatch(/,"=HYPERLINK/)
  })
  it('legacy import skips bad dates and bad hours but keeps good rows', () => {
    const n = api.importLegacyCsv('date,hours,source,project,category,description,impact\n2025-03-03,1.5,ADO,P,Dev,Old work,\n2025-13-45,1,,,,Bad date,\n2025-03-04,abc,,,,Bad hours,\n2025-03-04,-2,,,,Negative,\n2025-03-05,2,,,,Good two,')
    expect(n).toBe(2); expect(api.listEntries({ from: '2025-03-03', to: '2025-03-05' })).toHaveLength(2)
  })
})

describe('stays fast with a lot of data (regression: per-day scans took 2.4 s at 8000 entries)', () => {
  it('2 years / 4000 entries: insights, report, missing days all well under a second', () => {
    const rows = ['date,hours,source,project,category,description,impact']
    for (let i = 0; i < 4000; i++) { const d = new Date(2026, 11, 20); d.setDate(d.getDate() - (i % 730)); rows.push(`${d.toISOString().slice(0, 10)},${0.25 + (i % 8) * 0.25},ADO,P${i % 12},Dev,"Bulk ${i}",`) }
    expect(api.importLegacyCsv(rows.join('\n'))).toBe(4000)
    for (const [name, f] of [['insights', () => api.insights('2025-01-01', '2026-12-31')], ['report', () => api.reportMarkdown('2025-01-01', '2026-12-31')], ['missing', () => api.missingDays('2025-01-01', '2026-12-31')]] as const) {
      const t = Date.now(); f(); expect(Date.now() - t, name).toBeLessThan(1000)
    }
  }, 30000)
})
