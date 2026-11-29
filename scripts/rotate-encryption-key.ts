/**
 * Hotel Din.Ar — ENCRYPTION_KEY Rotation Script (Item 4)
 * Status: NOT RUN automatically. Dry-run by default; pass --apply to commit inside one DB transaction.
 *
 * Usage:
 *   Dry-run (verifies all Guest.nomorIdentitas rows decrypt cleanly under OLD_ENCRYPTION_KEY):
 *     CONFIRM_DB_HOST='<db-host>' OLD_ENCRYPTION_KEY='<old>' NEW_ENCRYPTION_KEY='<new-64-hex>' \
 *       pnpm --dir hotel-app exec tsx scripts/rotate-encryption-key.ts
 *
 *   Apply (re-encrypts all non-null Guest.nomorIdentitas rows in one transaction):
 *     CONFIRM_DB_HOST='<db-host>' OLD_ENCRYPTION_KEY='<old>' NEW_ENCRYPTION_KEY='<new-64-hex>' \
 *       pnpm --dir hotel-app exec tsx scripts/rotate-encryption-key.ts --apply
 *
 * Security rules:
 *   - Refuses to connect unless CONFIRM_DB_HOST matches DIRECT_URL / DATABASE_URL hostname.
 *   - Never logs or prints keys, Guest names, plaintext identity numbers, or ciphertexts.
 */

import { PrismaClient } from '@prisma/client'
import { assertConfirmedDbHost } from '../src/lib/db-host-guard'
import { rotateGuestEncryptionKeys } from '../src/lib/encryption-key-rotation'

async function main() {
  const apply = process.argv.slice(2).includes('--apply')
  const confirmedHost = assertConfirmedDbHost(process.env)

  const oldKey = process.env.OLD_ENCRYPTION_KEY ?? ''
  const newKey = process.env.NEW_ENCRYPTION_KEY ?? ''

  if (newKey.trim().length < 32) {
    console.error(
      'ERROR: NEW_ENCRYPTION_KEY must be at least 32 characters (recommended: 64 hex chars = 32 random bytes).'
    )
    process.exit(1)
  }

  const prisma = new PrismaClient()
  try {
    const result = await rotateGuestEncryptionKeys(
      {
        async listGuestsWithIdentity() {
          return prisma.guest.findMany({
            where: { nomorIdentitas: { not: null } },
            select: { id: true, nomorIdentitas: true },
            orderBy: { id: 'asc' },
          })
        },
        async applyUpdatesInTransaction(updates) {
          await prisma.$transaction(async (tx) => {
            for (const item of updates) {
              await tx.guest.update({
                where: { id: item.id },
                data: { nomorIdentitas: item.nomorIdentitas },
                select: { id: true },
              })
            }
          })
        },
      },
      { oldKey, newKey, apply }
    )

    console.log(`=== ENCRYPTION_KEY Rotation (${result.mode}) on host=${confirmedHost} ===`)
    console.log(`Guest rows with nomorIdentitas scanned : ${result.scannedCount}`)
    console.log(`Unencrypted legacy values detected     : ${result.plaintextUpgradedCount}`)
    if (result.mode === 'DRY_RUN') {
      console.log('Dry-run succeeded (0 rows modified). Re-run with --apply to commit.')
    } else {
      console.log(`Guest rows re-encrypted atomically     : ${result.reencryptedCount}`)
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error('Key rotation failed:', err instanceof Error ? err.message : 'Unknown error')
  process.exit(1)
})
