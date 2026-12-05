import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import bcrypt from 'bcryptjs'
import { PrismaClient } from '@prisma/client'
import { assertConfirmedDbHost } from '../src/lib/db-host-guard'

function getArg(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const apply = process.argv.includes('--apply')
const allowRemote = process.argv.includes('--allow-remote')
const username = getArg('--username')?.trim()
const directUrl = process.env.DIRECT_URL?.trim()

if (!directUrl) {
  throw new Error('DIRECT_URL must be set.')
}
if (!username) {
  throw new Error(
    'Usage: tsx scripts/reset-user-password.ts --username <username> [--apply] [--allow-remote]'
  )
}
const targetUsername = username

const confirmedHost = assertConfirmedDbHost(process.env)
const target = new URL(directUrl)
const databaseName = decodeURIComponent(target.pathname.replace(/^\/+/, ''))
const remoteHost =
  /(^|\.)((supabase\.co)|(supabase\.com)|(neon\.tech))$/i.test(confirmedHost) ||
  /vercel/i.test(confirmedHost)

if (remoteHost && !allowRemote) {
  throw new Error(
    `Refusing remote host "${confirmedHost}". Pass --allow-remote only for an approved target database.`
  )
}

const prisma = new PrismaClient({ datasources: { db: { url: directUrl } } })

async function main() {
  try {
    const existing = await prisma.user.findUnique({
      where: { username: targetUsername },
      select: { id: true, username: true, aktif: true },
    })
    if (!existing) {
      throw new Error(`Username "${targetUsername}" was not found; no password was changed.`)
    }

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'}`)
    console.log(`Target host: ${confirmedHost}`)
    console.log(`Target database: ${databaseName}`)
    console.log(`Target account: ${existing.username} (aktif=${existing.aktif})`)

    if (!apply) {
      console.log('Dry-run only. No password or session was changed.')
      return
    }

    const prompt = createInterface({ input: stdin, output: stdout })
    try {
      const answer = await prompt.question(
        `Type the database name '${databaseName}' to reset password for '${existing.username}': `
      )
      if (answer !== databaseName) {
        throw new Error('Database confirmation did not match; no password was changed.')
      }
    } finally {
      prompt.close()
    }

    const temporaryPassword = randomBytes(24).toString('base64url')
    const passwordHash = await bcrypt.hash(temporaryPassword, 12)
    const now = new Date()

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.id },
        data: {
          passwordHash,
          mustChangePassword: true,
          sessionVersion: { increment: 1 },
        },
      })
      await tx.financialUnlockSession.updateMany({
        where: { userId: existing.id, revokedAt: null },
        data: { revokedAt: now },
      })
      await tx.auditLog.create({
        data: {
          userId: existing.id,
          aksi: 'UPDATE',
          entitas: 'User',
          entitasId: existing.id,
          dataAfter: JSON.stringify({
            username: existing.username,
            passwordResetViaCli: true,
            mustChangePassword: true,
          }),
          keterangan: `Reset password CLI untuk ${existing.username}`,
        },
      })
    })

    console.log('Password reset complete. Copy this one-time password now; it will not be shown again.')
    console.log(`Username: ${existing.username}`)
    console.log(`Temporary password: ${temporaryPassword}`)
    console.log('On next login, the account must set a new password at /ganti-password.')
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error: unknown) => {
  console.error(
    'User password reset failed:',
    error instanceof Error ? error.message : error
  )
  process.exitCode = 1
})
