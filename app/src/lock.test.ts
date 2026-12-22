import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '.' } }))
import { openDb } from './main/db'
import * as lock from './main/lock'

beforeEach(() => { openDb(':memory:'); lock.initLock() })

describe('lock', () => {
  it('set pin, lock, wrong pin rejected, right pin unlocks', () => {
    expect(lock.setPin('4821').ok).toBe(true); lock.initLock(); expect(lock.isLocked()).toBe(true)
    expect(lock.unlock('0000').ok).toBe(false); expect(lock.unlock('4821').ok).toBe(true); expect(lock.isLocked()).toBe(false)
  })
  it('changing or removing the pin requires the current pin', () => {
    lock.setPin('4821'); lock.initLock()
    expect(lock.setPin('9999', 'wrong').ok).toBe(false); expect(lock.removePin('wrong').ok).toBe(false)
    expect(lock.setPin('9999', '4821').ok).toBe(true); expect(lock.removePin('9999').ok).toBe(true); expect(lock.hasPin()).toBe(false)
  })
  it('lockout after 5 failures survives an app restart', () => {
    lock.setPin('4821'); lock.initLock()
    for (let i = 0; i < 5; i++) lock.unlock('bad')
    expect(lock.state().retryInMs).toBeGreaterThan(0)
    lock.initLock()                                   // simulate relaunch: state is re-read from the DB
    const r = lock.unlock('4821')
    expect(r.ok).toBe(false); expect(r.error).toBe('Too many attempts')   // even the right PIN is refused while blocked
  })
  it('no pin means never locked', () => { lock.initLock(); expect(lock.isLocked()).toBe(false) })
})
