import { afterEach, describe, expect, it } from 'vitest'
import { createHmac } from 'node:crypto'
import { hashUnknownUsername } from '../unknown-username-hash'

const ORIGINAL_SECRET = process.env.LOGIN_ATTEMPT_HMAC_SECRET

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) {
    delete process.env.LOGIN_ATTEMPT_HMAC_SECRET
  } else {
    process.env.LOGIN_ATTEMPT_HMAC_SECRET = ORIGINAL_SECRET
  }
})

describe('unknown username HMAC', () => {
  it('uses the server-side 32-byte key and HMAC-SHA256', () => {
    const secret = '0123456789abcdef'.repeat(4)
    process.env.LOGIN_ATTEMPT_HMAC_SECRET = secret

    const expected = createHmac('sha256', Buffer.from(secret, 'hex'))
      .update('unknown-user', 'utf8')
      .digest('hex')

    expect(hashUnknownUsername('unknown-user')).toBe(expected)
  })

  it('fails closed when the secret is missing or malformed', () => {
    delete process.env.LOGIN_ATTEMPT_HMAC_SECRET
    expect(() => hashUnknownUsername('unknown-user')).toThrow(/LOGIN_ATTEMPT_HMAC_SECRET/)
    process.env.LOGIN_ATTEMPT_HMAC_SECRET = 'too-short'
    expect(() => hashUnknownUsername('unknown-user')).toThrow(/LOGIN_ATTEMPT_HMAC_SECRET/)
  })
})
