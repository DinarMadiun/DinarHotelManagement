import { decryptTextWithKey, encryptTextWithKey } from './crypto'

export interface GuestIdentityRow {
  id: string
  nomorIdentitas: string | null
}

export interface GuestKeyRotationStore {
  listGuestsWithIdentity(): Promise<GuestIdentityRow[]>
  applyUpdatesInTransaction(
    updates: Array<{ id: string; nomorIdentitas: string }>
  ): Promise<void>
}

export interface RotateEncryptionKeysOptions {
  oldKey: string
  newKey: string
  apply?: boolean
}

export interface RotateEncryptionKeysResult {
  mode: 'DRY_RUN' | 'APPLIED'
  scannedCount: number
  reencryptedCount: number
  plaintextUpgradedCount: number
}

/**
 * Re-encrypts Guest.nomorIdentitas from oldKey to newKey.
 * - Dry-run by default: strictly verifies every encrypted row's GCM authTag under oldKey before any write.
 * - Apply mode: writes all re-encrypted values inside a single DB transaction.
 * - Never returns or logs keys, plaintext identity numbers, or ciphertexts.
 */
export async function rotateGuestEncryptionKeys(
  store: GuestKeyRotationStore,
  options: RotateEncryptionKeysOptions
): Promise<RotateEncryptionKeysResult> {
  const oldKey = options.oldKey?.trim() ?? ''
  const newKey = options.newKey?.trim() ?? ''

  if (!oldKey || !newKey) {
    throw new Error('Both OLD_ENCRYPTION_KEY and NEW_ENCRYPTION_KEY must be non-empty.')
  }
  if (oldKey === newKey) {
    throw new Error('NEW_ENCRYPTION_KEY must be different from OLD_ENCRYPTION_KEY.')
  }

  const allGuests = await store.listGuestsWithIdentity()
  const nonEmptyGuests = allGuests.filter(
    (g): g is { id: string; nomorIdentitas: string } =>
      typeof g.nomorIdentitas === 'string' && g.nomorIdentitas.trim().length > 0
  )

  const preparedUpdates: Array<{ id: string; nomorIdentitas: string }> = []
  let plaintextUpgradedCount = 0

  for (const guest of nonEmptyGuests) {
    const rawStored = guest.nomorIdentitas
    const isThreePartCipher = rawStored.split(':').length === 3
    let plain: string

    if (isThreePartCipher) {
      try {
        plain = decryptTextWithKey(rawStored, oldKey, { strict: true })
      } catch {
        throw new Error(
          `Aborted: failed AES-256-GCM authTag verification under OLD_ENCRYPTION_KEY on Guest id="${guest.id}". Zero rows modified.`
        )
      }
    } else {
      plain = rawStored
      plaintextUpgradedCount++
    }

    const reencrypted = encryptTextWithKey(plain, newKey)
    preparedUpdates.push({ id: guest.id, nomorIdentitas: reencrypted })
  }

  if (!options.apply) {
    return {
      mode: 'DRY_RUN',
      scannedCount: nonEmptyGuests.length,
      reencryptedCount: 0,
      plaintextUpgradedCount,
    }
  }

  if (preparedUpdates.length > 0) {
    await store.applyUpdatesInTransaction(preparedUpdates)
  }

  return {
    mode: 'APPLIED',
    scannedCount: nonEmptyGuests.length,
    reencryptedCount: preparedUpdates.length,
    plaintextUpgradedCount,
  }
}
