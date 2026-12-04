import { prisma } from './prisma'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { cookies } from 'next/headers'
import { can, mapLegacyRole } from './permissions'

// One-way bcrypt cost-12 digest of the legacy seeded password from prisma/seed.ts.
// Never store or log the plaintext seed password in application code.
const LEGACY_SEED_PASSWORD_BCRYPT_HASH =
  '$2b$12$NehylhwtJl62PW2e1D45l.sZWNIeNlXORBqOp.4ywuKdCketkBNam'

export type UserRole = string

export interface AuthUser {
  id: string
  username: string
  nama: string
  role: UserRole
  aktif: boolean
  sessionVersion: number
  mustChangePassword?: boolean
}

export interface ActiveDbUserRecord {
  id: string
  username: string
  nama: string
  role: string
  aktif: boolean
  sessionVersion: number
}

interface AuthTokenPayload {
  id: string
  username: string
  nama: string
  role: 'STAFF'
  sessionVersion: number
  mustChangePassword?: boolean
}

export function getJwtSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET?.trim()
  if (!secret) {
    throw new Error('NEXTAUTH_SECRET environment variable must be set')
  }
  return secret
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12)
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash)
}

export async function isKnownSeedDefaultPassword(password: string): Promise<boolean> {
  if (!password) return false
  const digest = process.env.SEED_DEFAULT_PASSWORD_HASH?.trim() || LEGACY_SEED_PASSWORD_BCRYPT_HASH
  return bcrypt.compare(password, digest)
}

export function generateToken(user: Omit<AuthUser, 'aktif'>): string {
  const secret = getJwtSecret()
  const role = mapLegacyRole(user.role)
  if (!role || !Number.isSafeInteger(user.sessionVersion) || user.sessionVersion < 0) {
    throw new Error('Cannot create a session for an invalid user')
  }
  const payload: AuthTokenPayload = {
    id: user.id,
    username: user.username,
    nama: user.nama,
    role,
    sessionVersion: user.sessionVersion,
    ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
  }
  return jwt.sign(payload, secret, { expiresIn: '24h' })
}

export function verifyToken(token: string): AuthTokenPayload | null {
  const secret = getJwtSecret()
  try {
    const payload = jwt.verify(token, secret)
    if (
      typeof payload !== 'object' ||
      payload === null ||
      typeof payload.id !== 'string' ||
      typeof payload.username !== 'string' ||
      typeof payload.nama !== 'string' ||
      payload.role !== 'STAFF' ||
      !Number.isSafeInteger(payload.sessionVersion) ||
      payload.sessionVersion < 0 ||
      typeof payload.exp !== 'number' ||
      Date.now() >= payload.exp * 1000 ||
      (payload.mustChangePassword !== undefined && typeof payload.mustChangePassword !== 'boolean')
    ) {
      return null
    }

    return payload as AuthTokenPayload
  } catch {
    return null
  }
}

export async function resolveActiveSessionUser(
  token: string | undefined | null,
  findUserById: (id: string) => Promise<ActiveDbUserRecord | null>
): Promise<AuthUser | null> {
  if (!token) return null
  const decoded = verifyToken(token)
  if (!decoded?.id || !Number.isSafeInteger(decoded.sessionVersion)) return null

  const dbUser = await findUserById(decoded.id)
  if (
    !dbUser ||
    !dbUser.aktif ||
    !Number.isSafeInteger(dbUser.sessionVersion) ||
    dbUser.sessionVersion !== decoded.sessionVersion ||
    !mapLegacyRole(dbUser.role)
  ) {
    return null
  }

  return {
    id: dbUser.id,
    username: dbUser.username,
    nama: dbUser.nama,
    role: dbUser.role,
    aktif: true,
    sessionVersion: dbUser.sessionVersion,
    ...(decoded.mustChangePassword ? { mustChangePassword: true } : {}),
  }
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  // Fail closed if NEXTAUTH_SECRET is unset
  getJwtSecret()
  let token: string | undefined
  try {
    const cookieStore = await cookies()
    token = cookieStore.get('auth-token')?.value
  } catch {
    return null
  }
  if (!token) return null

  return resolveActiveSessionUser(token, async (id) => {
    const dbUser = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
        nama: true,
        role: true,
        aktif: true,
        sessionVersion: true,
      },
    })
    if (!dbUser) return null
    return {
      id: dbUser.id,
      username: dbUser.username,
      nama: dbUser.nama,
      role: dbUser.role,
      aktif: dbUser.aktif,
      sessionVersion: dbUser.sessionVersion,
    }
  })
}

export async function requireAuth(requiredRoles?: UserRole[]): Promise<AuthUser> {
  const user = await getCurrentUser()
  if (!user) {
    throw new Error('Unauthorized')
  }
  if (requiredRoles && !requiredRoles.includes(user.role)) {
    throw new Error('Forbidden')
  }
  return user
}

export function hasPermission(role: UserRole, permission: string): boolean {
  return can({ role, aktif: true }, permission)
}
