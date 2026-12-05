import { createHmac } from 'node:crypto'

const SECRET_ENV_NAME = 'LOGIN_ATTEMPT_HMAC_SECRET'

function getSecret(): Buffer {
  const key = process.env[SECRET_ENV_NAME]?.trim() ?? ''
  if (!/^[a-f\d]{64}$/i.test(key)) {
    throw new Error(`${SECRET_ENV_NAME} must be a 32-byte secret encoded as 64 hexadecimal characters.`)
  }
  return Buffer.from(key, 'hex')
}

export function assertUnknownUsernameHashSecret(): void {
  getSecret()
}

export function hashUnknownUsername(username: string): string {
  return createHmac('sha256', getSecret()).update(username, 'utf8').digest('hex')
}
