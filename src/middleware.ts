import { NextRequest, NextResponse } from 'next/server'
import { requireSameOrigin } from '@/lib/csrf'

// Public routes accessible without authentication
const PUBLIC_ROUTES = ['/login', '/api/auth/login']

// Routes allowed while forced password change is pending
const PASSWORD_CHANGE_ALLOWED_ROUTES = [
  '/ganti-password',
  '/api/auth/change-password',
  '/api/auth/logout',
  '/api/auth/me',
]

interface JwtPayload {
  id: string
  username: string
  role: string
  sessionVersion: number
  mustChangePassword?: boolean
  exp?: number
}

function base64UrlToUint8Array(str: string): Uint8Array {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/')
  const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4))
  const binary = atob(base64 + pad)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

async function verifyJwtHS256(token: string, secret: string): Promise<JwtPayload | null> {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null

    const [headerB64, payloadB64, signatureB64] = parts
    const encoder = new TextEncoder()
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    )

    const signatureBytes = base64UrlToUint8Array(signatureB64)
    const dataBytes = encoder.encode(`${headerB64}.${payloadB64}`)
    const isValid = await crypto.subtle.verify(
      'HMAC',
      key,
      signatureBytes.buffer as ArrayBuffer,
      dataBytes
    )
    if (!isValid) return null

    const payloadJson = new TextDecoder().decode(base64UrlToUint8Array(payloadB64))
    const payload = JSON.parse(payloadJson) as JwtPayload
    if (
      typeof payload.id !== 'string' ||
      typeof payload.username !== 'string' ||
      payload.role !== 'STAFF' ||
      !Number.isSafeInteger(payload.sessionVersion) ||
      payload.sessionVersion < 0 ||
      typeof payload.exp !== 'number' ||
      Date.now() >= payload.exp * 1000 ||
      (payload.mustChangePassword !== undefined && typeof payload.mustChangePassword !== 'boolean')
    ) {
      return null
    }
    return payload
  } catch {
    return null
  }
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    const csrfError = requireSameOrigin(request)
    if (csrfError) return csrfError
  }

  // Allow public routes
  if (PUBLIC_ROUTES.some((route) => pathname.startsWith(route))) {
    return NextResponse.next()
  }

  // Allow static files & Next.js internals
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/favicon') ||
    pathname.includes('.')
  ) {
    return NextResponse.next()
  }

  // Fail closed when NEXTAUTH_SECRET is unset (never fall back to a hardcoded secret)
  const jwtSecret = process.env.NEXTAUTH_SECRET?.trim()
  if (!jwtSecret) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Konfigurasi autentikasi server belum lengkap' },
        { status: 500 }
      )
    }
    return NextResponse.redirect(new URL('/login', request.url))
  }

  // Get auth token from cookie
  const token = request.cookies.get('auth-token')?.value

  if (!token) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('redirect', pathname)
    return NextResponse.redirect(loginUrl)
  }

  // The server/API auth resolver compares sessionVersion and aktif against the DB.
  const user = await verifyJwtHS256(token, jwtSecret)
  if (!user) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: 'Token tidak valid' }, { status: 401 })
    }
    const response = NextResponse.redirect(new URL('/login', request.url))
    response.cookies.delete('auth-token')
    return response
  }

  // Enforce forced password change for seeded default credentials
  if (
    user.mustChangePassword &&
    !PASSWORD_CHANGE_ALLOWED_ROUTES.some((route) => pathname.startsWith(route))
  ) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        {
          error: 'Anda wajib mengganti password bawaan terlebih dahulu.',
          code: 'PASSWORD_CHANGE_REQUIRED',
        },
        { status: 403 }
      )
    }
    return NextResponse.redirect(new URL('/ganti-password', request.url))
  }

  // Inject user info to request headers for downstream use
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-user-id', user.id)
  requestHeaders.set('x-user-role', 'STAFF')
  requestHeaders.set('x-user-username', user.username)

  return NextResponse.next({ request: { headers: requestHeaders } })
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
}
