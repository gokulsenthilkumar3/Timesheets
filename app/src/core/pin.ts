import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const MIN_PIN = 4, MAX_PIN = 32

export function validatePin(pin: string): string | null {
  if (pin.length < MIN_PIN) return `PIN must be at least ${MIN_PIN} characters`
  if (pin.length > MAX_PIN) return `PIN must be at most ${MAX_PIN} characters`
  return null
}

/** scrypt hash; returns "salt:hash" (hex). A fresh random salt per PIN. */
export function hashPin(pin: string): string {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${scryptSync(pin, salt, 32).toString('hex')}`
}

export function verifyPin(pin: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':')
  if (!saltHex || !hashHex) return false
  const expected = Buffer.from(hashHex, 'hex')
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), expected.length)
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/** Lockout delay (ms) after N consecutive failures: free for 4, then 5s, 15s, 30s, 60s (cap). */
export function lockoutMs(failures: number): number {
  if (failures < 5) return 0
  return [5, 15, 30, 60][Math.min(failures - 5, 3)] * 1000
}
