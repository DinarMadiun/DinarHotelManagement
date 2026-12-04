import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { PrismaClient } from '@prisma/client'
import { can } from '../src/lib/permissions'

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index < 0 ? undefined : process.argv[index + 1]
}

function resolveTarget() {
  for (const name of ['PGHOST', 'PGHOSTADDR', 'PGDATABASE', 'PGSERVICE', 'PGSERVICEFILE']) {
    if (process.env[name] !== undefined) {
      throw new Error('Refusing to run while a PG* target override is set.')
    }
  }

  const directUrl = process.env.DIRECT_URL
  if (!directUrl) throw new Error('DIRECT_URL must be set.')

  let url: URL
  try {
    url = new URL(directUrl)
  } catch {
    throw new Error('DIRECT_URL is invalid.')
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    url.hash
  ) {
    throw new Error('DIRECT_URL must be a complete PostgreSQL connection URL.')
  }

  const queryNames = Array.from(url.searchParams.keys())
  if (
    queryNames.some((name) => !['sslmode', 'connect_timeout'].includes(name)) ||
    new Set(queryNames).size !== queryNames.length
  ) {
    throw new Error('DIRECT_URL contains unsupported target parameters.')
  }

  const host = url.hostname
  const databaseName = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
  if (!databaseName || databaseName.includes('/')) {
    throw new Error('DIRECT_URL must contain one database name.')
  }
  if (!process.env.CONFIRM_DB_HOST || process.env.CONFIRM_DB_HOST !== host) {
    throw new Error('CONFIRM_DB_HOST must exactly match the DIRECT_URL host.')
  }

  return { directUrl, host, databaseName }
}

async function confirmDatabase(host: string, databaseName: string): Promise<void> {
  console.log(`Target host: ${host}`)
  console.log(`Target database: ${databaseName}`)
  const prompt = createInterface({ input: stdin, output: stdout })
  try {
    const answer = await prompt.question(`Type the database name '${databaseName}' to continue: `)
    if (answer !== databaseName) {
      throw new Error('Database confirmation did not match.')
    }
  } finally {
    prompt.close()
  }
}

async function main() {
  const actorId = readOption('--actor-id')
  if (!actorId) {
    throw new Error('Usage: tsx scripts/reset-financial-key-lockout.ts --actor-id <active-user-id>')
  }

  const target = resolveTarget()
  await confirmDatabase(target.host, target.databaseName)
  const prisma = new PrismaClient({
    datasources: { db: { url: target.directUrl } },
    log: [],
  })

  try {
    await prisma.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { id: true, role: true, aktif: true },
      })
      if (!actor || !actor.aktif || !can(actor, 'reservasi.read')) {
        throw new Error('Audit actor is unavailable.')
      }

      const config = await tx.financialSecurityConfig.findUnique({
        where: { id: 'singleton' },
        select: { id: true },
      })
      if (!config) throw new Error('Financial key configuration is unavailable.')

      await tx.financialSecurityConfig.update({
        where: { id: config.id },
        data: { failedAttempts: 0, lockedUntil: null },
      })
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          aksi: 'UPDATE',
          entitas: 'FinancialSecurityConfig',
        },
      })
    })

    console.log('Financial key lockout cleared.')
  } finally {
    await prisma.$disconnect()
  }
}

void main().catch(() => {
  console.error('Financial key lockout reset failed.')
  process.exitCode = 1
})
