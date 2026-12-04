import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import {
  generateToken,
  verifyToken,
  isKnownSeedDefaultPassword,
  resolveActiveSessionUser,
} from '../auth'
import { authorizeApiWithResolver } from '../api-utils'
import {
  auditAndSecureSeedAccounts,
  SeedRemediationUserRow,
} from '../seed-account-remediation'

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
        sessionVersion: 0,
      })
    ).toThrow(/NEXTAUTH_SECRET/)

    process.env.NEXTAUTH_SECRET = '   '
    expect(() =>
      generateToken({
        id: 'u1',
        username: 'resepsionis',
        nama: 'Resepsionis',
        role: 'RESEPSIONIS',
        sessionVersion: 0,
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
      sessionVersion: 0,
    })
    delete process.env.NEXTAUTH_SECRET
    expect(() => verifyToken(validToken)).toThrow(/NEXTAUTH_SECRET/)
  })
})

describe('M0 B1: forced password change without plaintext password in app code', () => {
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
      sessionVersion: 0,
      mustChangePassword: true,
    })

    const resolver = () =>
      resolveActiveSessionUser(token, async () => ({
        id: 'u1',
        username: 'resepsionis',
        nama: 'Resepsionis',
        role: 'RESEPSIONIS',
        aktif: true,
        sessionVersion: 0,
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
      sessionVersion: 0,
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
              sessionVersion: 0,
            }
          : null
      )

    const firstReq = await authorizeApiWithResolver(resolver, 'tamu.read')
    expect(firstReq.error).toBeNull()
    expect(firstReq.user?.id).toBe('u-staff-1')

    dbAktif = false

    const secondReq = await authorizeApiWithResolver(resolver, 'tamu.read')
    expect(secondReq.user).toBeNull()
    expect(secondReq.error?.status).toBe(401)
  })
})

describe('M0 D1: secure-seed-accounts dry-run and unused account deactivation', () => {
  it('lists active accounts still using the seed password in dry-run without mutating, and deactivates them on --apply while preventing total lockout', async () => {
    const bcryptTestRounds = Number(process.env.BCRYPT_TEST_ROUNDS)
    const seedPassword = ['admin', '123'].join('')
    const rotatedHash = await bcrypt.hash('SandiOwnerKuatBaru!2026', bcryptTestRounds)
    const seedHashA = await bcrypt.hash(seedPassword, bcryptTestRounds)
    const seedHashB = await bcrypt.hash(seedPassword, bcryptTestRounds)
    const seedHashInactive = await bcrypt.hash(seedPassword, bcryptTestRounds)

    const users: SeedRemediationUserRow[] = [
      { id: 'u1', username: 'owner', aktif: true, passwordHash: rotatedHash },
      { id: 'u2', username: 'manajer', aktif: true, passwordHash: seedHashA },
      { id: 'u3', username: 'resepsionis', aktif: true, passwordHash: seedHashB },
      { id: 'u4', username: 'lama_nonaktif', aktif: false, passwordHash: seedHashInactive },
    ]
    const deactivatedIds: string[] = []

    const store = {
      listUsers: async () => users.map((u) => ({ ...u })),
      deactivateUsers: async (ids: string[]) => {
        deactivatedIds.push(...ids)
        for (const u of users) {
          if (ids.includes(u.id)) u.aktif = false
        }
      },
    }

    // 1. Dry-run by default: lists usernames only, mutates nothing
    const dryRun = await auditAndSecureSeedAccounts(store, {
      legacySeedPassword: seedPassword,
      apply: false,
    })
    expect(dryRun.mode).toBe('DRY_RUN')
    expect(dryRun.matchedActiveUsernames).toEqual(['manajer', 'resepsionis'])
    expect(dryRun.deactivatedUsernames).toEqual([])
    expect(deactivatedIds).toEqual([])
    expect(JSON.stringify(dryRun)).not.toContain(seedPassword)
    expect(JSON.stringify(dryRun)).not.toContain('$2')

    // 2. Apply mode: deactivates manajer & resepsionis because owner already rotated password
    const applied = await auditAndSecureSeedAccounts(store, {
      legacySeedPassword: seedPassword,
      apply: true,
    })
    expect(applied.mode).toBe('APPLIED')
    expect(applied.deactivatedUsernames).toEqual(['manajer', 'resepsionis'])
    expect(users.find((u) => u.username === 'owner')?.aktif).toBe(true)
    expect(users.find((u) => u.username === 'manajer')?.aktif).toBe(false)
    expect(users.find((u) => u.username === 'resepsionis')?.aktif).toBe(false)

    // 3. Safety check: refuses to deactivate ALL active accounts (zero active left) unless allowZeroActiveUsers=true
    const allStillDefault: SeedRemediationUserRow[] = [
      { id: 'u10', username: 'owner', aktif: true, passwordHash: seedHashA },
      { id: 'u11', username: 'resepsionis', aktif: true, passwordHash: seedHashB },
    ]
    await expect(
      auditAndSecureSeedAccounts(
        {
          listUsers: async () => allStillDefault,
          deactivateUsers: async () => {},
        },
        {
          legacySeedPassword: seedPassword,
          apply: true,
        }
      )
    ).rejects.toThrow(/0 active/)
  })
})
