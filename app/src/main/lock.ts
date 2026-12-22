import { getDb } from './db'
import { hashPin, verifyPin, validatePin, lockoutMs } from '../core/pin'

/** App-level lock. State lives in the main process only; the renderer can never set it directly. */
let locked = false
let failures = 0
let blockedUntil = 0
let onChange: (locked: boolean) => void = () => {}

const getKey = (k: string) => (getDb().prepare('SELECT value FROM setting WHERE key=?').get(k) as { value: string } | undefined)?.value
const putKey = (k: string, v: string) => getDb().prepare('INSERT INTO setting(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, v)

export const hasPin = () => !!getKey('pin_hash')
export const isLocked = () => locked && hasPin()
export const onLockChange = (cb: (l: boolean) => void) => { onChange = cb }
export const autoLockMinutes = () => Number(getKey('lock_after_min') ?? 5)

export function initLock() {
  locked = hasPin()
  failures = Number(getKey('pin_fail') ?? 0); blockedUntil = Number(getKey('pin_block_until') ?? 0)   // survive restarts (no reset-by-relaunch)
}
const saveFails = () => { putKey('pin_fail', String(failures)); putKey('pin_block_until', String(blockedUntil)) }          // locked at every app start if a PIN exists
export function lockNow(): boolean { if (!hasPin()) return false; locked = true; onChange(true); return true }

export function state() { return { hasPin: hasPin(), locked: isLocked(), retryInMs: Math.max(0, blockedUntil - Date.now()) } }

export function unlock(pin: string): { ok: boolean; error?: string; retryInMs?: number } {
  if (!hasPin()) { locked = false; return { ok: true } }
  const wait = blockedUntil - Date.now()
  if (wait > 0) return { ok: false, error: 'Too many attempts', retryInMs: wait }
  if (verifyPin(pin, getKey('pin_hash')!)) { failures = 0; blockedUntil = 0; saveFails(); locked = false; onChange(false); return { ok: true } }
  failures++; const ms = lockoutMs(failures); blockedUntil = ms ? Date.now() + ms : 0; saveFails()
  return { ok: false, error: 'Wrong PIN', retryInMs: ms }
}

/** Set or change the PIN. If one exists, the current PIN is required. */
export function setPin(newPin: string, currentPin?: string): { ok: boolean; error?: string } {
  const bad = validatePin(newPin); if (bad) return { ok: false, error: bad }
  if (hasPin() && !verifyPin(currentPin ?? '', getKey('pin_hash')!)) return { ok: false, error: 'Current PIN is wrong' }
  putKey('pin_hash', hashPin(newPin)); return { ok: true }
}

export function removePin(currentPin: string): { ok: boolean; error?: string } {
  if (!hasPin()) return { ok: true }
  if (!verifyPin(currentPin, getKey('pin_hash')!)) return { ok: false, error: 'Current PIN is wrong' }
  getDb().prepare("DELETE FROM setting WHERE key='pin_hash'").run(); locked = false; onChange(false); return { ok: true }
}
