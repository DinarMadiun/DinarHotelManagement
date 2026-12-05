import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { PrismaClient } from '@prisma/client'
import {
  assertPurgeGuard,
  collectPurgeTableCounts,
  executePurgeInTransaction,
  parsePurgeConnectionTarget,
  PRESERVED_MASTER_TABLES,
  PURGE_TRANSACTIONAL_TABLES_IN_ORDER,
} from '../src/lib/purge-transaction-data'

function hasFlag(...flags: string[]): boolean {
  return flags.some((flag) => process.argv.includes(flag))
}

function getArg(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  const confirmPurgeFlag = hasFlag('--confirm-purge', '-ConfirmPurge')
  const allowRemote = hasFlag('--allow-remote', '-AllowRemote')

  // Validate DIRECT_URL and CONFIRM_DB_HOST up front in both dry-run and purge modes.
  const target = parsePurgeConnectionTarget(process.env)

  let typedDatabaseName = getArg('--confirm-db-name')
  if (confirmPurgeFlag && !typedDatabaseName) {
    const prompt = createInterface({ input: stdin, output: stdout })
    try {
      typedDatabaseName = await prompt.question(
        `Type exact database name '${target.databaseName}' to confirm PURGE: `
      )
    } finally {
      prompt.close()
    }
  }

  const guard = assertPurgeGuard({
    env: process.env,
    confirmPurgeFlag,
    typedDatabaseName,
    allowRemote,
  })

  console.log(`Mode: ${guard.dryRun ? 'DRY RUN (no rows deleted)' : 'PURGE APPLY'}`)
  console.log(`Target host: ${guard.host}`)
  console.log(`Target database: ${guard.databaseName}`)

  const prisma = new PrismaClient({
    datasources: { db: { url: guard.directUrl } },
  })

  try {
    const beforeCounts = await collectPurgeTableCounts(prisma)

    console.log('\nRow counts (before) — Transactional tables to delete in FK-safe order:')
    for (const table of PURGE_TRANSACTIONAL_TABLES_IN_ORDER) {
      console.log(`  - ${table}: ${beforeCounts.transactional[table]}`)
    }
    console.log(`  - SequenceCounter (BUKU_TAMU): ${beforeCounts.bukuTamuCounters}`)

    console.log('\nRow counts — Preserved master/config tables:')
    for (const table of PRESERVED_MASTER_TABLES) {
      console.log(`  - ${table}: ${beforeCounts.preserved[table]}`)
    }

    if (guard.dryRun) {
      console.log(
        '\nDry-run complete. Re-run with -ConfirmPurge (or --confirm-purge) and matching typed database name to execute.'
      )
      return
    }

    const result = await prisma.$transaction((tx) => executePurgeInTransaction(tx))

    console.log('\nDeleted counts:')
    for (const table of PURGE_TRANSACTIONAL_TABLES_IN_ORDER) {
      console.log(`  - ${table}: ${result.deleted[table]}`)
    }
    console.log(`  - SequenceCounter (BUKU_TAMU) reset: ${result.resetBukuTamuCounters}`)

    const afterCounts = await collectPurgeTableCounts(prisma)
    console.log('\nPreserved table counts (after):')
    for (const table of PRESERVED_MASTER_TABLES) {
      console.log(`  - ${table}: ${afterCounts.preserved[table]}`)
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error: unknown) => {
  console.error(
    'Transactional data purge failed:',
    error instanceof Error ? error.message : error
  )
  process.exitCode = 1
})
