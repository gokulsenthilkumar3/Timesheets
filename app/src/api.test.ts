import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import { openDb } from './main/db'
import * as api from './main/api'

beforeEach(() => { openDb(':memory:') })

describe('api (in-memory sqlite)', () => {
  it('check-in/out, entries and day stats', () => {
    api.checkIn('plan')
    api.saveEntry({ title: 'Fix bug', minutes: 90, project: 'EverGreen', category: 'Dev', source: 'Azure DevOps', impact: 'unblocked', is_achievement: true, tags: ['bug', 'prod'] })
    const t = api.today()
    expect(t.loggedMin).toBe(90); expect(t.entries[0].tags).toBe('bug,prod'); expect(t.day!.planned_note).toBe('plan')
    api.checkOut('done', 4)
    expect(api.today().day!.checkout_at).toBeTruthy()
  })
  it('only one timer runs; check-out stops it', () => {
    api.startTimer({ title: 'A' }); api.startTimer({ title: 'B' })
    const t = api.today()
    expect(t.entries.filter(e => !e.end_at && e.start_at)).toHaveLength(1)
    expect(t.running!.title).toBe('B')
    api.checkOut(); expect(api.today().running).toBeNull()
  })
  it('DB enforces single running timer', () => {
    api.startTimer({ title: 'A' })
    expect(() => api.saveEntry({ title: 'rogue', start_at: new Date().toISOString(), end_at: null })).toThrow()
  })
  it('soft delete, restore, search, filter', () => {
    const e = api.saveEntry({ title: 'Write release notes', project: 'X', minutes: 30 })
    expect(api.listEntries({ q: 'releas' })).toHaveLength(1)
    api.deleteEntry(e.id as number); expect(api.listEntries({})).toHaveLength(0); expect(api.listEntries({ trash: true })).toHaveLength(1)
    api.restoreEntry(e.id as number); expect(api.listEntries({ project: 'X' })).toHaveLength(1)
  })
  it('title is required', () => expect(() => api.saveEntry({ title: ' ' })).toThrow())
  it('break handling', () => {
    api.checkIn(); api.startBreak(); expect(api.today().onBreak).toBe(true); api.endBreak(); expect(api.today().onBreak).toBe(false)
  })
  it('insights compute averages and breakdowns', () => {
    for (const [date, h] of [['2026-12-14', 8], ['2026-12-15', 9]] as const) {
      api.saveEntry({ title: 't', local_date: date, minutes: h * 50, project: 'P', category: 'Dev' })
    }
    const r = api.insights('2026-12-01', '2026-12-31')
    expect(r.byProject[0].name).toBe('P'); expect(r.byProject[0].minutes).toBe(850)
  })
  it('imports legacy csv', () => {
    const n = api.importLegacyCsv('date,hours,source,project,category,description,impact\n"2026-12-01","2.5","Teams","P","Meeting","Sync, with team","ok"\n')
    expect(n).toBe(1); expect(api.listEntries({})[0].minutes).toBe(150); expect(api.listEntries({})[0].title).toBe('Sync, with team')
  })
  it('report renders', () => {
    api.saveEntry({ title: 'Shipped', minutes: 60, project: 'P', impact: 'big', is_achievement: true, local_date: '2026-12-10' })
    expect(api.reportMarkdown('2026-12-01', '2026-12-31')).toContain('Shipped')
  })
})

describe('missingDays', () => {
  it('ignores days before first use and handles empty db', () => {
    expect(api.missingDays('2026-01-01', '2026-12-31')).toEqual([])
    api.saveEntry({ title: 'x', minutes: 10, local_date: '2026-12-16' })   // Wed
    const m = api.missingDays('2026-12-01', '2026-12-18')
    expect(m).toEqual(['2026-12-17', '2026-12-18'])
  })
})
