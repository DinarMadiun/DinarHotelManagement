import { PrismaClient } from '@prisma/client'
import { assertConfirmedDbHost } from '../src/lib/db-host-guard'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'

const args = new Set(process.argv.slice(2))
const apply = args.has('--apply')
const allowRemote = args.has('--allow-remote')
const directUrl = process.env.DIRECT_URL?.trim()

if (!directUrl) {
  throw new Error('DIRECT_URL must be set.')
}

const confirmedHost = assertConfirmedDbHost(process.env)
const databaseUrl = new URL(directUrl)
const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\/+/, ''))
const remoteHost = /(^|\.)((supabase\.co)|(supabase\.com)|(neon\.tech))$/i.test(confirmedHost)
  || /vercel/i.test(confirmedHost)

if (remoteHost && !allowRemote) {
  throw new Error(`Refusing remote host "${confirmedHost}". Pass --allow-remote only for an approved target.`)
}

const now = new Date()
const cutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000)
const prisma = new PrismaClient({ datasources: { db: { url: directUrl } } })

async function main() {
  try {
    const oldAttempts = await prisma.loginAttemptLog.count({
      where: { createdAt: { lt: cutoff } },
    })
    const expiredThrottles = await prisma.loginThrottle.count({
      where: {
        updatedAt: { lt: cutoff },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
    })

    console.log(`Mode: ${apply ? 'APPLY' : 'DRY RUN'}`)
    console.log(`Target host: ${confirmedHost}`)
    console.log(`Target database: ${databaseName}`)
    console.log(`LoginAttemptLog rows older than 90 days: ${oldAttempts}`)
    console.log(`Expired LoginThrottle rows older than 90 days: ${expiredThrottles}`)

    if (!apply) {
      return
    }

    const prompt = createInterface({ input: stdin, output: stdout })
    try {
      const answer = await prompt.question(`Type the database name '${databaseName}' to purge these rows: `)
      if (answer !== databaseName) {
        throw new Error('Database confirmation did not match; no rows were deleted.')
      }
    } finally {
      prompt.close()
    }

    const [attemptResult, throttleResult] = await prisma.$transaction([
      prisma.loginAttemptLog.deleteMany({ where: { createdAt: { lt: cutoff } } }),
      prisma.loginThrottle.deleteMany({
        where: {
          updatedAt: { lt: cutoff },
          OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
        },
      }),
    ])

    console.log(`Purged LoginAttemptLog rows: ${attemptResult.count}`)
    console.log(`Purged expired LoginThrottle rows: ${throttleResult.count}`)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error: unknown) => {
  console.error('Login retention purge failed:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
