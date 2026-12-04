import { StringDecoder } from 'node:string_decoder'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { PrismaClient } from '@prisma/client'
import { can } from '../src/lib/permissions'
import { hashFinancialKey, isFinancialKeyValid } from '../src/lib/financial-unlock'

type Operation = 'set' | 'reset'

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

function promptSecret(label: string): Promise<string> {
  if (!stdin.isTTY) {
    return Promise.reject(new Error('A TTY is required for the no-echo key prompt.'))
  }

  const previousRawMode = stdin.isRaw
  const decoder = new StringDecoder('utf8')
  let value = ''
  stdout.write(label)
  stdin.setRawMode(true)
  stdin.resume()

  return new Promise((resolve, reject) => {
    const finish = (error?: Error) => {
      stdin.off('data', onData)
      stdin.setRawMode(previousRawMode)
      stdin.pause()
      stdout.write('\n')
      if (error) reject(error)
      else resolve(value)
    }

    const onData = (chunk: Buffer) => {
      for (const character of decoder.write(chunk)) {
        if (character === '\r' || character === '\n') {
          finish()
          return
        }
        if (character === '\u0003' || character === '\u0004') {
          finish(new Error('Key entry cancelled.'))
          return
        }
        if (character === '\u007f' || character === '\b') {
          value = Array.from(value).slice(0, -1).join('')
        } else if (character >= ' ') {
          value += character
        }
      }
    }

    stdin.on('data', onData)
  })
}

async function confirmNewKey(): Promise<string> {
  const key = await promptSecret('New financial key (input hidden): ')
  const confirmation = await promptSecret('Confirm financial key (input hidden): ')
  if (key !== confirmation || !isFinancialKeyValid(key)) {
    throw new Error('Key confirmation or key policy validation failed.')
  }
  return key
}

async function main() {
  const operation = process.argv[2] as Operation | undefined
  const actorId = readOption('--actor-id')
  if ((operation !== 'set' && operation !== 'reset') || !actorId || actorId.startsWith('--')) {
    throw new Error('Usage: tsx scripts/manage-financial-key.ts <set|reset> --actor-id <active-user-id>')
  }

  const target = resolveTarget()
  await confirmDatabase(target.host, target.databaseName)
  const key = await confirmNewKey()
  const keyHash = await hashFinancialKey(key)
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
        select: { id: true, keyHash: true },
      })
      if (operation === 'set' && config?.keyHash) {
        throw new Error('Financial key is already configured.')
      }
      if (operation === 'reset' && !config) {
        throw new Error('Financial key configuration is unavailable.')
      }

      if (config) {
        await tx.financialSecurityConfig.update({
          where: { id: config.id },
          data: {
            keyHash,
            failedAttempts: 0,
            lockedUntil: null,
            updatedById: actor.id,
          },
        })
      } else {
        await tx.financialSecurityConfig.create({
          data: {
            id: 'singleton',
            keyHash,
            failedAttempts: 0,
            updatedById: actor.id,
          },
        })
      }

      await tx.financialUnlockSession.updateMany({
        where: { revokedAt: null },
        data: { revokedAt: new Date() },
      })
      await tx.auditLog.create({
        data: {
          userId: actor.id,
          aksi: 'UPDATE',
          entitas: 'FinancialSecurityConfig',
        },
      })
    })

    console.log(`Financial key ${operation === 'set' ? 'initialized' : 'reset'} successfully.`)
  } finally {
    await prisma.$disconnect()
  }
}

void main().catch(() => {
  console.error('Financial key operation failed. No key or hash was written to output.')
  process.exitCode = 1
})
