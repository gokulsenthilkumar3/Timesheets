import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const shown = vi.hoisted(() => [] as string[])
vi.mock('electron', () => ({ app: { getPath: () => '.' }, Notification: class { constructor(o: any) { shown.push(o.body) } on() { return this } show() {} } }))
import { closeDb, getDb, openDb } from './main/db'
import * as api from './main/api'
import { tick } from './main/scheduler'
import { backupTo, checkBackup, lastBackup, restoreFrom } from './main/backup'

const at = (h: number, m = 0, day = 21) => vi.setSystemTime(new Date(2026, 11, day, h, m))
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); openDb(':memory:'); shown.length = 0; at(9) })
afterEach(() => { vi.useRealTimers(); closeDb() })

describe('hours stay honest', () => {
  it('logging a duration resets the "what have you been doing" nudge', () => {
    api.checkIn(); at(10, 25); const e = api.saveEntry({ title: 'x', minutes: 80 })
    getDb().prepare('UPDATE entry SET created_at=? WHERE id=?').run(new Date().toISOString(), e.id)   // SQLite uses the real clock
    at(10, 31); tick(() => {}); expect(shown).toEqual([])
    at(11, 56); tick(() => {}); expect(shown).toHaveLength(1)
  })
  it('a break pauses the timer and ending it carries on with the same task', () => {
    api.startTimer({ title: 'w' }); at(10); api.startBreak(); expect(api.today().running).toBeNull()
    at(11); const t = api.endBreak(); expect(t.running!.title).toBe('w'); expect(t.entries).toHaveLength(1)
    at(12); const d = api.today(); expect(d.loggedMin).toBe(120); expect(d.presentMin).toBe(120)
  })
  it('ending a break starts nothing when no timer was paused, or another task was started since', () => {
    api.checkIn(); api.startBreak(); at(10); expect(api.endBreak().running).toBeNull()
    api.startTimer({ title: 'a' }); at(11); api.startBreak(); at(11, 30); api.startTimer({ title: 'b' })
    expect(api.today().onBreak).toBe(false); api.stopTimer(); expect(api.endBreak().running).toBeNull()
  })
  it('working again after check-out reopens the day and does not count the time off', () => {
    api.checkIn(); at(17); api.checkOut(); at(19); api.startTimer({ title: 'late' }); at(21)
    const d = api.today(); expect(d.day!.checkout_at).toBeNull(); expect(d.presentMin).toBe(600); expect(d.breaks[0].label).toBe('Off work')
  })
  it('a day that ended after midnight can be closed, but not in the future', () => {
    at(18); api.checkIn(); at(0, 40, 22)
    expect(() => api.closeDay('2026-12-21', '02:00')).toThrow('future')
    expect(api.closeDay('2026-12-21', '00:30')).toEqual([]); expect(api.day('2026-12-21').presentMin).toBe(390)
  })
  it('report total equals the project table, including work done on a sick day', () => {
    api.setDayType('2026-12-21', 'sick'); api.saveEntry({ title: 'x', minutes: 60 })
    const i = api.insights('2026-12-21', '2026-12-21'); expect(i.totalLoggedMin).toBe(60); expect(i.byProject[0].minutes).toBe(60)
  })
})

describe('backup and restore (real files)', () => {
  let dir: string, live: string
  beforeEach(() => { closeDb(); dir = mkdtempSync(join(tmpdir(), 'ts-')); live = join(dir, 'live.db'); openDb(live) })
  afterEach(() => { closeDb(); rmSync(dir, { recursive: true, force: true }) })
  const titles = () => api.listEntries().map(e => e.title)
  it('restores the backup and keeps the data it replaced', () => {
    const b = join(dir, 'b'); expect(lastBackup(b)).toBeNull()
    api.saveEntry({ title: 'old', minutes: 5 }); backupTo(b); const file = backupTo(b); expect(lastBackup(b)).toBeTruthy()
    api.saveEntry({ title: 'new', minutes: 5 })
    const safety = restoreFrom(file, live, b); expect(titles()).toEqual(['old'])
    restoreFrom(safety, live, join(dir, 'c')); expect(titles().sort()).toEqual(['new', 'old'])
  })
  it('keeps 14 daily files', () => {
    for (let d = 1; d <= 16; d++) { at(9, 0, d); backupTo(join(dir, 'b')) }
    const f = readdirSync(join(dir, 'b')).sort(); expect(f).toHaveLength(14); expect(f[0]).toBe('timesheets-2026-12-03.db')
  })
  it('refuses other files, and the current data survives', () => {
    api.saveEntry({ title: 'mine', minutes: 5 }); const bad = join(dir, 'x.db'); writeFileSync(bad, 'hello, not a database at all'.repeat(50))
    expect(() => checkBackup(bad)).toThrow('not a Timesheets backup'); expect(() => restoreFrom(bad, live, dir)).toThrow()
    const newer = backupTo(join(dir, 'n')); closeDb(); const d = openDb(newer); d.exec('PRAGMA user_version = 99'); closeDb(); openDb(live)
    expect(() => restoreFrom(newer, live, dir)).toThrow('newer version'); expect(titles()).toEqual(['mine'])
  })
})
