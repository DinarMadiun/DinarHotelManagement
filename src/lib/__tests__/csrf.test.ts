import { afterEach, describe, expect, it } from 'vitest'
import { requireSameOrigin } from '../csrf'

const originalAllowedOrigins = process.env.CSRF_ALLOWED_ORIGINS

afterEach(() => {
  if (originalAllowedOrigins === undefined) {
    delete process.env.CSRF_ALLOWED_ORIGINS
  } else {
    process.env.CSRF_ALLOWED_ORIGINS = originalAllowedOrigins
  }
})

function request(origin?: string, host?: string): Request {
  const headers = new Headers()
  if (origin !== undefined) headers.set('origin', origin)
  if (host !== undefined) headers.set('host', host)
  return new Request('https://hotel.example/api/mutate', { method: 'POST', headers })
}

describe('same-origin request guard', () => {
  it('accepts only configured exact origins whose authority matches Host', () => {
    process.env.CSRF_ALLOWED_ORIGINS = 'https://hotel.example, http://localhost:3000'

    expect(requireSameOrigin(request('https://hotel.example', 'hotel.example'))).toBeNull()
    expect(requireSameOrigin(request('http://localhost:3000', 'localhost:3000'))).toBeNull()
    expect(requireSameOrigin(request('https://evil.example', 'evil.example'))?.status).toBe(403)
    expect(requireSameOrigin(request('https://hotel.example', 'other.example'))?.status).toBe(403)
  })

  it('fails closed for missing, opaque, or invalid origin configuration', () => {
    delete process.env.CSRF_ALLOWED_ORIGINS
    expect(requireSameOrigin(request('https://hotel.example', 'hotel.example'))?.status).toBe(403)

    process.env.CSRF_ALLOWED_ORIGINS = 'https://hotel.example'
    expect(requireSameOrigin(request(undefined, 'hotel.example'))?.status).toBe(403)
    expect(requireSameOrigin(request('https://hotel.example'))?.status).toBe(403)
    expect(requireSameOrigin(request('null', 'hotel.example'))?.status).toBe(403)

    process.env.CSRF_ALLOWED_ORIGINS = 'https://*.hotel.example'
    expect(requireSameOrigin(request('https://desk.hotel.example', 'desk.hotel.example'))?.status)
      .toBe(403)
  })
})
