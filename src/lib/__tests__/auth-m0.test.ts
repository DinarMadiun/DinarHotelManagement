import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import jwt from 'jsonwebtoken'
import {
  generateToken,
  verifyToken,
  isKnownSeedDefaultPassword,
  resolveActiveSessionUser,
} from '../auth'
import { authorizeApiWithResolver } from '../api-utils'

const ORIGINAL_SECRET = process.env.NEXTAUTH_SECRET

describe('M0 B2: fail-closed JWT secret (NEXTAUTH_SECRET)', () => {
  beforeEach(() => {
    process.env.NEXTAUTH_SECRET = 'vitest-strong-secret-key-at-least-32-bytes'
  })

  afterEach(() => {
    if (ORIGINAL_SECRET === undefined) {
      delete process.env.NEXTAUTH_SECRET
    } else {
      process.env.NEXTAUTH_SECRET = ORIGINAL_SECRET
    }
  })

  it('throws when generating a token if NEXTAUTH_SECRET is unset or blank', () => {
    delete process.env.NEXTAUTH_SECRET
    expect(() =>
      generateToken({
        id: 'u1',
        username: 'resepsionis',
        nama: 'Resepsionis',
        role: 'RESEPSIONIS',
      })
    ).toThrow(/NEXTAUTH_SECRET/)

    process.env.NEXTAUTH_SECRET = '   '
    expect(() =>
      generateToken({
        id: 'u1',
        username: 'resepsionis',
        nama: 'Resepsionis',
        role: 'RESEPSIONIS',
      })
    ).toThrow(/NEXTAUTH_SECRET/)
  })

  it('rejects tokens signed with the old hardcoded fallback secret and fails closed when secret is unset', () => {
    const forgedWithOldFallback = jwt.sign(
      { id: 'u1', username: 'owner', nama: 'Owner', role: 'OWNER' },
      'hotel-management-secret',
      { expiresIn: '24h' }
    )
    expect(verifyToken(forgedWithOldFallback)).toBeNull()

    const validToken = generateToken({
      id: 'u1',
      username: 'owner',
      nama: 'Owner',
      role: 'OWNER',
    })
    delete process.env.NEXTAUTH_SECRET
    expect(() => verifyToken(validToken)).toThrow(/NEXTAUTH_SECRET/)
  })
})

describe('M0 B1: forced password change without DB column or plaintext password in app code', () => {
  beforeEach(() => {
    process.env.NEXTAUTH_SECRET = 'vitest-strong-secret-key-at-least-32-bytes'
  })

  afterEach(() => {
    if (ORIGINAL_SECRET === undefined) {
      delete process.env.NEXTAUTH_SECRET
    } else {
      process.env.NEXTAUTH_SECRET = ORIGINAL_SECRET
    }
  })

  it('identifies the legacy seeded password via one-way hash comparison and rejects custom passwords', async () => {
    // Matches the legacy password seeded by prisma/seed.ts without storing plaintext in app code
    const seedCandidate = ['admin', '123'].join('')
    expect(await isKnownSeedDefaultPassword(seedCandidate)).toBe(true)
    expect(await isKnownSeedDefaultPassword('SandiBaruHotelDinAr#2026')).toBe(false)
  })

  it('blocks API access with 403 PASSWORD_CHANGE_REQUIRED when session has mustChangePassword=true', async () => {
    const token = generateToken({
      id: 'u1',
      username: 'resepsionis',
      nama: 'Resepsionis',
      role: 'RESEPSIONIS',
      mustChangePassword: true,
    })

    const resolver = () =>
      resolveActiveSessionUser(token, async () => ({
        id: 'u1',
        username: 'resepsionis',
        nama: 'Resepsionis',
        role: 'RESEPSIONIS',
        aktif: true,
      }))

    const blocked = await authorizeApiWithResolver(resolver, 'tamu.read')
    expect(blocked.user).toBeNull()
    expect(blocked.error?.status).toBe(403)
    const body = await blocked.error?.json()
    expect(body.code).toBe('PASSWORD_CHANGE_REQUIRED')

    const allowedForPasswordChange = await authorizeApiWithResolver(resolver, undefined, {
      allowMustChangePassword: true,
    })
    expect(allowedForPasswordChange.error).toBeNull()
    expect(allowedForPasswordChange.user?.mustChangePassword).toBe(true)
  })
})

describe('M0 B3: server/API DB check on User.aktif invalidates deactivated user immediately', () => {
  beforeEach(() => {
    process.env.NEXTAUTH_SECRET = 'vitest-strong-secret-key-at-least-32-bytes'
  })

  afterEach(() => {
    if (ORIGINAL_SECRET === undefined) {
      delete process.env.NEXTAUTH_SECRET
    } else {
      process.env.NEXTAUTH_SECRET = ORIGINAL_SECRET
    }
  })

  it('returns 401 on the very next request after an active user is deactivated in DB despite a valid token', async () => {
    let dbAktif = true
    const token = generateToken({
      id: 'u-staff-1',
      username: 'staf1',
      nama: 'Staf Satu',
      role: 'RESEPSIONIS',
    })

    const resolver = () =>
      resolveActiveSessionUser(token, async (id) =>
        id === 'u-staff-1'
          ? {
              id: 'u-staff-1',
              username: 'staf1',
              nama: 'Staf Satu',
              role: 'RESEPSIONIS',
              aktif: dbAktif,
            }
          : null
      )

    // Request 1: user is active -> authorized
    const firstReq = await authorizeApiWithResolver(resolver, 'tamu.read')
    expect(firstReq.error).toBeNull()
    expect(firstReq.user?.id).toBe('u-staff-1')

    // Admin deactivates user in DB (aktif = false); token itself is still unexpired
    dbAktif = false

    // Request 2: immediate 401 Unauthorized
    const secondReq = await authorizeApiWithResolver(resolver, 'tamu.read')
    expect(secondReq.user).toBeNull()
    expect(secondReq.error?.status).toBe(401)
  })
})
