/**
 * Hotel Din.Ar — M0 Seed Account Remediation Script (D1)
 * Status: NOT RUN automatically. Dry-run by default; pass --apply to deactivate.
 *
 * Usage:
 *   Dry-run (read-only, prints usernames only):
 *     LEGACY_SEED_PASSWORD='<seed-password>' pnpm --dir hotel-app exec tsx scripts/secure-seed-accounts.ts
 *
 *   Apply (deactivates unused active accounts still on seed password, keeping 'owner' if needed):
 *     LEGACY_SEED_PASSWORD='<seed-password>' pnpm --dir hotel-app exec tsx scripts/secure-seed-accounts.ts --apply --keep owner
 *
 * Security rules:
 *   - Never prints any password, hash, email, or personal data (usernames and counts only).
 *   - Uses explicit column select on User so it works safely in M0 BEFORE M2 SQL migrations run.
 *   - Never deletes User rows; sets aktif = false on unused seeded accounts.
 */

import { PrismaClient } from '@prisma/client'
import { auditAndSecureSeedAccounts } from '../src/lib/seed-account-remediation'

function parseArgs(argv: string[]) {
  let apply = false
  let allowZeroActiveUsers = false
  const keepUsernames: string[] = []

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--apply') {
      apply = true
    } else if (arg === '--allow-zero-active') {
      allowZeroActiveUsers = true
    } else if (arg === '--keep' && argv[i + 1]) {
      const items = argv[i + 1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      keepUsernames.push(...items)
      i++
    }
  }

  return { apply, allowZeroActiveUsers, keepUsernames }
}

async function main() {
  const { apply, allowZeroActiveUsers, keepUsernames } = parseArgs(process.argv.slice(2))
  const legacySeedPassword = process.env.LEGACY_SEED_PASSWORD ?? ''

  if (!legacySeedPassword) {
    console.error(
      'ERROR: Set LEGACY_SEED_PASSWORD in the environment before running secure-seed-accounts.ts.'
    )
    process.exit(1)
  }

  const prisma = new PrismaClient()
  try {
    const result = await auditAndSecureSeedAccounts(
      {
        async listUsers() {
          return prisma.user.findMany({
            select: {
              id: true,
              username: true,
              aktif: true,
              passwordHash: true,
            },
            orderBy: { username: 'asc' },
          })
        },
        async deactivateUsers(userIds) {
          await prisma.user.updateMany({
            where: { id: { in: userIds } },
            data: { aktif: false },
          })
        },
      },
      {
        legacySeedPassword,
        apply,
        keepUsernames,
        allowZeroActiveUsers,
      }
    )

    console.log(`=== Seed Account Security Audit (${result.mode}) ===`)
    console.log(`Active user accounts scanned: ${result.totalActiveUsers}`)
    console.log(
      `Active accounts still on seed password (${result.matchedActiveUsernames.length}): ${
        result.matchedActiveUsernames.length > 0 ? result.matchedActiveUsernames.join(', ') : '(none)'
      }`
    )

    if (result.keptActiveOnSeedPassword.length > 0) {
      console.log(
        `WARNING — Kept active via --keep (rotate password immediately!): ${result.keptActiveOnSeedPassword.join(', ')}`
      )
    }

    if (result.mode === 'DRY_RUN') {
      console.log('Dry-run complete. Re-run with --apply to set aktif=false on matched accounts.')
    } else {
      console.log(
        `Deactivated accounts (aktif=false) (${result.deactivatedUsernames.length}): ${
          result.deactivatedUsernames.length > 0 ? result.deactivatedUsernames.join(', ') : '(none)'
        }`
      )
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((err) => {
  console.error('Remediation failed:', err instanceof Error ? err.message : 'Unknown error')
  process.exit(1)
})
