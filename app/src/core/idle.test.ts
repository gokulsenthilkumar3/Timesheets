import { describe, it, expect } from 'vitest'
import { IdleTracker } from './idle'
const S = 1000, MIN = 60 * S
const T0 = Date.UTC(2026, 11, 22, 14, 0, 0)

describe('IdleTracker', () => {
  it('does nothing while input keeps arriving', () => {
    const t = new IdleTracker(600)
    for (let i = 0; i < 100; i++) expect(t.sample(T0 + i * 5 * S, 2, true)).toBeNull()
    expect(t.isAway).toBe(false)
  })
  it('away starts at the LAST INPUT (not when it was noticed) and ends at the first input back', () => {
    const t = new IdleTracker(600)
    // last input at T0; samples every 5s while idle grows
    let ev = null
    for (let s = 5; s <= 1500; s += 5) { ev = t.sample(T0 + s * S, s, true); expect(ev).toBeNull() }   // 25 min idle, still away, no event yet
    expect(t.isAway).toBe(true)
    ev = t.sample(T0 + 1505 * S, 1, true)                       // moved the mouse 1s ago -> back
    expect(ev).toEqual({ start: T0, end: T0 + 1504 * S, seconds: 1504 })
    expect(t.isAway).toBe(false)
  })
  it('below the threshold nothing is reported', () => {
    const t = new IdleTracker(600)
    for (let s = 5; s <= 590; s += 5) t.sample(T0 + s * S, s, true)
    expect(t.sample(T0 + 595 * S, 0, true)).toBeNull()
  })
  it('ignores idle time when nothing is being tracked (not checked in / on break)', () => {
    const t = new IdleTracker(600)
    for (let s = 5; s <= 1500; s += 5) t.sample(T0 + s * S, s, false)
    expect(t.isAway).toBe(false); expect(t.sample(T0 + 1505 * S, 0, false)).toBeNull()
  })
  it('lock then unlock: counts the whole locked time, ignores "fresh input" while locked', () => {
    const t = new IdleTracker(600)
    t.lock(T0, 0, true)
    expect(t.sample(T0 + 60 * S, 1, true)).toBeNull()            // idle counter noise while locked must not end it
    const ev = t.unlock(T0 + 30 * MIN)
    expect(ev).toEqual({ start: T0, end: T0 + 30 * MIN, seconds: 1800 })
  })
  it('a lock after a long idle counts from the last input', () => {
    const t = new IdleTracker(600)
    t.lock(T0 + 15 * MIN, 15 * 60, true)                         // Windows locked itself after 15 idle minutes
    expect(t.unlock(T0 + 40 * MIN)).toMatchObject({ start: T0, seconds: 2400 })
  })
  it('a short lock (lunch tab switch, Win+L for a minute) is silent', () => {
    const t = new IdleTracker(600)
    t.lock(T0, 0, true); expect(t.unlock(T0 + 90 * S)).toBeNull(); expect(t.isAway).toBe(false)
  })
  it('sleep overnight yields one long event', () => {
    const t = new IdleTracker(600)
    t.lock(T0, 0, true)
    expect(t.unlock(T0 + 15 * 3600 * S)!.seconds).toBe(15 * 3600)
  })
  it('threshold 0 turns it off completely', () => {
    const t = new IdleTracker(0)
    t.lock(T0, 0, true); expect(t.unlock(T0 + 3600 * S)).toBeNull()
    expect(t.sample(T0, 99999, true)).toBeNull(); expect(t.isAway).toBe(false)
  })
  it('a second away period works after the first', () => {
    const t = new IdleTracker(600)
    for (let s = 5; s <= 700; s += 5) t.sample(T0 + s * S, s, true)
    expect(t.sample(T0 + 705 * S, 0, true)).not.toBeNull()
    for (let s = 5; s <= 700; s += 5) t.sample(T0 + 1000 * S + s * S, s, true)
    expect(t.sample(T0 + 1705 * S, 0, true)).not.toBeNull()
  })
})
