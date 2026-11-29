import { prisma } from './prisma'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { cookies } from 'next/headers'

// One-way bcrypt cost-12 digest of the legacy seeded password from prisma/seed.ts.
// Never store or log the plaintext seed password in application code.
const LEGACY_SEED_PASSWORD_BCRYPT_HASH =
  '$2b$12$NehylhwtJl62PW2e1D45l.sZWNIeNlXORBqOp.4ywuKdCketkBNam'

export type UserRole = 'OWNER' | 'MANAJER' | 'RESEPSIONIS' | 'ADMIN_KEUANGAN'

export interface AuthUser {
  id: string
  username: string
  nama: string
  role: UserRole
  mustChangePassword?: boolean
}

export interface ActiveDbUserRecord {
  id: string
  username: string
  nama: string
  role: UserRole
  aktif: boolean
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

export function generateToken(user: AuthUser): string {
  const secret = getJwtSecret()
  const payload: AuthUser = {
    id: user.id,
    username: user.username,
    nama: user.nama,
    role: user.role,
    ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
  }
  return jwt.sign(payload, secret, { expiresIn: '24h' })
}

export function verifyToken(token: string): AuthUser | null {
  const secret = getJwtSecret()
  try {
    return jwt.verify(token, secret) as AuthUser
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
  if (!decoded?.id) return null

  const dbUser = await findUserById(decoded.id)
  if (!dbUser || !dbUser.aktif) {
    return null
  }

  return {
    id: dbUser.id,
    username: dbUser.username,
    nama: dbUser.nama,
    role: dbUser.role,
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
      },
    })
    if (!dbUser) return null
    return {
      id: dbUser.id,
      username: dbUser.username,
      nama: dbUser.nama,
      role: dbUser.role as UserRole,
      aktif: dbUser.aktif,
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

// Permission map per role
export const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  OWNER: ['*'], // All access
  MANAJER: [
    'properti.read', 'properti.write',
    'kamar.read', 'kamar.write',
    'tarif.read', 'tarif.write', 'tarif.approve',
    'tamu.read', 'tamu.write',
    'reservasi.read', 'reservasi.write',
    'folio.read', 'folio.write', 'folio.void',
    'pengeluaran.read', 'pengeluaran.write', 'pengeluaran.approve',
    'laporan.read', 'laporan.laba',
    'tutup-hari.read', 'tutup-hari.write', 'tutup-hari.reopen',
    'users.read',
    'audit.read',
  ],
  RESEPSIONIS: [
    'kamar.read',
    'tarif.read',
    'tamu.read', 'tamu.write',
    'reservasi.read', 'reservasi.write',
    'folio.read', 'folio.write',
    'pengeluaran.read',
  ],
  ADMIN_KEUANGAN: [
    'kamar.read',
    'tarif.read',
    'tamu.read',
    'reservasi.read',
    'folio.read',
    'pengeluaran.read', 'pengeluaran.write',
    'laporan.read', 'laporan.laba',
    'tutup-hari.read',
    'audit.read',
  ],
}

export function hasPermission(role: UserRole, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[role]
  if (perms.includes('*')) return true
  return perms.includes(permission)
}
