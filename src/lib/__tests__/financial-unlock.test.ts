import { describe, expect, it, vi } from 'vitest'
import {
  FINANCIAL_CLOCK_SKEW_LIMIT_MS,
  FINANCIAL_UNLOCK_TTL_MS,
  createUnlockToken,
  getFinancialUnlockExpiry,
  hashFinancialKey,
  hashUnlockToken,
  isFinancialClockSafe,
  isFinancialKeyValid,
  isUnlockTokenFormatValid,
  recordExpirationAuditOnce,
  transitionFailedAttempt,
  verifyFinancialKey,
} from '../financial-unlock'

describe('financial key policy', () => {
  it('accepts the minimum character or word boundary and preserves entered whitespace', async () => {
    expect(isFinancialKeyValid('123456789')).toBe(false)
    expect(isFinancialKeyValid('1234567890')).toBe(true)
    expect(isFinancialKeyValid('one two three')).toBe(true)

    const exactKey = '  one  two three  '
    const hash = await hashFinancialKey(exactKey)
    await expect(verifyFinancialKey(exactKey, hash)).resolves.toBe(true)
    await expect(verifyFinancialKey(exactKey.trim(), hash)).resolves.toBe(false)
  })

  it('rejects keys longer than 72 UTF-8 bytes before bcrypt truncation', () => {
    expect(isFinancialKeyValid('a'.repeat(72))).toBe(true)
    expect(isFinancialKeyValid('a'.repeat(73))).toBe(false)
    expect(isFinancialKeyValid('é'.repeat(36))).toBe(true)
    expect(isFinancialKeyValid('é'.repeat(37))).toBe(false)
  })

  it('rejects overlong unlock attempts before bcrypt comparison', async () => {
    const hash = await hashFinancialKey('A sufficiently long financial key')
    await expect(verifyFinancialKey('A sufficiently long financial key' + 'x'.repeat(73), hash))
      .resolves.toBe(false)
  })
})

describe('global lockout progression', () => {
  it('progresses through 1m, 5m, 15m, and 60m, then caps at 60m', () => {
    let state = { failedAttempts: 0, lockedUntil: null as Date | null }
    let now = new Date('2026-12-04T00:00:00.000Z')
    const durations = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 60 * 60_000]

    for (let failure = 0; failure < 4; failure += 1) {
      const transition = transitionFailedAttempt(state, now)
      expect(transition).not.toBeNull()
      state = { failedAttempts: transition!.failedAttempts, lockedUntil: transition!.lockedUntil }
    }

    for (const duration of durations) {
      const transition = transitionFailedAttempt(state, now)
      expect(transition).not.toBeNull()
      state = { failedAttempts: transition!.failedAttempts, lockedUntil: transition!.lockedUntil }
      expect(state.lockedUntil!.getTime() - now.getTime()).toBe(duration)
      now = state.lockedUntil!
    }
  })

  it('does not increment attempts or extend an active lock', () => {
    const now = new Date('2026-12-04T00:00:00.000Z')
    const lockedUntil = new Date(now.getTime() + 60_000)
    expect(
      transitionFailedAttempt({ failedAttempts: 5, lockedUntil }, now)
    ).toEqual({ failedAttempts: 5, lockedUntil, activeLock: true })
  })

  it('sets unlock expiry to exactly 15 minutes after the database clock', () => {
    const now = new Date('2026-12-04T00:00:00.000Z')
    expect(getFinancialUnlockExpiry(now).getTime() - now.getTime()).toBe(FINANCIAL_UNLOCK_TTL_MS)
  })
})

describe('financial clock and safe token handling', () => {
  it('allows exactly 60 seconds of skew and fails closed beyond it', () => {
    const appNow = new Date('2026-12-04T00:00:00.000Z')
    expect(
      isFinancialClockSafe(
        new Date(appNow.getTime() + FINANCIAL_CLOCK_SKEW_LIMIT_MS),
        appNow
      )
    ).toBe(true)
    expect(
      isFinancialClockSafe(
        new Date(appNow.getTime() + FINANCIAL_CLOCK_SKEW_LIMIT_MS + 1),
        appNow
      )
    ).toBe(false)
    expect(isFinancialClockSafe(new Date(Number.NaN), appNow)).toBe(false)
  })

  it('generates opaque tokens and persists only a one-way SHA-256 digest', () => {
    const token = createUnlockToken()
    const tokenHash = hashUnlockToken(token)
    expect(isUnlockTokenFormatValid(token)).toBe(true)
    expect(tokenHash).not.toBe(token)
    expect(hashUnlockToken(token)).toBe(tokenHash)
    expect(createUnlockToken()).not.toBe(token)
  })
})

describe('one-time expiry audit', () => {
  it('writes EXPIRE only when the atomic expiredAuditLoggedAt guard succeeds', async () => {
    let marked = false
    const createExpireAudit = vi.fn()
    const store = {
      markExpiredAuditLogged: async () => {
        if (marked) return false
        marked = true
        return true
      },
      createExpireAudit,
    }

    await expect(recordExpirationAuditOnce(store)).resolves.toBe(true)
    await expect(recordExpirationAuditOnce(store)).resolves.toBe(false)
    expect(createExpireAudit).toHaveBeenCalledTimes(1)
  })
})
