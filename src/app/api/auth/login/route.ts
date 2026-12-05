import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  verifyPassword,
  generateToken,
  isKnownSeedDefaultPassword,
} from '@/lib/auth'
import { createAuditLog } from '@/lib/audit'
import { requireSameOrigin } from '@/lib/csrf'
import { mapLegacyRole } from '@/lib/permissions'
import {
  assertLoginThrottleConfigured,
  createLoginAttemptContext,
  extractTrustedClientIp,
  isLoginAttemptThrottled,
  LOGIN_INVALID_CREDENTIALS,
  LOGIN_UNAVAILABLE_MESSAGE,
  recordLoginAttempt,
} from '@/lib/login-throttle'

const TIMING_ONLY_BCRYPT_HASH =
  '$2b$12$pNLPF0YNtvbDxHHrQTjQbujG1GfItQsDQdjDWMzGnyWeu5ys2gIEW'

export async function POST(request: NextRequest) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  try {
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json(
        { error: 'Username dan password wajib diisi' },
        { status: 400 }
      )
    }

    if (typeof body !== 'object' || body === null) {
      return NextResponse.json(
        { error: 'Username dan password wajib diisi' },
        { status: 400 }
      )
    }
    const username = 'username' in body && typeof body.username === 'string'
      ? body.username
      : ''
    const password = 'password' in body && typeof body.password === 'string'
      ? body.password
      : ''

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Username dan password wajib diisi' },
        { status: 400 }
      )
    }

    assertLoginThrottleConfigured()
    const clientIp = extractTrustedClientIp(request.headers)
    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        nama: true,
        role: true,
        aktif: true,
        passwordHash: true,
        mustChangePassword: true,
        sessionVersion: true,
      },
    })

    const attemptContext = createLoginAttemptContext({
      username,
      user: user ? { id: user.id, username: user.username } : null,
      clientIp,
    })
    const throttled = await isLoginAttemptThrottled(attemptContext)
    const isValid = await verifyPassword(
      password,
      user?.passwordHash ?? TIMING_ONLY_BCRYPT_HASH
    )
    const role = user ? mapLegacyRole(user.role) : null
    const credentialsValid = Boolean(user?.aktif && role && isValid && !throttled)
    const attemptResult = await recordLoginAttempt(attemptContext, credentialsValid)
    if (!credentialsValid || attemptResult.blocked) {
      return NextResponse.json(
        { error: LOGIN_INVALID_CREDENTIALS },
        { status: 401 }
      )
    }

    if (!user || !role) {
      return NextResponse.json(
        { error: LOGIN_INVALID_CREDENTIALS },
        { status: 401 }
      )
    }

    const mustChangePassword =
      user.mustChangePassword || (await isKnownSeedDefaultPassword(password))

    const token = generateToken({
      id: user.id,
      username: user.username,
      nama: user.nama,
      role,
      sessionVersion: user.sessionVersion,
      mustChangePassword,
    })

    await createAuditLog({
      userId: user.id,
      aksi: 'LOGIN',
      entitas: 'User',
      entitasId: user.id,
      keterangan: `Login berhasil: ${user.username}`,
    })

    const response = NextResponse.json({
      success: true,
      mustChangePassword,
      user: {
        id: user.id,
        username: user.username,
        nama: user.nama,
        role,
        mustChangePassword,
      },
    })

    response.cookies.set('auth-token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24, // 24 hours
      path: '/',
    })

    return response
  } catch {
    return NextResponse.json(
      { error: LOGIN_UNAVAILABLE_MESSAGE },
      { status: 503 }
    )
  }
}
