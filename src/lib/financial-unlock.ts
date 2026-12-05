import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import type { Prisma } from '@prisma/client'
import type { AuthUser } from './auth'
import { can } from './permissions'

export const FINANCIAL_UNLOCK_COOKIE = 'financial-unlock-token'
export const FINANCIAL_UNLOCK_TTL_MS = 15 * 60 * 1000
export const FINANCIAL_CLOCK_SKEW_LIMIT_MS = 60 * 1000
export const FINANCIAL_LOCKED_MESSAGE = 'Bagian keuangan terkunci. Hubungi administrator.'
export const FINANCIAL_CONFIG_ID = 'singleton'

const LOCKOUT_MINUTES = [1, 5, 15, 60] as const
const LOCKOUT_THRESHOLD = 5
const BCRYPT_COST = 12

type LockoutState = {
  failedAttempts: number
  lockedUntil: Date | null
}

export type FailedAttemptTransition = LockoutState & {
  activeLock: boolean
}

type FinancialConfigRow = {
  id: string
  keyHash: string | null
  failedAttempts: number
  lockedUntil: Date | null
}

type FinancialUnlockResult =
  | { unlocked: true; token: string; expiresAt: Date }
  | { unlocked: false }

type ExpiryAuditStore = {
  markExpiredAuditLogged: () => Promise<boolean>
  createExpireAudit: () => Promise<void>
}

export function isFinancialKeyValid(key: string): boolean {
  const characterCount = Array.from(key).length
  const wordCount = key.trim().split(/\s+/u).filter(Boolean).length
  return (
    Buffer.byteLength(key, 'utf8') <= 72 &&
    (characterCount >= 10 || wordCount >= 3)
  )
}

export async function hashFinancialKey(key: string): Promise<string> {
  if (!isFinancialKeyValid(key)) {
    throw new Error('Financial key does not meet the configured policy.')
  }
  return bcrypt.hash(key, BCRYPT_COST)
}

export function verifyFinancialKey(key: string, keyHash: string): Promise<boolean> {
  if (Buffer.byteLength(key, 'utf8') > 72) return Promise.resolve(false)
  return bcrypt.compare(key, keyHash)
}

export function hashUnlockToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function createUnlockToken(): string {
  return randomBytes(32).toString('base64url')
}

export function isUnlockTokenFormatValid(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token)
}

export function isFinancialClockSafe(dbUtcNow: Date, appUtcNow: Date): boolean {
  const dbTime = dbUtcNow.getTime()
  const appTime = appUtcNow.getTime()
  return (
    Number.isFinite(dbTime) &&
    Number.isFinite(appTime) &&
    Math.abs(dbTime - appTime) <= FINANCIAL_CLOCK_SKEW_LIMIT_MS
  )
}

export function getFinancialUnlockExpiry(dbUtcNow: Date): Date {
  return new Date(dbUtcNow.getTime() + FINANCIAL_UNLOCK_TTL_MS)
}

export function transitionFailedAttempt(
  state: LockoutState,
  dbUtcNow: Date
): FailedAttemptTransition | null {
  if (
    !Number.isSafeInteger(state.failedAttempts) ||
    state.failedAttempts < 0 ||
    !Number.isFinite(dbUtcNow.getTime()) ||
    (state.lockedUntil !== null && !Number.isFinite(state.lockedUntil.getTime()))
  ) {
    return null
  }

  if (state.lockedUntil && state.lockedUntil.getTime() > dbUtcNow.getTime()) {
    return { ...state, activeLock: true }
  }

  const failedAttempts = state.failedAttempts + 1
  if (!Number.isSafeInteger(failedAttempts)) return null

  if (failedAttempts < LOCKOUT_THRESHOLD) {
    return { failedAttempts, lockedUntil: null, activeLock: false }
  }

  const stage = Math.min(failedAttempts - LOCKOUT_THRESHOLD, LOCKOUT_MINUTES.length - 1)
  const lockedUntil = new Date(
    dbUtcNow.getTime() + LOCKOUT_MINUTES[stage] * 60 * 1000
  )
  return { failedAttempts, lockedUntil, activeLock: false }
}

export async function recordExpirationAuditOnce(
  store: ExpiryAuditStore
): Promise<boolean> {
  const marked = await store.markExpiredAuditLogged()
  if (!marked) return false
  await store.createExpireAudit()
  return true
}

function isValidKeyHash(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value)) {
    return false
  }
  const rounds = bcrypt.getRounds(value)
  return rounds >= 10 && rounds <= 14
}

function isValidConfig(row: FinancialConfigRow | undefined): row is FinancialConfigRow & {
  keyHash: string
} {
  return (
    row?.id === FINANCIAL_CONFIG_ID &&
    Number.isSafeInteger(row.failedAttempts) &&
    row.failedAttempts >= 0 &&
    (row.lockedUntil === null ||
      (row.lockedUntil instanceof Date && Number.isFinite(row.lockedUntil.getTime()))) &&
    isValidKeyHash(row.keyHash)
  )
}

function logSafeCode(code: 'CONFIG_UNAVAILABLE' | 'CONFIG_INVALID' | 'CLOCK_UNSAFE' | 'STORE_UNAVAILABLE') {
  console.error(`[financial-key] ${code}`)
}

async function getDatabaseUtcNow(tx: Prisma.TransactionClient): Promise<Date> {
  const rows = await tx.$queryRaw<Array<{ dbUtcNow: Date }>>`
    SELECT clock_timestamp() AS "dbUtcNow"
  `
  const value = rows[0]?.dbUtcNow
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new Error('Database clock unavailable')
  }
  return value
}

async function getPrismaClient() {
  return (await import('./prisma')).prisma
}

async function lockFinancialConfig(
  tx: Prisma.TransactionClient
): Promise<FinancialConfigRow | undefined> {
  const rows = await tx.$queryRaw<FinancialConfigRow[]>`
    SELECT "id", "keyHash", "failedAttempts", "lockedUntil"
    FROM "FinancialSecurityConfig"
    WHERE "id" = ${FINANCIAL_CONFIG_ID}
    FOR UPDATE
  `
  return rows[0]
}

async function createSafeAudit(
  tx: Prisma.TransactionClient,
  userId: string,
  action: 'UNLOCK' | 'FAIL' | 'EXPIRE' | 'UPDATE',
  entity = 'FinancialSecurityConfig'
): Promise<void> {
  await tx.auditLog.create({
    data: {
      userId,
      aksi: action,
      entitas: entity,
    },
  })
}

function isWorkingStaff(user: AuthUser): boolean {
  return can(user, 'reservasi.read')
}

export async function attemptFinancialUnlock(
  user: AuthUser,
  key: string
): Promise<FinancialUnlockResult> {
  if (!isWorkingStaff(user) || typeof key !== 'string') return { unlocked: false }

  try {
    const db = await getPrismaClient()
    return await db.$transaction(async (tx) => {
      const config = await lockFinancialConfig(tx)
      if (!config) {
        logSafeCode('CONFIG_UNAVAILABLE')
        return { unlocked: false }
      }
      const dbUtcNow = await getDatabaseUtcNow(tx)
      if (!isFinancialClockSafe(dbUtcNow, new Date())) {
        logSafeCode('CLOCK_UNSAFE')
        return { unlocked: false }
      }
      if (!isValidConfig(config)) {
        logSafeCode('CONFIG_INVALID')
        return { unlocked: false }
      }

      if (config.lockedUntil && config.lockedUntil.getTime() > dbUtcNow.getTime()) {
        await createSafeAudit(tx, user.id, 'FAIL')
        return { unlocked: false }
      }

      let keyMatches = false
      try {
        keyMatches = await verifyFinancialKey(key, config.keyHash)
      } catch {
        logSafeCode('CONFIG_INVALID')
        return { unlocked: false }
      }

      if (!keyMatches) {
        const transition = transitionFailedAttempt(config, dbUtcNow)
        if (!transition || transition.activeLock) {
          logSafeCode('CONFIG_INVALID')
          return { unlocked: false }
        }
        await tx.financialSecurityConfig.update({
          where: { id: FINANCIAL_CONFIG_ID },
          data: {
            failedAttempts: transition.failedAttempts,
            lockedUntil: transition.lockedUntil,
          },
        })
        await createSafeAudit(tx, user.id, 'FAIL')
        return { unlocked: false }
      }

      const token = createUnlockToken()
      const expiresAt = getFinancialUnlockExpiry(dbUtcNow)
      await tx.financialSecurityConfig.update({
        where: { id: FINANCIAL_CONFIG_ID },
        data: { failedAttempts: 0, lockedUntil: null },
      })
      await tx.financialUnlockSession.create({
        data: {
          tokenHash: hashUnlockToken(token),
          userId: user.id,
          unlockedAt: dbUtcNow,
          expiresAt,
        },
      })
      await createSafeAudit(tx, user.id, 'UNLOCK')
      return { unlocked: true, token, expiresAt }
    })
  } catch {
    logSafeCode('STORE_UNAVAILABLE')
    return { unlocked: false }
  }
}

async function readValidUnlockExpiry(
  user: AuthUser,
  token: string
): Promise<Date | null> {
  if (!isWorkingStaff(user) || !isUnlockTokenFormatValid(token)) return null

  try {
    const db = await getPrismaClient()
    return await db.$transaction(async (tx) => {
      const dbUtcNow = await getDatabaseUtcNow(tx)
      if (!isFinancialClockSafe(dbUtcNow, new Date())) {
        logSafeCode('CLOCK_UNSAFE')
        return null
      }

      const session = await tx.financialUnlockSession.findUnique({
        where: { tokenHash: hashUnlockToken(token) },
        include: { user: { select: { id: true, aktif: true, role: true } } },
      })
      if (!session) return null
      if (
        !(session.expiresAt instanceof Date) ||
        !Number.isFinite(session.expiresAt.getTime()) ||
        (session.revokedAt !== null &&
          (!(session.revokedAt instanceof Date) ||
            !Number.isFinite(session.revokedAt.getTime())))
      ) {
        logSafeCode('STORE_UNAVAILABLE')
        return null
      }

      if (session.expiresAt.getTime() <= dbUtcNow.getTime()) {
        await recordExpirationAuditOnce({
          markExpiredAuditLogged: async () => {
            const result = await tx.financialUnlockSession.updateMany({
              where: { id: session.id, expiredAuditLoggedAt: null },
              data: { expiredAuditLoggedAt: dbUtcNow },
            })
            return result.count === 1
          },
          createExpireAudit: () =>
            createSafeAudit(tx, session.userId, 'EXPIRE', 'FinancialUnlockSession'),
        })
        return null
      }

      if (
        session.userId !== user.id ||
        session.revokedAt !== null ||
        !session.user.aktif ||
        !can({ role: session.user.role, aktif: session.user.aktif }, 'reservasi.read')
      ) {
        return null
      }

      const config = await tx.financialSecurityConfig.findUnique({
        where: { id: FINANCIAL_CONFIG_ID },
        select: { id: true, keyHash: true, failedAttempts: true, lockedUntil: true },
      })
      if (!isValidConfig(config ?? undefined)) {
        logSafeCode(config ? 'CONFIG_INVALID' : 'CONFIG_UNAVAILABLE')
        return null
      }
      return session.expiresAt
    })
  } catch {
    logSafeCode('STORE_UNAVAILABLE')
    return null
  }
}

export function getFinancialUnlockSessionExpiry(
  user: AuthUser,
  token: string | undefined
): Promise<Date | null> {
  return token ? readValidUnlockExpiry(user, token) : Promise.resolve(null)
}

export async function isFinancialUnlocked(
  user: AuthUser,
  token: string | undefined
): Promise<boolean> {
  return (await getFinancialUnlockSessionExpiry(user, token)) !== null
}

export async function changeFinancialKey(
  user: AuthUser,
  currentKey: string,
  newKey: string
): Promise<boolean> {
  if (!isWorkingStaff(user) || !isFinancialKeyValid(newKey)) return false

  try {
    const db = await getPrismaClient()
    return await db.$transaction(async (tx) => {
      const config = await lockFinancialConfig(tx)
      if (!config) {
        logSafeCode('CONFIG_UNAVAILABLE')
        return false
      }
      const dbUtcNow = await getDatabaseUtcNow(tx)
      if (!isFinancialClockSafe(dbUtcNow, new Date())) {
        logSafeCode('CLOCK_UNSAFE')
        return false
      }
      if (!isValidConfig(config)) {
        logSafeCode('CONFIG_INVALID')
        return false
      }

      if (config.lockedUntil && config.lockedUntil.getTime() > dbUtcNow.getTime()) {
        await createSafeAudit(tx, user.id, 'FAIL')
        return false
      }

      let currentKeyMatches = false
      try {
        currentKeyMatches = await verifyFinancialKey(currentKey, config.keyHash)
      } catch {
        logSafeCode('CONFIG_INVALID')
        return false
      }

      if (!currentKeyMatches) {
        const transition = transitionFailedAttempt(config, dbUtcNow)
        if (!transition || transition.activeLock) {
          logSafeCode('CONFIG_INVALID')
          return false
        }
        await tx.financialSecurityConfig.update({
          where: { id: FINANCIAL_CONFIG_ID },
          data: {
            failedAttempts: transition.failedAttempts,
            lockedUntil: transition.lockedUntil,
          },
        })
        await createSafeAudit(tx, user.id, 'FAIL')
        return false
      }

      const keyHash = await hashFinancialKey(newKey)
      await tx.financialSecurityConfig.update({
        where: { id: FINANCIAL_CONFIG_ID },
        data: {
          keyHash,
          failedAttempts: 0,
          lockedUntil: null,
          updatedById: user.id,
        },
      })
      await tx.financialUnlockSession.updateMany({
        where: { revokedAt: null },
        data: { revokedAt: dbUtcNow },
      })
      await createSafeAudit(tx, user.id, 'UPDATE')
      return true
    })
  } catch {
    logSafeCode('STORE_UNAVAILABLE')
    return false
  }
}

export async function revokeFinancialUnlockSession(
  token: string | undefined,
  userId?: string
): Promise<void> {
  if (!token || !isUnlockTokenFormatValid(token)) return
  try {
    const db = await getPrismaClient()
    await db.financialUnlockSession.updateMany({
      where: {
        tokenHash: hashUnlockToken(token),
        revokedAt: null,
        ...(userId ? { userId } : {}),
      },
      data: { revokedAt: new Date() },
    })
  } catch {
    logSafeCode('STORE_UNAVAILABLE')
  }
}

export function financialUnlockCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    maxAge: FINANCIAL_UNLOCK_TTL_MS / 1000,
    path: '/',
  }
}

export function clearFinancialUnlockCookieOptions() {
  return {
    ...financialUnlockCookieOptions(),
    maxAge: 0,
  }
}
