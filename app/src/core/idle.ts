/**
 * Away detection as a pure state machine (no Electron), so the tricky cases are unit-tested.
 * Fed with: the OS "seconds since last keyboard/mouse input", lock/suspend events, and whether being away matters right now.
 * Emits one AwayEvent when the user comes back after at least `thresholdSec`.
 */
export interface AwayEvent { start: number; end: number; seconds: number }

export class IdleTracker {
  private awayStart: number | null = null
  private locked = false
  constructor(public thresholdSec: number) {}

  get isAway() { return this.awayStart !== null }
  reset() { this.awayStart = null; this.locked = false }

  private close(end: number): AwayEvent | null {
    const start = this.awayStart; this.awayStart = null; this.locked = false
    if (start === null || end <= start) return null
    const seconds = Math.round((end - start) / 1000)
    return seconds >= this.thresholdSec ? { start, end, seconds } : null     // a short lock/sleep is not worth a question
  }

  /** Called every few seconds with the OS idle time. `active` = checked in, not on break, not checked out. */
  sample(now: number, idleSec: number, active: boolean): AwayEvent | null {
    if (this.thresholdSec <= 0) { this.reset(); return null }
    const lastInput = now - idleSec * 1000
    if (this.awayStart === null) {
      if (active && idleSec >= this.thresholdSec) this.awayStart = lastInput          // away since the last input, not since we noticed
      return null
    }
    if (this.locked) return null                                                      // while locked/asleep only unlock ends it
    // fresh input after the away period began = the user is back; the away time ends at that first input
    if (lastInput > this.awayStart + 2000) return this.close(lastInput)
    return null
  }

  /** Windows lock / suspend. idleSec lets a lock after a long idle count from the last input. */
  lock(now: number, idleSec: number, active: boolean) {
    if (this.thresholdSec <= 0 || !active) return
    if (this.awayStart === null) this.awayStart = now - Math.max(0, idleSec) * 1000
    this.locked = true
  }
  /** Windows unlock / resume. */
  unlock(now: number): AwayEvent | null {
    if (this.thresholdSec <= 0 || this.awayStart === null) { this.locked = false; return null }
    return this.close(now)
  }
}
