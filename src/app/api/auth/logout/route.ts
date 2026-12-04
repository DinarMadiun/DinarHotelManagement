import { NextRequest, NextResponse } from 'next/server'
import { requireSameOrigin } from '@/lib/csrf'
import {
  clearFinancialUnlockCookieOptions,
  FINANCIAL_UNLOCK_COOKIE,
  revokeFinancialUnlockSession,
} from '@/lib/financial-unlock'

export async function POST(request: NextRequest) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  await revokeFinancialUnlockSession(
    request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
  )

  const response = NextResponse.json({ success: true })
  response.cookies.set('auth-token', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
  })
  response.cookies.set(
    FINANCIAL_UNLOCK_COOKIE,
    '',
    clearFinancialUnlockCookieOptions()
  )
  return response
}
