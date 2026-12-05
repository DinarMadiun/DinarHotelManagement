import { NextResponse } from 'next/server'

type AllowedOrigin = {
  origin: string
  host: string
}

function parseOrigin(value: string): AllowedOrigin | null {
  try {
    const url = new URL(value)
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      url.origin !== value
    ) {
      return null
    }

    return { origin: url.origin, host: url.host.toLowerCase() }
  } catch {
    return null
  }
}

function getAllowedOrigins(): AllowedOrigin[] {
  const configured = process.env.CSRF_ALLOWED_ORIGINS
  if (!configured?.trim()) return []

  const values = configured.split(',').map((value) => value.trim())
  const origins: AllowedOrigin[] = []
  for (const value of values) {
    if (!value) return []
    const origin = parseOrigin(value)
    if (!origin) return []
    origins.push(origin)
  }

  return origins
}

export function requireSameOrigin(request: Request): NextResponse | null {
  const originHeader = request.headers.get('origin')
  const hostHeader = request.headers.get('host')?.trim().toLowerCase()
  if (!originHeader || originHeader === 'null' || !hostHeader) {
    return forbidden()
  }

  const origin = parseOrigin(originHeader)
  const allowedOrigins = getAllowedOrigins()
  if (
    !origin ||
    !allowedOrigins.some((allowed) => allowed.origin === origin.origin) ||
    origin.host !== hostHeader
  ) {
    return forbidden()
  }

  return null
}

function forbidden(): NextResponse {
  return NextResponse.json({ error: 'Permintaan ditolak.' }, { status: 403 })
}
