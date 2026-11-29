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
const nama = getArg('--name')?.trim()
const role = getArg('--role')?.trim() || 'RESEPSIONIS'
const directUrl = process.env.DIRECT_URL?.trim()

if (!directUrl) {
  throw new Error('DIRECT_URL must be set.')
}
if (!username || !nama) {
  throw new Error('Usage: tsx scripts/create-admin-account.ts --username <username> --name <name> [--role RESEPSIONIS] [--apply] [--allow-remote]')
}
const accountUsername = username
const accountName = nama
if (!/^[a-zA-Z0-9._-]{3,64}$/.test(username)) {
  throw new Error('Username must be 3-64 characters using letters, digits, dot, underscore, or hyphen.')
}
if (!['OWNER', 'MANAJER', 'RESEPSIONIS', 'ADMIN_KEUANGAN'].includes(role)) {
  throw new Error('Role must be OWNER, MANAJER, RESEPSIONIS, or ADMIN_KEUANGAN.')
}

const confirmedHost = assertConfirmedDbHost(process.env)
const target = new URL(directUrl)
const databaseName = decodeURIComponent(target.pathname.replace(/^\/+/, ''))
const remoteHost = /(^|\.)((supabase\.co)|(supabase\.com)|(neon\.tech))$/i.test(confirmedHost)
  || /vercel/i.test(confirmedHost)

if (remoteHost && !allowRemote) {
  throw new Error(`Refusing remote host "${confirmedHost}". Pass --allow-remote only for an approved new database.`)
}

const prisma = new PrismaClient({ datasources: { db: { url: directUrl } } })

async function main() {
  try {
    const existing = await prisma.user.findUnique({
      where: { username: accountUsername },
      select: { id: true },
    })
    if (existing) {
      throw new Error(`Username "${accountUsername}" already exists; no account was changed.`)
    }

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'}`)
    console.log(`Target host: ${confirmedHost}`)
    console.log(`Target database: ${databaseName}`)
    console.log(`Account to create: ${accountUsername}`)
    console.log(`Role: ${role}`)

    if (!apply) {
      console.log('Dry-run only. No account or password was created.')
      return
    }

    const prompt = createInterface({ input: stdin, output: stdout })
    try {
      const answer = await prompt.question(`Type the database name '${databaseName}' to create this account: `)
      if (answer !== databaseName) {
        throw new Error('Database confirmation did not match; no account was created.')
      }
    } finally {
      prompt.close()
    }

    const password = randomBytes(32).toString('base64url')
    const passwordHash = await bcrypt.hash(password, 12)
    const user = await prisma.user.create({
      data: {
        username: accountUsername,
        nama: accountName,
        role,
        passwordHash,
        aktif: true,
        mustChangePassword: true,
      },
      select: { id: true, username: true },
    })

    console.log('Account created. Copy this one-time password now; it will not be shown again.')
    console.log(`Username: ${user.username}`)
    console.log(`Temporary password: ${password}`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error: unknown) => {
  console.error('Admin account creation failed:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
