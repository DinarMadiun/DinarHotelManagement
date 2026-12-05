import { NextRequest, NextResponse } from 'next/server'
import { authorizeApi } from '@/lib/api-utils'
import { requireSameOrigin } from '@/lib/csrf'
import {
  changeFinancialKey,
  clearFinancialUnlockCookieOptions,
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialKeyValid,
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

    if (typeof body !== 'object' || body === null || !('currentKey' in body) || !('newKey' in body)) {
      return lockedResponse()
    }

    const { currentKey, newKey } = body
    if (typeof currentKey !== 'string' || typeof newKey !== 'string') {
      return lockedResponse()
    }
    if (!isFinancialKeyValid(newKey)) {
      return NextResponse.json(
        { error: 'Kunci baru tidak memenuhi kebijakan keamanan.' },
        { status: 400 }
      )
    }

    const changed = await changeFinancialKey(auth.user, currentKey, newKey)
    if (!changed) return lockedResponse()

    const response = NextResponse.json({ success: true })
    response.cookies.set(
      FINANCIAL_UNLOCK_COOKIE,
      '',
      clearFinancialUnlockCookieOptions()
    )
    return response
  } catch {
    console.error('[financial-key] CHANGE_ROUTE_UNAVAILABLE')
    return lockedResponse()
  }
}
