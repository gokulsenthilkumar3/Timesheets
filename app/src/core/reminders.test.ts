import { describe, it, expect } from 'vitest'
import { dueReminders, Rule, DayState } from './reminders'

const rule = (o: Partial<Rule>): Rule => ({ id: 1, kind: 'checkin', label: 'x', time_local: null, interval_min: null, weekdays: '1,2,3,4,5', is_enabled: 1, snooze_min: 10, ...o })
// 2026-12-22 is a Tuesday
const at = (h: number, m = 0) => new Date(2026, 11, 22, h, m)
const state = (o: Partial<DayState> = {}): DayState => ({
  now: at(10), dayType: 'work', checkedIn: false, checkedOut: false, onBreak: false, checkinAt: null,
  lastEntryEnd: null, timerStartedAt: null, lastFired: {}, snoozedUntil: {}, ...o
})

describe('dueReminders', () => {
  it('check-in fires after time if not checked in, once per day', () => {
    const r = rule({ kind: 'checkin', time_local: '09:30' })
    expect(dueReminders([r], state())).toHaveLength(1)
    expect(dueReminders([r], state({ lastFired: { 1: at(9, 31) } }))).toHaveLength(0)
    expect(dueReminders([r], state({ now: at(9, 0) }))).toHaveLength(0)
    expect(dueReminders([r], state({ checkedIn: true }))).toHaveLength(0)
  })
  it('skips weekends, disabled and leave days', () => {
    const r = rule({ kind: 'checkin', time_local: '09:30' })
    expect(dueReminders([r], state({ now: new Date(2026, 11, 26, 10) }))).toHaveLength(0) // Saturday
    expect(dueReminders([{ ...r, is_enabled: 0 }], state())).toHaveLength(0)
    expect(dueReminders([r], state({ dayType: 'leave' }))).toHaveLength(0)
  })
  it('checkout needs an open day', () => {
    const r = rule({ kind: 'checkout', time_local: '18:30' })
    expect(dueReminders([r], state({ now: at(19), checkedIn: true }))).toHaveLength(1)
    expect(dueReminders([r], state({ now: at(19), checkedIn: true, checkedOut: true }))).toHaveLength(0)
    expect(dueReminders([r], state({ now: at(19) }))).toHaveLength(0)
  })
  it('log nudge fires after interval since last activity, not on break or with a timer', () => {
    const r = rule({ kind: 'log_nudge', interval_min: 90 })
    const base = { checkedIn: true, checkinAt: at(9) }
    expect(dueReminders([r], state({ ...base, now: at(10, 29) }))).toHaveLength(0)
    expect(dueReminders([r], state({ ...base, now: at(10, 30) }))).toHaveLength(1)
    expect(dueReminders([r], state({ ...base, now: at(10, 30), lastEntryEnd: at(10) }))).toHaveLength(0)
    expect(dueReminders([r], state({ ...base, now: at(12), onBreak: true }))).toHaveLength(0)
    expect(dueReminders([r], state({ ...base, now: at(12), timerStartedAt: at(11) }))).toHaveLength(0)
    expect(dueReminders([r], state({ ...base, now: at(12), lastFired: { 1: at(11, 30) } }))).toHaveLength(0)
  })
  it('timer_running fires after interval then re-arms', () => {
    const r = rule({ kind: 'timer_running', interval_min: 180 })
    expect(dueReminders([r], state({ now: at(13), timerStartedAt: at(10) }))).toHaveLength(1)
    expect(dueReminders([r], state({ now: at(13), timerStartedAt: at(10), lastFired: { 1: at(12, 59) } }))).toHaveLength(0)
  })
  it('snooze suppresses', () => {
    const r = rule({ kind: 'checkin', time_local: '09:30' })
    expect(dueReminders([r], state({ snoozedUntil: { 1: at(10, 10) } }))).toHaveLength(0)
  })
  it('weekly review only on Friday', () => {
    const r = rule({ kind: 'weekly_review', time_local: '17:30', weekdays: '5' })
    expect(dueReminders([r], state({ now: at(18) }))).toHaveLength(0)
    expect(dueReminders([r], state({ now: new Date(2026, 11, 25, 18) }))).toHaveLength(1)
  })
})
