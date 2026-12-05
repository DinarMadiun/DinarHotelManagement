import { NextRequest, NextResponse } from 'next/server'
import { authorizeApi } from '@/lib/api-utils'
import {
  clearFinancialUnlockCookieOptions,
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  getFinancialUnlockSessionExpiry,
} from '@/lib/financial-unlock'

export async function GET(request: NextRequest) {
  try {
    const auth = await authorizeApi('reservasi.read')
    if (auth.error) return auth.error

    const token = request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    const expiresAt = await getFinancialUnlockSessionExpiry(auth.user, token)
    if (expiresAt) {
      return NextResponse.json({ unlocked: true, expiresAt: expiresAt.toISOString() })
    }

    const response = NextResponse.json({ unlocked: false })
    if (token) {
      response.cookies.set(
        FINANCIAL_UNLOCK_COOKIE,
        '',
        clearFinancialUnlockCookieOptions()
      )
    }
    return response
  } catch {
    console.error('[financial-key] SESSION_ROUTE_UNAVAILABLE')
    return NextResponse.json(
      { unlocked: false, error: FINANCIAL_LOCKED_MESSAGE },
      { status: 503 }
    )
  }
}
