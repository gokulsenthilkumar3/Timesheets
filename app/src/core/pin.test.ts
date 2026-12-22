import { describe, it, expect } from 'vitest'
import { hashPin, verifyPin, validatePin, lockoutMs } from './pin'

describe('pin', () => {
  it('verifies the right pin and rejects wrong ones', () => {
    const h = hashPin('4821')
    expect(verifyPin('4821', h)).toBe(true); expect(verifyPin('4822', h)).toBe(false); expect(verifyPin('', h)).toBe(false)
  })
  it('salts: same pin hashes differently', () => expect(hashPin('1234')).not.toBe(hashPin('1234')))
  it('does not store the pin', () => expect(hashPin('987654')).not.toContain('987654'))
  it('rejects malformed stored values', () => { expect(verifyPin('1', '')).toBe(false); expect(verifyPin('1', 'zz')).toBe(false) })
  it('validates length', () => { expect(validatePin('123')).toBeTruthy(); expect(validatePin('1234')).toBeNull(); expect(validatePin('x'.repeat(33))).toBeTruthy() })
  it('lockout grows then caps', () => { expect(lockoutMs(4)).toBe(0); expect(lockoutMs(5)).toBe(5000); expect(lockoutMs(8)).toBe(60000); expect(lockoutMs(50)).toBe(60000) })
})
