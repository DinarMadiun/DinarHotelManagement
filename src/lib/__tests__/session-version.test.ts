import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import jwt from 'jsonwebtoken'
import { generateToken, resolveActiveSessionUser, verifyToken } from '../auth'

const originalSecret = process.env.NEXTAUTH_SECRET
const secret = 'session-version-test-secret-long-enough'

beforeEach(() => {
  process.env.NEXTAUTH_SECRET = secret
})

afterEach(() => {
  if (originalSecret === undefined) {
    delete process.env.NEXTAUTH_SECRET
  } else {
    process.env.NEXTAUTH_SECRET = originalSecret
  }
})

function token(sessionVersion: number): string {
  return generateToken({
    id: 'user-1',
    username: 'staff',
    nama: 'Staf',
    role: 'STAFF',
    sessionVersion,
  })
}

describe('session-version authentication', () => {
  it('accepts only a token whose sessionVersion matches the active database user', async () => {
    const validToken = token(3)
    const valid = await resolveActiveSessionUser(validToken, async () => ({
      id: 'user-1',
      username: 'staff',
      nama: 'Staf',
      role: 'RESEPSIONIS',
      aktif: true,
      sessionVersion: 3,
    }))
    expect(valid?.sessionVersion).toBe(3)
    expect(valid?.role).toBe('RESEPSIONIS')

    const stale = await resolveActiveSessionUser(validToken, async () => ({
      id: 'user-1',
      username: 'staff',
      nama: 'Staf',
      role: 'RESEPSIONIS',
      aktif: true,
      sessionVersion: 4,
    }))
    expect(stale).toBeNull()
  })

  it('rejects inactive users, missing sessionVersion claims, and unsupported roles', async () => {
    const validToken = token(0)
    const inactive = await resolveActiveSessionUser(validToken, async () => ({
      id: 'user-1',
      username: 'staff',
      nama: 'Staf',
      role: 'STAFF',
      aktif: false,
      sessionVersion: 0,
    }))
    expect(inactive).toBeNull()

    const missingVersion = jwt.sign(
      { id: 'user-1', username: 'staff', nama: 'Staf', role: 'STAFF' },
      secret
    )
    expect(verifyToken(missingVersion)).toBeNull()

    const unsupportedRole = await resolveActiveSessionUser(validToken, async () => ({
      id: 'user-1',
      username: 'staff',
      nama: 'Staf',
      role: 'UNKNOWN',
      aktif: true,
      sessionVersion: 0,
    }))
    expect(unsupportedRole).toBeNull()
  })
})
