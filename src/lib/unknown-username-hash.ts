import { createHmac } from 'node:crypto'

const SECRET_ENV_NAME = 'LOGIN_ATTEMPT_HMAC_SECRET'

export function hashUnknownUsername(username: string): string {
  const key = process.env[SECRET_ENV_NAME]?.trim() ?? ''
  if (!/^[a-f\d]{64}$/i.test(key)) {
    throw new Error(`${SECRET_ENV_NAME} must be a 32-byte secret encoded as 64 hexadecimal characters.`)
  }

  return createHmac('sha256', Buffer.from(key, 'hex')).update(username, 'utf8').digest('hex')
}
