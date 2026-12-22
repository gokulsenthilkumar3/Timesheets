import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
const h = vi.hoisted(() => { const ev: Record<string, (() => void)[]> = {}; return { ev, idle: { v: 0 } } })
vi.mock('electron', () => ({
  app: { getPath: () => '.' }, ipcMain: { handle: vi.fn() },
  powerMonitor: { getSystemIdleTime: () => h.idle.v, on: (e: string, f: () => void) => { (h.ev[e] ??= []).push(f) } }
}))

const MIN = 60_000, T0 = new Date(2026, 11, 21, 10, 0, 0).getTime()
const away: number[] = []
const emit = (e: string) => (h.ev[e] ?? []).forEach(f => f())
const second = (n: number) => vi.advanceTimersByTime(n * 1000)
let api: typeof import('./api')
beforeEach(async () => {
  vi.resetModules(); for (const k of Object.keys(h.ev)) delete h.ev[k]            // fresh tracker + interval for every test
  const { openDb } = await import('./db'); api = await import('./api'); const { initIdle } = await import('./idle')
  openDb(':memory:'); away.length = 0; h.idle.v = 0
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout'] }); vi.setSystemTime(T0)
  api.checkIn(undefined, new Date(T0 - 60 * MIN).toISOString())
  api.saveEntry({ title: 'Writing', sessions: [{ start_at: new Date(T0 - 40 * MIN).toISOString(), end_at: null }] })
  initIdle(s => away.push(s))
})
afterEach(() => { vi.useRealTimers() })
const goAway = (idleSec: number, thenBack = true) => { h.idle.v = idleSec; second(5); if (thenBack) { vi.setSystemTime(Date.now() + 1000); h.idle.v = 0; second(5) } }

describe('main/idle wiring (powerMonitor + settings + day state)', () => {
  it('asks when you come back after being idle longer than the threshold (default 10 min)', () => {
    goAway(15 * 60); expect(away).toHaveLength(1); expect(away[0]).toBeGreaterThan(14 * 60)
    expect((api.getIdlePending() as any[])).toHaveLength(1)
  })
  it('is silent for a short idle period', () => { goAway(5 * 60); expect(away).toHaveLength(0) })
  it('0 in settings turns it off', () => { api.setSetting('idle_detect_min', '0'); goAway(30 * 60); expect(away).toHaveLength(0) })
  it('a custom threshold is honoured (2 minutes)', () => { api.setSetting('idle_detect_min', '2'); goAway(3 * 60); expect(away).toHaveLength(1) })
  it('garbage or huge settings fall back safely', () => { api.setSetting('idle_detect_min', 'abc'); goAway(15 * 60); expect(away).toHaveLength(1) })
  it('does not count while checked out', () => { api.checkOut(); goAway(30 * 60); expect(away).toHaveLength(0) })
  it('does not count while on a break', () => { api.startBreak(); goAway(30 * 60); expect(away).toHaveLength(0) })
  it('locking the screen for longer than the threshold asks on unlock', () => {
    api.setSetting('idle_detect_min', '10'); h.idle.v = 0; emit('lock-screen'); vi.setSystemTime(Date.now() + 25 * MIN); emit('unlock-screen')
    expect(away).toHaveLength(1); expect(away[0]).toBeGreaterThan(24 * 60)
  })
  it('sleep and resume work the same way', () => {
    emit('suspend'); vi.setSystemTime(Date.now() + 40 * MIN); emit('resume'); expect(away).toHaveLength(1)
  })
  it('a short lock is silent', () => { emit('lock-screen'); vi.setSystemTime(Date.now() + 2 * MIN); emit('unlock-screen'); expect(away).toHaveLength(0) })
})
