import { describe, it, expect } from 'vitest'
import { presentMinutes, coverage, localDate, weekStart, median, fmtHM } from './time'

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
  it('fmtHM', () => expect(fmtHM(125)).toBe('2h 05m'))
})

import { parseDuration, isoWeekId } from './time'
describe('parseDuration', () => {
  it.each([['90', 90], ['1.5h', 90], ['1h30', 90], ['1h 30m', 90], ['45m', 45], ['1:30', 90], ['2h', 120]])('%s', (i, o) => expect(parseDuration(i as string)).toBe(o))
  it('invalid', () => { expect(parseDuration('abc')).toBeNaN(); expect(parseDuration('')).toBeNaN() })
  it('iso week', () => { expect(isoWeekId('2026-12-22')).toBe('2026-W52'); expect(isoWeekId('2026-01-01')).toBe('2026-W01') })
})
