import { isIP } from 'node:net'
import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import {
  assertUnknownUsernameHashSecret,
  hashUnknownUsername,
} from './unknown-username-hash'

export const LOGIN_INVALID_CREDENTIALS = 'Username atau password salah'
export const LOGIN_UNAVAILABLE_MESSAGE = 'Login sementara tidak tersedia. Coba lagi.'
export const LOGIN_THROTTLE_WINDOW_MS = 15 * 60 * 1000
export const LOGIN_THROTTLE_DELAYS_MS = [5_000, 15_000, 60_000, 5 * 60_000] as const

const SERIALIZATION_RETRIES = 3

type ScopeType = 'USERNAME' | 'IP'

export interface LoginThrottleRow {
  scopeKey: string
  scopeType: string
  failedCount: number
  windowStartAt: Date
  lockedUntil: Date | null
  updatedAt?: Date
}

export interface LoginAttemptLogData {
  userId: string | null
  matchedUsername: string | null
  unknownUsernameHash: string | null
  unknownUsernameLen: number | null
  success: boolean
  failureReason: string | null
  ipAddress: string | null
}

export interface LoginThrottleTransaction {
  loginThrottle: {
    upsert(args: {
      where: { scopeKey: string }
      create: {
        scopeKey: string
        scopeType: ScopeType
        failedCount: number
        windowStartAt: Date
      }
      update: Record<string, never>
    }): Promise<LoginThrottleRow>
    findMany(args: {
      where: { scopeKey: { in: string[] } }
      orderBy: { scopeKey: 'asc' }
    }): Promise<LoginThrottleRow[]>
    update(args: {
      where: { scopeKey: string }
      data: {
        failedCount: number
        windowStartAt: Date
        lockedUntil: Date | null
      }
    }): Promise<unknown>
  }
  loginAttemptLog: {
    create(args: { data: LoginAttemptLogData }): Promise<unknown>
  }
}

export interface LoginThrottleDatabase {
  $transaction<T>(
    operation: (transaction: LoginThrottleTransaction) => Promise<T>
  ): Promise<T>
}

export interface TrustedClientIp {
  address: string | null
  scopeKey: string
}

export interface LoginAttemptContext {
  userId: string | null
  matchedUsername: string | null
  unknownUsernameHash: string | null
  unknownUsernameLen: number | null
  ipAddress: string | null
  scopes: Array<{ scopeKey: string; scopeType: ScopeType }>
}

export class LoginThrottleUnavailableError extends Error {
  constructor() {
    super(LOGIN_UNAVAILABLE_MESSAGE)
    this.name = 'LoginThrottleUnavailableError'
  }
}

const defaultDatabase: LoginThrottleDatabase = {
  $transaction<T>(operation: (transaction: LoginThrottleTransaction) => Promise<T>) {
    return prisma.$transaction(
      (transaction) => operation(transaction),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    )
  },
}

function isSerializationConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2034'
  )
}

async function runAtomic<T>(
  operation: (transaction: LoginThrottleTransaction) => Promise<T>,
  database: LoginThrottleDatabase
): Promise<T> {
  for (let attempt = 0; attempt < SERIALIZATION_RETRIES; attempt += 1) {
    try {
      return await database.$transaction(operation)
    } catch (error) {
      if (isSerializationConflict(error) && attempt + 1 < SERIALIZATION_RETRIES) {
        continue
      }
      throw new LoginThrottleUnavailableError()
    }
  }
  throw new LoginThrottleUnavailableError()
}

export function assertLoginThrottleConfigured(): void {
  try {
    assertUnknownUsernameHashSecret()
  } catch {
    throw new LoginThrottleUnavailableError()
  }
}

export function normalizeLoginUsername(username: string): string {
  return username.trim().normalize('NFKC').toLowerCase()
}

function parseIpAddress(value: string | null): string | null {
  if (!value) return null
  const firstAddress = value.split(',')[0]?.trim()
  if (!firstAddress || !isIP(firstAddress)) return null
  return firstAddress.toLowerCase()
}

export function extractTrustedClientIp(
  headers: Headers,
  nodeEnv: string | undefined = process.env.NODE_ENV
): TrustedClientIp {
  const address =
    parseIpAddress(headers.get('x-vercel-forwarded-for')) ??
    parseIpAddress(headers.get('cf-connecting-ip'))

  if (address) return { address, scopeKey: `ip:${address}` }
  if (nodeEnv === 'production') {
    throw new LoginThrottleUnavailableError()
  }
  return { address: null, scopeKey: 'ip:local-unknown' }
}

export function createLoginAttemptContext(input: {
  username: string
  user: { id: string; username: string } | null
  clientIp: TrustedClientIp
}): LoginAttemptContext {
  assertLoginThrottleConfigured()
  const normalizedUsername = normalizeLoginUsername(input.username)
  let unknownUsernameHash: string | null = null
  let unknownUsernameLen: number | null = null
  let usernameScopeKey: string

  if (input.user) {
    usernameScopeKey = `user:${normalizeLoginUsername(input.user.username)}`
  } else {
    try {
      unknownUsernameHash = hashUnknownUsername(normalizedUsername)
    } catch {
      throw new LoginThrottleUnavailableError()
    }
    unknownUsernameLen = Array.from(input.username).length
    usernameScopeKey = `user:hmac:${unknownUsernameHash}`
  }

  const scopes: LoginAttemptContext['scopes'] = [
    { scopeKey: usernameScopeKey, scopeType: 'USERNAME' },
    { scopeKey: input.clientIp.scopeKey, scopeType: 'IP' },
  ]
  scopes.sort((left, right) => left.scopeKey.localeCompare(right.scopeKey))

  return {
    userId: input.user?.id ?? null,
    matchedUsername: input.user?.username ?? null,
    unknownUsernameHash,
    unknownUsernameLen,
    ipAddress: input.clientIp.address,
    scopes,
  }
}

function lockDuration(failedCount: number): number {
  const delayIndex = Math.min(failedCount - 1, LOGIN_THROTTLE_DELAYS_MS.length - 1)
  return LOGIN_THROTTLE_DELAYS_MS[Math.max(0, delayIndex)]
}

async function readThrottleRows(
  transaction: LoginThrottleTransaction,
  context: LoginAttemptContext,
  now: Date
): Promise<LoginThrottleRow[]> {
  for (const scope of context.scopes) {
    await transaction.loginThrottle.upsert({
      where: { scopeKey: scope.scopeKey },
      create: {
        scopeKey: scope.scopeKey,
        scopeType: scope.scopeType,
        failedCount: 0,
        windowStartAt: now,
      },
      update: {},
    })
  }
  return transaction.loginThrottle.findMany({
    where: { scopeKey: { in: context.scopes.map((scope) => scope.scopeKey) } },
    orderBy: { scopeKey: 'asc' },
  }).then((rows) => {
    const expectedTypes = new Map<string, ScopeType>(
      context.scopes.map((scope) => [scope.scopeKey, scope.scopeType] as const)
    )
    if (
      rows.length !== context.scopes.length ||
      rows.some(
        (row) =>
          expectedTypes.get(row.scopeKey) !== row.scopeType ||
          !Number.isSafeInteger(row.failedCount) ||
          row.failedCount < 0 ||
          Number.isNaN(row.windowStartAt.getTime()) ||
          (row.lockedUntil !== null && Number.isNaN(row.lockedUntil.getTime()))
      )
    ) {
      throw new Error('Login throttle state is invalid.')
    }
    return rows
  })
}

function isLocked(rows: LoginThrottleRow[], now: Date): boolean {
  return rows.some((row) => row.lockedUntil !== null && row.lockedUntil > now)
}

export async function isLoginAttemptThrottled(
  context: LoginAttemptContext,
  now = new Date(),
  database: LoginThrottleDatabase = defaultDatabase
): Promise<boolean> {
  return runAtomic(async (transaction) => {
    const rows = await readThrottleRows(transaction, context, now)
    return isLocked(rows, now)
  }, database)
}

export async function recordLoginAttempt(
  context: LoginAttemptContext,
  success: boolean,
  now = new Date(),
  database: LoginThrottleDatabase = defaultDatabase
): Promise<{ blocked: boolean }> {
  return runAtomic(async (transaction) => {
    const rows = await readThrottleRows(transaction, context, now)
    if (isLocked(rows, now)) {
      await transaction.loginAttemptLog.create({
        data: {
          ...contextLogData(context),
          success: false,
          failureReason: 'LOCKED',
        },
      })
      return { blocked: true }
    }

    if (success) {
      await Promise.all(
        rows.map((row) =>
          transaction.loginThrottle.update({
            where: { scopeKey: row.scopeKey },
            data: { failedCount: 0, windowStartAt: now, lockedUntil: null },
          })
        )
      )
      await transaction.loginAttemptLog.create({
        data: {
          ...contextLogData(context),
          success: true,
          failureReason: null,
        },
      })
      return { blocked: false }
    }

    await Promise.all(
      rows.map((row) => {
        const elapsed = now.getTime() - row.windowStartAt.getTime()
        const withinWindow =
          elapsed >= 0 && elapsed < LOGIN_THROTTLE_WINDOW_MS
        const failedCount = withinWindow ? row.failedCount + 1 : 1
        const windowStartAt = withinWindow ? row.windowStartAt : now
        return transaction.loginThrottle.update({
          where: { scopeKey: row.scopeKey },
          data: {
            failedCount,
            windowStartAt,
            lockedUntil: new Date(now.getTime() + lockDuration(failedCount)),
          },
        })
      })
    )
    await transaction.loginAttemptLog.create({
      data: {
        ...contextLogData(context),
        success: false,
        failureReason: 'INVALID_CREDENTIALS',
      },
    })
    return { blocked: false }
  }, database)
}

function contextLogData(context: LoginAttemptContext): Omit<
  LoginAttemptLogData,
  'success' | 'failureReason'
> {
  return {
    userId: context.userId,
    matchedUsername: context.matchedUsername,
    unknownUsernameHash: context.unknownUsernameHash,
    unknownUsernameLen: context.unknownUsernameLen,
    ipAddress: context.ipAddress,
  }
}
