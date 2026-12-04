import { NextRequest, NextResponse } from 'next/server'
import { authorizeApi } from '@/lib/api-utils'
import { requireSameOrigin } from '@/lib/csrf'
import {
  attemptFinancialUnlock,
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  financialUnlockCookieOptions,
} from '@/lib/financial-unlock'

function lockedResponse() {
  return NextResponse.json({ error: FINANCIAL_LOCKED_MESSAGE }, { status: 423 })
}

export async function POST(request: NextRequest) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  try {
    const auth = await authorizeApi('reservasi.read')
    if (auth.error) return auth.error

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return lockedResponse()
    }

    const key =
      typeof body === 'object' && body !== null && 'key' in body && typeof body.key === 'string'
        ? body.key
        : null
    if (key === null) return lockedResponse()

    const result = await attemptFinancialUnlock(auth.user, key)
    if (!result.unlocked) return lockedResponse()

    const response = NextResponse.json({
      unlocked: true,
      expiresAt: result.expiresAt.toISOString(),
    })
    response.cookies.set(
      FINANCIAL_UNLOCK_COOKIE,
      result.token,
      financialUnlockCookieOptions()
    )
    return response
  } catch {
    console.error('[financial-key] UNLOCK_ROUTE_UNAVAILABLE')
    return lockedResponse()
  }
}
