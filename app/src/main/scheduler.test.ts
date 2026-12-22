import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
const shown = vi.hoisted(() => [] as { title: string; body: string; click: () => void }[])
vi.mock('electron', () => ({
  app: { getPath: () => '.' },
  Notification: class { opts: any; handlers: Record<string, any> = {}; constructor(o: any) { this.opts = o }
    on(e: string, f: any) { this.handlers[e] = f; return this } show() { shown.push({ ...this.opts, click: () => this.handlers.click?.() }) } }
}))
import { openDb, getDb } from './db'
import * as api from './api'
import { tick } from './scheduler'

const MON_19H = new Date(2026, 11, 21, 19, 0, 0)     // Monday evening, after the 18:30 check-out reminder
beforeEach(() => { openDb(':memory:'); shown.length = 0; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(MON_19H) })
afterEach(() => vi.useRealTimers())

describe('scheduler.tick', () => {
  it('shows ONE combined toast for every due rule and records each firing', () => {
    api.checkIn(undefined, new Date(2026, 11, 21, 9, 0).toISOString())
    const fired: any[] = []; tick(() => {}, due => fired.push(...due))
    expect(shown).toHaveLength(1)
    expect(shown[0].body).toContain('Time to check out and wrap up'); expect(shown[0].body).toContain('What have you been working on?')
    expect(fired.map(f => f.kind).sort()).toEqual(['checkout', 'log_nudge'])
    expect(getDb().prepare('SELECT COUNT(*) n FROM reminder_fire').get()).toEqual({ n: 2 })
  })
  it('does not fire again straight away (fixed-time rules once per day)', () => {
    api.checkIn(undefined, new Date(2026, 11, 21, 9, 0).toISOString()); tick(() => {}); tick(() => {})
    expect(shown).toHaveLength(1)
  })
  it('clicking the toast marks the reminders as acted on and reports the first rule', () => {
    api.checkIn(undefined, new Date(2026, 11, 21, 9, 0).toISOString())
    const clicked: any[] = []; tick(r => clicked.push(r)); shown[0].click()
    expect(clicked).toHaveLength(1)
    expect((getDb().prepare("SELECT COUNT(*) n FROM reminder_fire WHERE outcome='acted'").get() as any).n).toBe(2)
  })
  it('a snoozed reminder stays quiet, the others still fire', () => {
    api.checkIn(undefined, new Date(2026, 11, 21, 9, 0).toISOString())
    const co = (api.listReminders() as any[]).find(r => r.kind === 'checkout'); api.snoozeReminders([co.id], 10)
    tick(() => {}); expect(shown).toHaveLength(1); expect(shown[0].body).not.toContain('check out'); expect(shown[0].body).toContain('working on')
  })
  it('fires nothing on a weekend, on leave, or when nothing is due', () => {
    vi.setSystemTime(new Date(2026, 11, 20, 19, 0)); api.checkIn(); tick(() => {}); expect(shown).toHaveLength(0)     // Sunday
    vi.setSystemTime(MON_19H); api.setDayType('2026-12-21', 'leave'); tick(() => {}); expect(shown).toHaveLength(0)
  })
  it('catch-up after sleep: the missed check-in reminder fires once, even hours late', () => {
    vi.setSystemTime(new Date(2026, 11, 21, 13, 0)); tick(() => {}); expect(shown).toHaveLength(1); expect(shown[0].body).toContain('check in')
  })
})
