import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import {
  assertLoginThrottleConfigured as assertRealLoginThrottleConfigured,
  createLoginAttemptContext,
  extractTrustedClientIp,
  isLoginAttemptThrottled,
  LOGIN_INVALID_CREDENTIALS,
  LOGIN_THROTTLE_DELAYS_MS,
  LOGIN_THROTTLE_WINDOW_MS,
  LOGIN_UNAVAILABLE_MESSAGE,
  LoginThrottleUnavailableError,
  recordLoginAttempt,
  type LoginAttemptContext,
  type LoginAttemptLogData,
  type LoginThrottleDatabase,
  type LoginThrottleRow,
  type LoginThrottleTransaction,
} from '../login-throttle'

const ORIGINAL_SECRET = process.env.LOGIN_ATTEMPT_HMAC_SECRET
const TEST_SECRET = '0123456789abcdef'.repeat(4)

type MemoryState = {
  rows: Map<string, LoginThrottleRow>
  logs: LoginAttemptLogData[]
}

function createMemoryDatabase(
  initial?: {
    rows?: LoginThrottleRow[]
    logs?: LoginAttemptLogData[]
    failWith?: Error
  }
): { database: LoginThrottleDatabase; state: MemoryState } {
  const state: MemoryState = {
    rows: new Map((initial?.rows ?? []).map((row) => [row.scopeKey, { ...row }])),
    logs: [...(initial?.logs ?? [])],
  }

  const database: LoginThrottleDatabase = {
    async $transaction<T>(
      operation: (transaction: LoginThrottleTransaction) => Promise<T>
    ): Promise<T> {
      if (initial?.failWith) throw initial.failWith

      const workingRows = new Map(
        [...state.rows].map(([key, row]) => [key, { ...row }])
      )
      const workingLogs = [...state.logs]
      const transaction: LoginThrottleTransaction = {
        loginThrottle: {
          async upsert({ where, create }) {
            const existing = workingRows.get(where.scopeKey)
            if (existing) return existing
            const row: LoginThrottleRow = {
              ...create,
              lockedUntil: null,
            }
            workingRows.set(row.scopeKey, row)
            return row
          },
          async findMany({ where }) {
            return where.scopeKey.in
              .map((scopeKey) => workingRows.get(scopeKey))
              .filter((row): row is LoginThrottleRow => row !== undefined)
              .sort((left, right) => left.scopeKey.localeCompare(right.scopeKey))
          },
          async update({ where, data }) {
            const row = workingRows.get(where.scopeKey)
            if (!row) throw new Error('Missing test throttle row')
            workingRows.set(where.scopeKey, { ...row, ...data })
          },
        },
        loginAttemptLog: {
          async create({ data }) {
            workingLogs.push(data)
          },
        },
      }

      const result = await operation(transaction)
      state.rows = workingRows
      state.logs = workingLogs
      return result
    },
  }

  return { database, state }
}

function context(
  username: string,
  ip = '203.0.113.10'
): LoginAttemptContext {
  return createLoginAttemptContext({
    username,
    user: { id: `id-${username}`, username },
    clientIp: { address: ip, scopeKey: `ip:${ip}` },
  })
}

function getRow(
  state: MemoryState,
  scopeKey: string
): LoginThrottleRow {
  const row = state.rows.get(scopeKey)
  if (!row) throw new Error(`Missing expected test row ${scopeKey}`)
  return row
}

beforeEach(() => {
  process.env.LOGIN_ATTEMPT_HMAC_SECRET = TEST_SECRET
})

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) {
    delete process.env.LOGIN_ATTEMPT_HMAC_SECRET
  } else {
    process.env.LOGIN_ATTEMPT_HMAC_SECRET = ORIGINAL_SECRET
  }
  vi.doUnmock('@/lib/prisma')
  vi.doUnmock('@/lib/auth')
  vi.doUnmock('@/lib/audit')
  vi.doUnmock('@/lib/csrf')
  vi.doUnmock('@/lib/permissions')
  vi.doUnmock('@/lib/login-throttle')
  vi.doUnmock('../login-throttle')
  vi.resetModules()
})

describe('database-backed login throttling', () => {
  it('uses independent username and IP counters', async () => {
    const { database, state } = createMemoryDatabase()
    const first = context('frontdesk')
    const second = context('nightdesk')
    const start = new Date('2026-11-29T10:00:00.000Z')

    await recordLoginAttempt(first, false, start, database)
    await recordLoginAttempt(
      second,
      false,
      new Date(start.getTime() + LOGIN_THROTTLE_DELAYS_MS[0]),
      database
    )

    expect(getRow(state, 'user:frontdesk').failedCount).toBe(1)
    expect(getRow(state, 'user:nightdesk').failedCount).toBe(1)
    expect(getRow(state, 'ip:203.0.113.10').failedCount).toBe(2)
    expect(getRow(state, 'user:frontdesk').lockedUntil).toEqual(
      new Date(start.getTime() + LOGIN_THROTTLE_DELAYS_MS[0])
    )
    expect(getRow(state, 'user:nightdesk').lockedUntil).toEqual(
      new Date(start.getTime() + LOGIN_THROTTLE_DELAYS_MS[0] * 2)
    )
  })

  it('escalates locks from 5 seconds to 15 seconds, 60 seconds, and 5 minutes', async () => {
    const { database, state } = createMemoryDatabase()
    const attempt = context('frontdesk')
    let now = new Date('2026-11-29T10:00:00.000Z')
    const starts: Date[] = []

    for (const delay of LOGIN_THROTTLE_DELAYS_MS) {
      starts.push(now)
      await recordLoginAttempt(attempt, false, now, database)
      expect(getRow(state, 'user:frontdesk').lockedUntil).toEqual(
        new Date(now.getTime() + delay)
      )
      now = new Date(now.getTime() + delay)
    }
    await recordLoginAttempt(attempt, false, now, database)
    expect(getRow(state, 'user:frontdesk').lockedUntil).toEqual(
      new Date(now.getTime() + LOGIN_THROTTLE_DELAYS_MS[3])
    )

    expect(LOGIN_THROTTLE_DELAYS_MS).toEqual([5_000, 15_000, 60_000, 300_000])
    expect(starts).toHaveLength(4)
    expect(getRow(state, 'user:frontdesk').failedCount).toBe(5)
  })

  it('does not extend an active lock and returns the same generic invalid-credentials result', async () => {
    const { database, state } = createMemoryDatabase()
    const attempt = context('frontdesk')
    const now = new Date('2026-11-29T10:00:00.000Z')
    await recordLoginAttempt(attempt, false, now, database)
    const originalLock = getRow(state, 'user:frontdesk').lockedUntil

    expect(await isLoginAttemptThrottled(attempt, now, database)).toBe(true)
    const result = await recordLoginAttempt(
      attempt,
      false,
      new Date(now.getTime() + 1_000),
      database
    )

    expect(result).toEqual({ blocked: true })
    expect(getRow(state, 'user:frontdesk').lockedUntil).toEqual(originalLock)
    expect(state.logs.at(-1)?.failureReason).toBe('LOCKED')
    expect(LOGIN_INVALID_CREDENTIALS).toBe('Username atau password salah')
  })

  it('resets both scopes after a successful login', async () => {
    const { database, state } = createMemoryDatabase()
    const attempt = context('frontdesk')
    const now = new Date('2026-11-29T10:00:00.000Z')
    await recordLoginAttempt(attempt, false, now, database)
    await recordLoginAttempt(
      attempt,
      true,
      new Date(now.getTime() + LOGIN_THROTTLE_DELAYS_MS[0]),
      database
    )

    expect(getRow(state, 'user:frontdesk').failedCount).toBe(0)
    expect(getRow(state, 'ip:203.0.113.10').failedCount).toBe(0)
    expect(getRow(state, 'user:frontdesk').lockedUntil).toBeNull()
    expect(state.logs.at(-1)?.success).toBe(true)
  })

  it('extracts only platform-trusted IP headers and ignores x-forwarded-for', () => {
    const spoofed = new Headers({ 'x-forwarded-for': '198.51.100.8' })
    expect(extractTrustedClientIp(spoofed, 'development')).toEqual({
      address: null,
      scopeKey: 'ip:local-unknown',
    })

    const trusted = new Headers({
      'x-forwarded-for': '198.51.100.8',
      'x-vercel-forwarded-for': '203.0.113.10, 10.0.0.2',
      'cf-connecting-ip': '192.0.2.5',
    })
    expect(extractTrustedClientIp(trusted, 'production')).toEqual({
      address: '203.0.113.10',
      scopeKey: 'ip:203.0.113.10',
    })
    expect(
      extractTrustedClientIp(
        new Headers({ 'cf-connecting-ip': '2001:db8::1' }),
        'production'
      )
    ).toEqual({ address: '2001:db8::1', scopeKey: 'ip:2001:db8::1' })
  })

  it('stores unknown usernames as HMAC and length only', async () => {
    const rawInput = 'pasted-secret-like-username'
    const unknownContext = createLoginAttemptContext({
      username: rawInput,
      user: null,
      clientIp: { address: '203.0.113.10', scopeKey: 'ip:203.0.113.10' },
    })
    const { database, state } = createMemoryDatabase()
    await recordLoginAttempt(
      unknownContext,
      false,
      new Date('2026-11-29T10:00:00.000Z'),
      database
    )

    const log = state.logs[0]
    expect(log).toMatchObject({
      userId: null,
      matchedUsername: null,
      unknownUsernameHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      unknownUsernameLen: Array.from(rawInput).length,
      success: false,
    })
    const serialized = JSON.stringify({ log, scopeKeys: [...state.rows.keys()] })
    expect(serialized).not.toContain(rawInput)
    expect(serialized).not.toContain(TEST_SECRET)
  })

  it('fails closed with a generic error when the HMAC secret is missing or malformed', () => {
    delete process.env.LOGIN_ATTEMPT_HMAC_SECRET
    expect(() => createLoginAttemptContext({
      username: 'unknown',
      user: null,
      clientIp: { address: null, scopeKey: 'ip:local-unknown' },
    })).toThrowError(new LoginThrottleUnavailableError())
    expect(() => createLoginAttemptContext({
      username: 'staff',
      user: { id: 'user-id', username: 'staff' },
      clientIp: { address: null, scopeKey: 'ip:local-unknown' },
    })).toThrowError(LOGIN_UNAVAILABLE_MESSAGE)

    process.env.LOGIN_ATTEMPT_HMAC_SECRET = 'malformed'
    expect(() => createLoginAttemptContext({
      username: 'unknown',
      user: null,
      clientIp: { address: null, scopeKey: 'ip:local-unknown' },
    })).toThrowError(LOGIN_UNAVAILABLE_MESSAGE)
  })

  it('hides Prisma errors and fails closed when persistence is unavailable', async () => {
    const attempt = context('frontdesk')
    const database = createMemoryDatabase({
      failWith: new Error('SQL secret user@example.com password'),
    }).database

    await expect(
      recordLoginAttempt(attempt, true, new Date(), database)
    ).rejects.toMatchObject({
      name: 'LoginThrottleUnavailableError',
      message: LOGIN_UNAVAILABLE_MESSAGE,
    })
    expect(LOGIN_UNAVAILABLE_MESSAGE).not.toContain('SQL')
    expect(LOGIN_UNAVAILABLE_MESSAGE).not.toContain(TEST_SECRET)
  })

  it('uses a bounded failure window for progressive delays', async () => {
    const { database, state } = createMemoryDatabase()
    const attempt = context('frontdesk')
    const start = new Date('2026-11-29T10:00:00.000Z')
    await recordLoginAttempt(attempt, false, start, database)
    await recordLoginAttempt(
      attempt,
      false,
      new Date(start.getTime() + LOGIN_THROTTLE_WINDOW_MS + 1),
      database
    )

    expect(getRow(state, 'user:frontdesk').failedCount).toBe(1)
    expect(getRow(state, 'user:frontdesk').windowStartAt).toEqual(
      new Date(start.getTime() + LOGIN_THROTTLE_WINDOW_MS + 1)
    )
  })
})

describe('login route generic failures', () => {
  it('returns generic 503 and 401 responses without echoing credentials or internal errors', async () => {
    const findUnique = vi.fn().mockResolvedValue(null)
    const csrfGuard = vi.fn().mockReturnValue(null)
    const verifyPassword = vi.fn().mockResolvedValue(true)
    const checkThrottle = vi
      .fn()
      .mockRejectedValue(new Error('SQL secret user@example.com password'))
    const assertConfigured = vi.fn(() => assertRealLoginThrottleConfigured())

    vi.doMock('@/lib/prisma', () => ({
      prisma: { user: { findUnique } },
    }))
    vi.doMock('@/lib/auth', () => ({
      verifyPassword,
      generateToken: vi.fn(),
      isKnownSeedDefaultPassword: vi.fn(),
    }))
    vi.doMock('@/lib/audit', () => ({ createAuditLog: vi.fn() }))
    vi.doMock('@/lib/csrf', () => ({ requireSameOrigin: csrfGuard }))
    vi.doMock('@/lib/permissions', () => ({
      mapLegacyRole: (role: unknown) => role ? 'STAFF' : null,
    }))
    vi.doMock('@/lib/login-throttle', () => ({
      assertLoginThrottleConfigured: assertConfigured,
      createLoginAttemptContext: vi.fn(() => ({ scopes: [] })),
      extractTrustedClientIp: vi.fn(() => ({
        address: null,
        scopeKey: 'ip:local-unknown',
      })),
      isLoginAttemptThrottled: checkThrottle,
      LOGIN_INVALID_CREDENTIALS,
      LOGIN_UNAVAILABLE_MESSAGE,
      recordLoginAttempt: vi.fn().mockResolvedValue({ blocked: false }),
    }))

    vi.resetModules()
    const { POST } = await import('../../app/api/auth/login/route')
    const makeRequest = () => new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000', host: 'localhost:3000' },
      body: JSON.stringify({
        username: 'known-user@example.com',
        password: 'never-echo-this-password',
      }),
    })

    delete process.env.LOGIN_ATTEMPT_HMAC_SECRET
    const unavailable = await POST(makeRequest())
    const unavailableBody = await unavailable.json()
    expect(unavailable.status).toBe(503)
    expect(unavailableBody).toEqual({ error: LOGIN_UNAVAILABLE_MESSAGE })
    expect(JSON.stringify(unavailableBody)).not.toContain('secret')
    expect(JSON.stringify(unavailableBody)).not.toContain('known-user@example.com')
    expect(JSON.stringify(unavailableBody)).not.toContain('never-echo-this-password')

    process.env.LOGIN_ATTEMPT_HMAC_SECRET = TEST_SECRET
    const databaseUnavailable = await POST(makeRequest())
    const databaseUnavailableBody = await databaseUnavailable.json()
    expect(databaseUnavailable.status).toBe(503)
    expect(databaseUnavailableBody).toEqual({ error: LOGIN_UNAVAILABLE_MESSAGE })
    expect(JSON.stringify(databaseUnavailableBody)).not.toContain('SQL')
    expect(JSON.stringify(databaseUnavailableBody)).not.toContain('secret')

    checkThrottle.mockResolvedValue(false)
    const invalid = await POST(makeRequest())
    const invalidBody = await invalid.json()
    expect(invalid.status).toBe(401)
    expect(invalidBody).toEqual({ error: LOGIN_INVALID_CREDENTIALS })
    expect(JSON.stringify(invalidBody)).not.toContain('known-user@example.com')
    expect(JSON.stringify(invalidBody)).not.toContain('never-echo-this-password')
    expect(verifyPassword).toHaveBeenLastCalledWith(
      'never-echo-this-password',
      expect.stringMatching(/^\$2b\$12\$/)
    )
  })
})
