import crypto from 'crypto'

const ALGORITHM = 'aes-256-gcm'

export function getRequiredEncryptionKey(): string {
  const secret = process.env.ENCRYPTION_KEY?.trim()
  if (!secret) {
    throw new Error('ENCRYPTION_KEY environment variable must be set')
  }
  return secret
}

function deriveAes256Key(rawSecret: string): Buffer {
  const trimmed = rawSecret?.trim()
  if (!trimmed) {
    throw new Error('Encryption key secret must be non-empty')
  }
  return crypto.createHash('sha256').update(trimmed).digest()
}

export function encryptTextWithKey(plainText: string, rawSecret: string): string {
  const key = deriveAes256Key(rawSecret)
  if (!plainText) return ''
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv)
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`
}

export function decryptTextWithKey(
  cipherText: string,
  rawSecret: string,
  options?: { strict?: boolean }
): string {
  const key = deriveAes256Key(rawSecret)
  if (!cipherText) return ''
  const parts = cipherText.split(':')
  if (parts.length !== 3) {
    // Unencrypted legacy/seed string
    return cipherText
  }
  try {
    const iv = Buffer.from(parts[0], 'hex')
    const authTag = Buffer.from(parts[1], 'hex')
    const encrypted = Buffer.from(parts[2], 'hex')
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv)
    decipher.setAuthTag(authTag)
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
  } catch (err) {
    if (options?.strict) {
      throw err instanceof Error ? err : new Error('Failed to decrypt ciphertext with provided key')
    }
    return cipherText
  }
}

export function encryptText(plainText: string): string {
  const secret = getRequiredEncryptionKey()
  return encryptTextWithKey(plainText, secret)
}

export function decryptText(cipherText: string): string {
  const secret = getRequiredEncryptionKey()
  return decryptTextWithKey(cipherText, secret)
}
