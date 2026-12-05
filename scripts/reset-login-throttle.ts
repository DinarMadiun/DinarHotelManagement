import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { Prisma, PrismaClient } from '@prisma/client'
import { can } from '../src/lib/permissions'
import { assertConfirmedDbHost } from '../src/lib/db-host-guard'

type Selection =
  | { kind: 'key'; key: string }
  | { kind: 'active' }
  | { kind: 'expired' }

function readOption(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  return index < 0 ? undefined : args[index + 1]
}

function validateArguments(args: string[]): void {
  const flags = new Set(['--apply', '--active', '--expired'])
  const values = new Set(['--key', '--actor-id'])
  const seen = new Set<string>()
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (!arg.startsWith('--') || (!flags.has(arg) && !values.has(arg))) {
      throw new Error('Unsupported argument.')
    }
    if (seen.has(arg)) throw new Error('Duplicate argument.')
    seen.add(arg)
    if (values.has(arg)) {
      const value = args[index + 1]
      if (!value || value.startsWith('--')) throw new Error('Argument value is missing.')
      index += 1
    }
  }
}

function resolveSelection(args: string[]): Selection {
  const keyIndex = args.indexOf('--key')
  const active = args.includes('--active')
  const expired = args.includes('--expired')
  const selectorCount = Number(keyIndex >= 0) + Number(active) + Number(expired)
  if (selectorCount !== 1) {
    throw new Error('Exactly one of --key, --active, or --expired is required.')
  }

  if (keyIndex >= 0) {
    const key = args[keyIndex + 1]
    if (!key || key.startsWith('--') || !/^(?:ip|user):.+$/.test(key)) {
      throw new Error('A valid throttle scope key is required.')
    }
    return { kind: 'key', key }
  }
  return active ? { kind: 'active' } : { kind: 'expired' }
}

function resolveTargetUrl(): { directUrl: string; databaseName: string } {
  for (const name of [
    'PGHOST',
    'PGHOSTADDR',
    'PGPORT',
    'PGDATABASE',
    'PGSERVICE',
    'PGSERVICEFILE',
  ]) {
    if (process.env[name] !== undefined) {
      throw new Error('A PostgreSQL target override is set.')
    }
  }

  const directUrl = process.env.DIRECT_URL?.trim()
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
    throw new Error('DIRECT_URL must be a complete PostgreSQL URL.')
  }

  const queryNames = Array.from(url.searchParams.keys())
  if (
    queryNames.some((name) => !['sslmode', 'connect_timeout'].includes(name)) ||
    new Set(queryNames).size !== queryNames.length
  ) {
    throw new Error('DIRECT_URL contains unsupported target parameters.')
  }
  let databaseName: string
  try {
    databaseName = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
  } catch {
    throw new Error('DIRECT_URL database name is invalid.')
  }
  if (!databaseName || databaseName.includes('/')) {
    throw new Error('DIRECT_URL must contain one database name.')
  }

  assertConfirmedDbHost(process.env)
  return { directUrl, databaseName }
}

function makeWhere(
  selection: Selection,
  now: Date
): Prisma.LoginThrottleWhereInput {
  if (selection.kind === 'key') {
    return { scopeKey: selection.key }
  }
  if (selection.kind === 'active') {
    return { lockedUntil: { gt: now } }
  }
  return { lockedUntil: { not: null, lte: now } }
}

async function confirmApply(databaseName: string): Promise<void> {
  if (!stdin.isTTY) {
    throw new Error('Interactive confirmation is required with --apply.')
  }
  console.log(`Target database: ${databaseName}`)
  const prompt = createInterface({ input: stdin, output: stdout })
  try {
    const answer = await prompt.question('Type the database name to confirm the reset: ')
    if (answer !== databaseName) throw new Error('Database confirmation did not match.')
  } finally {
    prompt.close()
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  validateArguments(args)

  const apply = args.includes('--apply')
  const selection = resolveSelection(args)
  const actorId = readOption(args, '--actor-id')
  if (apply && (!actorId || actorId.startsWith('--'))) {
    throw new Error('--actor-id is required with --apply.')
  }

  const target = resolveTargetUrl()
  const prisma = new PrismaClient({
    datasources: { db: { url: target.directUrl } },
    log: [],
  })

  try {
    const now = new Date()
    const where = makeWhere(selection, now)
    if (!apply) {
      const count = await prisma.loginThrottle.count({ where })
      console.log('Mode: DRY RUN')
      console.log(`Matching throttle rows: ${count}`)
      return
    }

    await confirmApply(target.databaseName)
    const count = await prisma.$transaction(async (tx) => {
      const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { id: true, role: true, aktif: true },
      })
      if (!actor || !actor.aktif || !can(actor, 'reservasi.read')) {
        throw new Error('Audit actor is unavailable.')
      }

      const result = await tx.loginThrottle.updateMany({
        where,
        data: {
          failedCount: 0,
          windowStartAt: now,
          lockedUntil: null,
        },
      })
      if (result.count > 0) {
        await tx.auditLog.create({
          data: {
            userId: actor.id,
            aksi: 'UPDATE',
            entitas: 'LoginThrottle',
            keterangan: 'Developer reset login throttle',
          },
        })
      }
      return result.count
    })

    console.log('Mode: APPLY')
    console.log(`Reset throttle rows: ${count}`)
  } finally {
    await prisma.$disconnect()
  }
}

void main().catch(() => {
  console.error('Login-throttle reset failed. No target identifiers were written to output.')
  process.exitCode = 1
})
