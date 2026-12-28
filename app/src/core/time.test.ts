import { describe, it, expect } from 'vitest'
import { presentMinutes, coverage, localDate, weekStart, median, fmtHM, parseSpent } from './time'

describe('time', () => {
  it('present minutes subtracts breaks', () => {
    const m = presentMinutes('2026-12-22T04:00:00Z', '2026-12-22T12:30:00Z', [{ start_at: '2026-12-22T08:00:00Z', end_at: '2026-12-22T08:45:00Z' }])
    expect(m).toBe(510 - 45)
  })
  it('open break counts to now', () => {
    const now = new Date('2026-12-22T09:00:00Z')
    expect(presentMinutes('2026-12-22T04:00:00Z', null, [{ start_at: '2026-12-22T08:30:00Z', end_at: null }], now)).toBe(300 - 30)
  })
  it('no checkin => 0', () => expect(presentMinutes(null, null, [])).toBe(0))
  it('coverage', () => { expect(coverage(240, 480)).toBe(0.5); expect(coverage(1, 0)).toBeNull() })
  it('localDate uses local calendar', () => expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05'))
  it('weekStart is Monday', () => { expect(weekStart('2026-12-22')).toBe('2026-12-21'); expect(weekStart('2026-12-27')).toBe('2026-12-21') })
  it('median', () => { expect(median([3, 1, 2])).toBe(2); expect(median([1, 2, 3, 4])).toBe(2.5); expect(median([])).toBeNull() })
  it('time box: a duration, or from-to', () => {
    expect(parseSpent('45m')).toEqual({ seconds: 2700 }); expect(parseSpent('1h 30m')).toEqual({ seconds: 5400 })
    expect(parseSpent('9:30-10')).toEqual({ start: 34200, end: 36000 }); expect(parseSpent('9:30 to 11:15')).toEqual({ start: 34200, end: 40500 }); expect(parseSpent('23:30 – 0:15')).toEqual({ start: 84600, end: 900 })
    for (const bad of ['', 'soon', '0m', '10-10', '25:00-26:00']) expect(parseSpent(bad), bad).toBeNull()
  })
  it('fmtHM', () => expect(fmtHM(125)).toBe('2h 05m'))
})

import { parseDuration, isoWeekId } from './time'
describe('parseDuration', () => {
  it.each([['90', 90], ['1.5h', 90], ['1h30', 90], ['1h 30m', 90], ['45m', 45], ['1:30', 90], ['2h', 120]])('%s', (i, o) => expect(parseDuration(i as string)).toBe(o))
  it('invalid', () => { expect(parseDuration('abc')).toBeNaN(); expect(parseDuration('')).toBeNaN() })
  it('iso week', () => { expect(isoWeekId('2026-12-22')).toBe('2026-W52'); expect(isoWeekId('2026-01-01')).toBe('2026-W01') })
})

import { parseDurationSec, parseClock, fmtClockSec, fmtDur, durToInput, splitAtMidnight, secondsBetween } from './time'
describe('seconds-aware durations', () => {
  it('parses every shape the user types', () => {
    const c: Array<[string, number]> = [['90', 5400], ['1.5h', 5400], ['1h30', 5400], ['1h 30m', 5400], ['45m', 2700], ['30s', 30], ['1h 1m 1s', 3661],
      ['1 hour 5 minutes 10 seconds', 3910], ['1:30', 5400], ['1:01:01', 3661], ['2h', 7200], ['1m30', 90], ['half', NaN] as any, ['', NaN] as any, ['1h 1h', NaN] as any, ['5x', NaN] as any]
    for (const [i, o] of c) expect(parseDurationSec(i), i).toBe(o)
  })
  it('old minute API still works', () => { expect(parseDuration('1h30')).toBe(90); expect(parseDuration('1:30')).toBe(90); expect(parseDuration('bad')).toBeNaN() })
  it('round-trips and formats', () => {
    expect(fmtDur(3661)).toBe('1h 01m 01s'); expect(fmtDur(2700)).toBe('45m'); expect(fmtDur(2730)).toBe('45m 30s'); expect(fmtDur(45)).toBe('45s'); expect(fmtDur(3600)).toBe('1h 00m')
    for (const n of [1, 59, 60, 61, 3599, 3600, 3661, 86399]) expect(parseDurationSec(durToInput(n)), String(n)).toBe(n)
  })
})
describe('24-hour clock', () => {
  it('parses', () => {
    const c: Array<[string, number | null]> = [['14', 50400], ['1430', 52200], ['14:30', 52200], ['14:30:15', 52215], ['2:30pm', 52200], ['12am', 0], ['12pm', 43200], ['9', 32400], ['24:00', null], ['14:60', null], ['abc', null], ['13pm', null]]
    for (const [i, o] of c) expect(parseClock(i), i).toBe(o)
    expect(fmtClockSec(52215)).toBe('14:30:15'); expect(fmtClockSec(52215, false)).toBe('14:30')
  })
})
describe('midnight split', () => {
  it('splits a session crossing midnight into two days', () => {
    const s = new Date(2026, 11, 21, 23, 30, 0), e = new Date(2026, 11, 22, 0, 45, 30)
    const p = splitAtMidnight(s.toISOString(), e.toISOString())
    expect(p.map(x => x.date)).toEqual(['2026-12-21', '2026-12-22'])
    expect(secondsBetween(p[0].start, p[0].end)).toBe(1800); expect(secondsBetween(p[1].start, p[1].end)).toBe(45 * 60 + 30)
  })
  it('keeps a same-day session whole', () => { const s = new Date(2026, 11, 21, 14, 0, 0), e = new Date(2026, 11, 21, 15, 0, 0); expect(splitAtMidnight(s.toISOString(), e.toISOString())).toHaveLength(1) })
})
