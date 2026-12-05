import { assertConfirmedDbHost } from './db-host-guard'

export const PURGE_TRANSACTIONAL_TABLES_IN_ORDER = [
  'FolioCharge',
  'Payment',
  'Folio',
  'Reservation',
  'Kunjungan',
  'Guest',
  'DailyClose',
  'Expense',
  'PettyCash',
  'ImportBatch',
] as const

export const PRESERVED_MASTER_TABLES = [
  'User',
  'Room',
  'RoomType',
  'RoomTypeTariff',
  'TaxConfig',
  'Property',
  'FinancialSecurityConfig',
  'ExpenseCategory',
] as const

export const BUKU_TAMU_COUNTER_KEY = 'BUKU_TAMU'

export type PurgeTableName = (typeof PURGE_TRANSACTIONAL_TABLES_IN_ORDER)[number]

export interface PurgeTableCounts {
  transactional: Record<PurgeTableName, number>
  bukuTamuCounters: number
  preserved: Record<(typeof PRESERVED_MASTER_TABLES)[number], number>
}

export interface PurgeGuardInput {
  env: Record<string, string | undefined>
  confirmPurgeFlag: boolean
  typedDatabaseName?: string
  allowRemote?: boolean
}

export interface ValidatedPurgeTarget {
  directUrl: string
  host: string
  databaseName: string
  dryRun: boolean
}

export function parsePurgeConnectionTarget(
  env: Record<string, string | undefined>
): {
  directUrl: string
  host: string
  databaseName: string
} {
  const directUrl = env.DIRECT_URL?.trim() || ''
  if (!directUrl) {
    throw new Error('DIRECT_URL must be set in the environment.')
  }

  let parsed: URL
  try {
    parsed = new URL(directUrl)
  } catch {
    throw new Error('DIRECT_URL is not a valid PostgreSQL connection URL.')
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DIRECT_URL must use the postgres:// or postgresql:// scheme.')
  }

  const host = assertConfirmedDbHost({
    ...env,
    DIRECT_URL: directUrl,
  })
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
  if (!databaseName) {
    throw new Error('DIRECT_URL must include a database name in its path.')
  }

  return { directUrl, host, databaseName }
}

export function assertPurgeGuard(input: PurgeGuardInput): ValidatedPurgeTarget {
  const { directUrl, host, databaseName } = parsePurgeConnectionTarget(input.env)

  const isRemoteHost =
    /(^|\.)((supabase\.co)|(supabase\.com)|(neon\.tech))$/i.test(host) ||
    /vercel/i.test(host)
  if (isRemoteHost && !input.allowRemote) {
    throw new Error(
      `Refusing remote host "${host}". Pass -AllowRemote / --allow-remote only for an explicitly approved target.`
    )
  }

  if (!input.confirmPurgeFlag) {
    return { directUrl, host, databaseName, dryRun: true }
  }

  const typed = input.typedDatabaseName ?? ''
  if (typed !== databaseName) {
    throw new Error(
      `Refusing purge: typed database name "${typed}" did not match target database "${databaseName}".`
    )
  }

  return { directUrl, host, databaseName, dryRun: false }
}

export interface PurgePrismaLike {
  folioCharge: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  payment: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  folio: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  reservation: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  kunjungan: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  guest: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  dailyClose: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  expense: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  pettyCash: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  importBatch: { count(): Promise<number>; deleteMany(): Promise<{ count: number }> }
  sequenceCounter: {
    count(args: { where: { counterKey: string } }): Promise<number>
    deleteMany(args: { where: { counterKey: string } }): Promise<{ count: number }>
  }
  user: { count(): Promise<number> }
  room: { count(): Promise<number> }
  roomType: { count(): Promise<number> }
  roomTypeTariff: { count(): Promise<number> }
  taxConfig: { count(): Promise<number> }
  property: { count(): Promise<number> }
  financialSecurityConfig: { count(): Promise<number> }
  expenseCategory: { count(): Promise<number> }
}

export async function collectPurgeTableCounts(
  db: PurgePrismaLike
): Promise<PurgeTableCounts> {
  const [
    folioCharge,
    payment,
    folio,
    reservation,
    kunjungan,
    guest,
    dailyClose,
    expense,
    pettyCash,
    importBatch,
    bukuTamuCounters,
    user,
    room,
    roomType,
    roomTypeTariff,
    taxConfig,
    property,
    financialSecurityConfig,
    expenseCategory,
  ] = await Promise.all([
    db.folioCharge.count(),
    db.payment.count(),
    db.folio.count(),
    db.reservation.count(),
    db.kunjungan.count(),
    db.guest.count(),
    db.dailyClose.count(),
    db.expense.count(),
    db.pettyCash.count(),
    db.importBatch.count(),
    db.sequenceCounter.count({ where: { counterKey: BUKU_TAMU_COUNTER_KEY } }),
    db.user.count(),
    db.room.count(),
    db.roomType.count(),
    db.roomTypeTariff.count(),
    db.taxConfig.count(),
    db.property.count(),
    db.financialSecurityConfig.count(),
    db.expenseCategory.count(),
  ])

  return {
    transactional: {
      FolioCharge: folioCharge,
      Payment: payment,
      Folio: folio,
      Reservation: reservation,
      Kunjungan: kunjungan,
      Guest: guest,
      DailyClose: dailyClose,
      Expense: expense,
      PettyCash: pettyCash,
      ImportBatch: importBatch,
    },
    bukuTamuCounters,
    preserved: {
      User: user,
      Room: room,
      RoomType: roomType,
      RoomTypeTariff: roomTypeTariff,
      TaxConfig: taxConfig,
      Property: property,
      FinancialSecurityConfig: financialSecurityConfig,
      ExpenseCategory: expenseCategory,
    },
  }
}

/**
 * Executes transactional data purge in strict FK-safe child-to-parent order
 * within a caller-managed transaction and resets Buku Tamu sequence counters.
 * Never selects, logs, or returns row field values.
 */
export async function executePurgeInTransaction(tx: PurgePrismaLike): Promise<{
  deleted: Record<PurgeTableName, number>
  resetBukuTamuCounters: number
}> {
  const folioCharge = await tx.folioCharge.deleteMany()
  const payment = await tx.payment.deleteMany()
  const folio = await tx.folio.deleteMany()
  const reservation = await tx.reservation.deleteMany()
  const kunjungan = await tx.kunjungan.deleteMany()
  const guest = await tx.guest.deleteMany()
  const dailyClose = await tx.dailyClose.deleteMany()
  const expense = await tx.expense.deleteMany()
  const pettyCash = await tx.pettyCash.deleteMany()
  const importBatch = await tx.importBatch.deleteMany()
  const counters = await tx.sequenceCounter.deleteMany({
    where: { counterKey: BUKU_TAMU_COUNTER_KEY },
  })

  return {
    deleted: {
      FolioCharge: folioCharge.count,
      Payment: payment.count,
      Folio: folio.count,
      Reservation: reservation.count,
      Kunjungan: kunjungan.count,
      Guest: guest.count,
      DailyClose: dailyClose.count,
      Expense: expense.count,
      PettyCash: pettyCash.count,
      ImportBatch: importBatch.count,
    },
    resetBukuTamuCounters: counters.count,
  }
}
