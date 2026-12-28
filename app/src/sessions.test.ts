import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb, getDb } from './main/db'
import * as api from './main/api'
import schemaV1 from '../../docs/schema.sql?raw'

const L = (date: string, hh: number, mm = 0, ss = 0) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d, hh, mm, ss).toISOString() }
beforeEach(() => { openDb(':memory:') })

describe('sessions: several start/end spans per entry, to the second', () => {
  it('sums sessions on one day exactly (seconds kept)', () => {
    const e = api.saveEntry({ title: 'Design', sessions: [{ start_at: L('2026-12-21', 14), end_at: L('2026-12-21', 15) }, { start_at: L('2026-12-21', 16, 0, 0), end_at: L('2026-12-21', 16, 1, 1) }] })
    const r = getDb().prepare('SELECT * FROM entry WHERE id=?').get(e.id) as any
    expect(r.seconds).toBe(3600 + 61); expect(r.minutes).toBeCloseTo(3661 / 60, 6)
    expect(r.start_at).toBe(L('2026-12-21', 14)); expect(r.end_at).toBe(L('2026-12-21', 16, 1, 1))
    expect(api.day('2026-12-21').loggedSec).toBe(3661)
  })
  it('a task continued on another day is one series; each day counts only its own time', () => {
    const e = api.saveEntry({ title: 'Report', project: 'P', sessions: [{ start_at: L('2026-12-21', 14), end_at: L('2026-12-21', 15) }, { start_at: L('2026-12-22', 10), end_at: L('2026-12-22', 12) }] })
    const d1 = api.day('2026-12-21'), d2 = api.day('2026-12-22')
    expect(d1.entries).toHaveLength(1); expect(d1.entries[0].seconds).toBe(3600); expect(d2.entries[0].seconds).toBe(7200)
    expect(d1.entries[0].series_days).toBe(2); expect(d1.entries[0].series_seconds).toBe(10800)
    expect(d1.loggedMin).toBe(60); expect(d2.loggedMin).toBe(120)
    expect(api.entrySessions(e.id)).toHaveLength(2)
    expect(d2.entries[0].project).toBe('P')
  })
  it('editing the series: moving a session to a third day and dropping one', () => {
    const e = api.saveEntry({ title: 'T', sessions: [{ start_at: L('2026-12-21', 9), end_at: L('2026-12-21', 10) }, { start_at: L('2026-12-22', 9), end_at: L('2026-12-22', 11) }] })
    api.saveEntry({ id: e.id, title: 'T renamed', sessions: [{ start_at: L('2026-12-21', 9), end_at: L('2026-12-21', 10) }, { start_at: L('2026-12-23', 9), end_at: L('2026-12-23', 9, 30) }] })
    expect(api.day('2026-12-22').entries).toHaveLength(0)
    expect(api.day('2026-12-23').entries[0].seconds).toBe(1800)
    expect(api.day('2026-12-21').entries[0].title).toBe('T renamed'); expect(api.day('2026-12-21').entries[0].series_seconds).toBe(5400)
    // back to one day -> no series left
    api.saveEntry({ id: e.id, title: 'T', sessions: [{ start_at: L('2026-12-21', 9), end_at: L('2026-12-21', 10) }] })
    expect(api.day('2026-12-23').entries).toHaveLength(0); expect(api.day('2026-12-21').entries[0].series_days).toBe(1)
  })
  it('clearing sessions turns it back into a plain duration', () => {
    const e = api.saveEntry({ title: 'X', sessions: [{ start_at: L('2026-12-21', 9), end_at: L('2026-12-21', 10) }] })
    api.saveEntry({ id: e.id, title: 'X', sessions: [], seconds: 1800 })
    const r = getDb().prepare('SELECT * FROM entry WHERE id=?').get(e.id) as any
    expect(r.seconds).toBe(1800); expect(r.start_at).toBeNull(); expect(getDb().prepare('SELECT COUNT(*) c FROM entry_span').get()).toEqual({ c: 0 })
  })
  it('a metadata-only edit keeps the timing', () => {
    const e = api.saveEntry({ title: 'X', sessions: [{ start_at: L('2026-12-21', 9), end_at: L('2026-12-21', 10) }] })
    api.saveEntry({ id: e.id, title: 'Y', impact: 'big' })
    const r = getDb().prepare('SELECT * FROM entry WHERE id=?').get(e.id) as any
    expect(r.title).toBe('Y'); expect(r.seconds).toBe(3600); expect(r.start_at).toBe(L('2026-12-21', 9))
  })
  it('rejects bad sessions', () => {
    expect(() => api.saveEntry({ title: 'a', sessions: [{ start_at: L('2026-12-21', 10), end_at: L('2026-12-21', 9) }] })).toThrow(/end after/)
    expect(() => api.saveEntry({ title: 'a', sessions: [{ start_at: L('2026-12-21', 9), end_at: L('2026-12-21', 11) }, { start_at: L('2026-12-21', 10), end_at: L('2026-12-21', 12) }] })).toThrow(/overlap/)
    expect(() => api.saveEntry({ title: 'a', sessions: [{ start_at: 'nope' }] })).toThrow(/start/)
    expect(() => api.saveEntry({ title: 'a', sessions: [{ start_at: L('2026-12-21', 0), end_at: L('2026-12-23', 0) }] })).toThrow(/24 hours/)
    expect(api.listEntries()).toHaveLength(0)       // nothing half-saved
  })
  it('a session across midnight is split between the two days', () => {
    api.saveEntry({ title: 'Deploy', sessions: [{ start_at: L('2026-12-21', 23, 30), end_at: L('2026-12-22', 0, 45, 30) }] })
    expect(api.day('2026-12-21').entries[0].seconds).toBe(1800); expect(api.day('2026-12-22').entries[0].seconds).toBe(45 * 60 + 30)
  })
})

describe('timer + continue', () => {
  it('start/stop stores seconds; a second timer stops the first', () => {
    api.startTimer({ title: 'A' }); api.startTimer({ title: 'B' })
    const t = api.today(); expect(t.running!.title).toBe('B')
    expect(t.entries.find(e => e.title === 'A')!.spans[0].end_at).toBeTruthy()
    api.stopTimer(); expect(api.today().running).toBeNull()
  })
  it('Continue adds a new session today to an earlier task, linked to it', () => {
    const old = api.saveEntry({ title: 'Long task', project: 'P', tags: ['x'], sessions: [{ start_at: L('2026-12-01', 14), end_at: L('2026-12-01', 15) }] })
    api.continueEntry(old.id)
    const t = api.today(); expect(t.running!.title).toBe('Long task'); expect(t.running!.project).toBe('P'); expect(t.running!.tags).toBe('x')
    expect(t.running!.series_days).toBe(2); expect(t.day!.checkin_at).toBeTruthy()
    api.stopTimer()
    expect(api.entrySessions(old.id)).toHaveLength(2)
    api.continueEntry(old.id); api.stopTimer()                     // same day again -> same entry, third session
    expect(api.today().entries).toHaveLength(1); expect(api.entrySessions(old.id)).toHaveLength(3)
  })
  it('deleting a running entry frees the timer', () => {
    const t = api.startTimer({ title: 'A' }); api.deleteEntry(t.running!.id)
    expect(() => api.startTimer({ title: 'B' })).not.toThrow()
  })
})

describe('day log: the day hour by hour', () => {
  it("shows work, lunch, a 30-second gap, and unlogged time, in order, to the second", () => {
    const D = '2026-12-21'
    api.setDayTimes(D, '13:00', '17:00')
    api.saveEntry({ title: 'Morning work', project: 'P', sessions: [{ start_at: L(D, 13), end_at: L(D, 14) }] })
    api.saveBreak({ date: D, start_at: L(D, 14), end_at: L(D, 14, 45), label: 'Lunch' })
    api.saveEntry({ title: 'Afternoon work', sessions: [{ start_at: L(D, 14, 45, 30), end_at: L(D, 16) }] })
    const log = api.dayLog(D)
    const row = log.items.map(i => `${i.kind}${i.kind === 'break' ? ':' + i.label : ''}${i.title ? ':' + i.title : ''}`)
    expect(row).toEqual(['checkin', 'work:Morning work', 'break:Lunch', 'gap', 'work:Afternoon work', 'gap', 'checkout'])
    const gaps = log.items.filter(i => i.kind === 'gap'); expect(gaps.map(g => g.seconds)).toEqual([30, 3600])
    expect(log.items.find(i => i.kind === 'break')!.seconds).toBe(2700)
    expect(log.totals).toMatchObject({ workedSec: 3600 + 4470, breakSec: 2700, gapSec: 3630, presentSec: 4 * 3600 - 2700 })
  })
  it('flags overlapping sessions/breaks instead of silently double counting', () => {
    const D = '2026-12-21'
    api.saveEntry({ title: 'A', sessions: [{ start_at: L(D, 9), end_at: L(D, 11) }] })
    api.saveEntry({ title: 'B', sessions: [{ start_at: L(D, 10), end_at: L(D, 12) }] })
    api.saveEntry({ title: 'C', sessions: [{ start_at: L(D, 13), end_at: L(D, 14) }] })
    const log = api.dayLog(D); expect(log.overlaps).toBe(2)
    expect(log.items.filter(i => i.overlap).map(i => i.title).sort()).toEqual(['A', 'B'])
  })
  it('another date shows its own day (not today)', () => {
    api.saveEntry({ title: 'Old day', sessions: [{ start_at: L('2026-12-20', 9), end_at: L('2026-12-20', 10, 0, 7) }] })
    const log = api.dayLog('2026-12-20'); expect(log.items).toHaveLength(1); expect(log.items[0]).toMatchObject({ kind: 'work', title: 'Old day', seconds: 3607 })
    expect(api.dayLog('2026-12-19').items).toEqual([])
  })
  it('duration-only entries are listed separately and counted', () => {
    api.saveEntry({ title: 'Called client', minutes: 20, local_date: '2026-12-20' })
    const log = api.dayLog('2026-12-20'); expect(log.manual).toHaveLength(1); expect(log.totals.manualSec).toBe(1200)
  })
  it('break edit/delete and check-in/out correction are validated', () => {
    const D = '2026-12-21'
    expect(() => api.saveBreak({ date: D, start_at: L(D, 14), end_at: L(D, 13) })).toThrow(/end after/)
    const b = api.saveBreak({ date: D, start_at: L(D, 12), end_at: L(D, 12, 30), label: 'Walk' }).items.find(i => i.kind === 'break')!
    api.saveBreak({ id: b.break_id, date: D, start_at: L(D, 12), end_at: L(D, 12, 40), label: 'Lunch' })
    expect(api.dayLog(D).items.find(i => i.kind === 'break')).toMatchObject({ label: 'Lunch', seconds: 2400 })
    api.deleteBreak(b.break_id!); expect(api.dayLog(D).items.some(i => i.kind === 'break')).toBe(false)
    expect(() => api.setDayTimes(D, '18:00', '09:00')).toThrow(/after check-in/); expect(() => api.setDayTimes(D, '9am', null)).toThrow(/HH:MM/)
  })
})

describe('migration v1 -> v2 keeps real data', () => {
  it('turns timed v1 entries into sessions, keeps minutes, backs the file up', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ts-mig-')); const f = join(dir, 'timesheets.db')
    const v1 = new DatabaseSync(f); v1.exec(schemaV1)
    v1.exec(`INSERT INTO work_day(local_date,checkin_at) VALUES ('2026-12-01','2026-12-01T08:00:00.000Z')`)
    const ins = v1.prepare(`INSERT INTO entry(work_day_id,local_date,start_at,end_at,minutes,title) VALUES (1,'2026-12-01',?,?,?,?)`)
    ins.run('2026-12-01T09:00:00.000Z', '2026-12-01T10:30:00.000Z', 90, 'timed done')
    ins.run(null, null, 45, 'duration only')
    ins.run('2026-12-01T11:00:00.000Z', null, 0, 'running timer')
    v1.close()
    const d = openDb(f)
    const rows = d.prepare('SELECT title, seconds, minutes FROM entry ORDER BY id').all() as any[]
    expect(rows).toEqual([{ title: 'timed done', seconds: 5400, minutes: 90 }, { title: 'duration only', seconds: 2700, minutes: 45 }, { title: 'running timer', seconds: 0, minutes: 0 }])
    expect(d.prepare('SELECT COUNT(*) c FROM entry_span').get()).toEqual({ c: 2 })
    expect(d.prepare('SELECT COUNT(*) c FROM entry_span WHERE end_at IS NULL').get()).toEqual({ c: 1 })
    expect((d.prepare('PRAGMA user_version').get() as any).user_version).toBe(3)
    expect(existsSync(f + '.v1.bak')).toBe(true)
    const bak = new DatabaseSync(f + '.v1.bak', { readOnly: true }); expect((bak.prepare('PRAGMA user_version').get() as any).user_version).toBe(1); expect((bak.prepare('SELECT COUNT(*) c FROM entry').get() as any).c).toBe(3); bak.close()
    d.close()
  })
})
