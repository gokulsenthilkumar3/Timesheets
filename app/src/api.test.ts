import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import { openDb, getDb } from './main/db'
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

describe('estimated presence, week grid, colours', () => {
  it('counts past days without check-out as estimated, from logged time', () => {
    api.saveEntry({ title: 'a', minutes: 300, local_date: '2026-12-14', project: 'P' })
    api.saveEntry({ title: 'b', minutes: 180, local_date: '2026-12-14', project: 'P' })
    const r = api.insights('2026-12-01', '2026-12-31')
    expect(r.daysClosed).toBe(0); expect(r.daysCounted).toBe(1); expect(r.estimatedDays).toBe(1)
    expect(r.avgPresentPerDayMin).toBe(480); expect(r.coverage).toBeNull()
  })
  it("today's open day is not counted", () => {
    api.saveEntry({ title: 'now', minutes: 60 })
    expect(api.insights('2020-01-01', '2099-12-31').daysCounted).toBe(0)
  })
  it('weekGrid sums per project and day', () => {
    api.saveEntry({ title: 'a', minutes: 60, local_date: '2026-12-14', project: 'A' })   // Monday
    api.saveEntry({ title: 'b', minutes: 30, local_date: '2026-12-14', project: 'A' })
    api.saveEntry({ title: 'c', minutes: 120, local_date: '2026-12-16', project: 'B' })
    api.saveEntry({ title: 'd', minutes: 45, local_date: '2026-12-16' })
    const g = api.weekGrid('2026-12-14')
    expect(g.rows.map(r => r.project)).toEqual(['B', 'A', '(none)'])
    expect(g.rows.find(r => r.project === 'A')!.cells).toEqual([90, 0, 0, 0, 0, 0, 0])
    expect(g.dayTotals).toEqual([90, 0, 165, 0, 0, 0, 0]); expect(g.grandTotal).toBe(255)
    expect(g.workdays).toEqual([true, true, true, true, true, false, false])
  })
  it('assigns distinct palette colours and validates setColor', () => {
    api.saveEntry({ title: 'x', minutes: 1, project: 'P1' }); api.saveEntry({ title: 'y', minutes: 1, project: 'P2' })
    const [a, b] = api.lists().projects; expect(a.color).toMatch(/^#/); expect(a.color).not.toBe(b.color)
    expect(() => api.setColor('project', a.id, 'red')).toThrow()
    expect(api.setColor('project', a.id, '#112233').projects.find((p: any) => p.id === a.id)!.color).toBe('#112233')
  })
})

describe('insights weekly numbers', () => {
  it('average week = average day x workdays per week', () => {
    api.saveEntry({ title: 'a', minutes: 480, local_date: '2026-12-14' }); api.saveEntry({ title: 'b', minutes: 360, local_date: '2026-12-15' })
    const r = api.insights('2026-12-01', '2026-12-31')
    expect(r.avgPresentPerDayMin).toBe(420); expect(r.avgPresentPerWeekMin).toBe(2100)
  })
})

describe('review fixes', () => {
  it('rejects unknown table names (SQL injection via IPC)', () => {
    expect(() => api.addLookup('project; DROP TABLE entry' as any, 'x')).toThrow('Bad table')
    expect(() => api.archiveLookup('entry' as any, 1)).toThrow('Bad table')
    expect(() => api.addLookup('constructor' as any, 'x')).toThrow('Bad table')
    api.addLookup('project', 'Fine'); expect(api.lists().projects.map((p: any) => p.name)).toContain('Fine')
  })
  it('blank or zero target hours falls back to 8h', () => {
    api.setSetting('target_hours_per_day', ''); expect(api.today().targetMin).toBe(480)
    api.setSetting('target_hours_per_day', '0'); expect(api.today().targetMin).toBe(480)
    api.setSetting('target_hours_per_day', '6.5'); expect(api.today().targetMin).toBe(390)
  })
  it('pin_* settings cannot be written or read through the settings api', () => {
    expect(() => api.setSetting('pin_hash', 'x')).toThrow('Protected')
    getDb().prepare("INSERT INTO setting(key,value) VALUES ('pin_hash','secret')").run()
    expect(Object.keys(api.getSettings()).some(k => k.startsWith('pin_'))).toBe(false)
  })
  it('a timer left running overnight is capped at the end of its own day', () => {
    api.saveEntry({ title: 'forgot to stop', start_at: new Date(2026, 11, 10, 17, 0).toISOString(), end_at: null, local_date: '2026-12-10' })
    api.stopTimer()                                   // "now" is days later
    const e = api.listEntries({ from: '2026-12-10', to: '2026-12-10' })[0]
    expect(e.minutes).toBeGreaterThan(6 * 60); expect(e.minutes).toBeLessThanOrEqual(7 * 60)   // 17:00 -> 23:59
  })
  it('openDays finds forgotten check-outs; closeDay closes day, timer and break, and validates', () => {
    const db = getDb()
    db.prepare("INSERT INTO work_day(local_date,checkin_at) VALUES ('2026-12-10', ?)").run(new Date(2026, 11, 10, 9, 0).toISOString())
    expect(api.openDays().map((d: any) => d.local_date)).toEqual(['2026-12-10'])
    api.saveEntry({ title: 't', start_at: new Date(2026, 11, 10, 15, 0).toISOString(), end_at: null, local_date: '2026-12-10' })
    expect(() => api.closeDay('2026-12-10', '08:00')).toThrow('after check-in')
    expect(() => api.closeDay('2026-12-10', '6pm')).toThrow('HH:MM')
    expect(() => api.closeDay('2026-12-09', '18:00')).toThrow('no check-in')
    expect(api.closeDay('2026-12-10', '18:00')).toEqual([])
    const e = api.listEntries({ from: '2026-12-10', to: '2026-12-10' })[0]
    expect(e.minutes).toBe(180); expect(e.end_at).toBeTruthy()
    const d = api.day('2026-12-10'); expect(d.day!.checkout_at).toBeTruthy(); expect(d.day!.checkout_edited).toBe(1); expect(d.presentMin).toBe(9 * 60)
  })
  it('database stays consistent after a busy session (integrity + foreign keys)', () => {
    api.checkIn(); api.startBreak(); api.endBreak(); api.startTimer({ title: 'x', project: 'P' }); api.stopTimer()
    const e = api.saveEntry({ title: 'y', minutes: 5, tags: ['a', 'b'] }); api.deleteEntry(e.id as number); api.restoreEntry(e.id as number); api.checkOut('done', 3)
    const db = getDb()
    expect((db.prepare('PRAGMA integrity_check').get() as any).integrity_check).toBe('ok')
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })
})
