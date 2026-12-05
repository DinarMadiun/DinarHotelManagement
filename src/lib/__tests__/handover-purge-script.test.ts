import { describe, expect, it, vi } from 'vitest'
import {
  assertPurgeGuard,
  collectPurgeTableCounts,
  executePurgeInTransaction,
  PRESERVED_MASTER_TABLES,
  PURGE_TRANSACTIONAL_TABLES_IN_ORDER,
  type PurgePrismaLike,
} from '@/lib/purge-transaction-data'

function makeMockDb(callLog: string[]): PurgePrismaLike {
  const countZero = async () => 2
  const track = (name: string) => ({
    count: vi.fn(async () => 3),
    deleteMany: vi.fn(async () => {
      callLog.push(name)
      return { count: 3 }
    }),
  })
  return {
    folioCharge: track('FolioCharge'),
    payment: track('Payment'),
    folio: track('Folio'),
    reservation: track('Reservation'),
    kunjungan: track('Kunjungan'),
    guest: track('Guest'),
    dailyClose: track('DailyClose'),
    expense: track('Expense'),
    pettyCash: track('PettyCash'),
    importBatch: track('ImportBatch'),
    sequenceCounter: {
      count: vi.fn(async () => 1),
      deleteMany: vi.fn(async (args) => {
        callLog.push(`SequenceCounter:${args.where.counterKey}`)
        return { count: 1 }
      }),
    },
    user: { count: vi.fn(countZero) },
    room: { count: vi.fn(countZero) },
    roomType: { count: vi.fn(countZero) },
    roomTypeTariff: { count: vi.fn(countZero) },
    taxConfig: { count: vi.fn(countZero) },
    property: { count: vi.fn(countZero) },
    financialSecurityConfig: { count: vi.fn(countZero) },
    expenseCategory: { count: vi.fn(countZero) },
  }
}

describe('Handover Item 5: purge-transaction-data guards, dry-run default, counts-only output & FK order', () => {
  it('refuses unless CONFIRM_DB_HOST matches DIRECT_URL host', () => {
    expect(() =>
      assertPurgeGuard({
        env: { DIRECT_URL: 'postgresql://postgres:pw@127.0.0.1:5432/scratch' },
        confirmPurgeFlag: false,
      })
    ).toThrow(/CONFIRM_DB_HOST/)

    expect(() =>
      assertPurgeGuard({
        env: {
          DIRECT_URL: 'postgresql://postgres:pw@127.0.0.1:5432/scratch',
          CONFIRM_DB_HOST: 'other-host',
        },
        confirmPurgeFlag: false,
      })
    ).toThrow(/CONFIRM_DB_HOST/)
  })

  it('defaults to dry-run when -ConfirmPurge is omitted and refuses mismatched typed database name', () => {
    const dryRun = assertPurgeGuard({
      env: {
        DIRECT_URL: 'postgresql://postgres:pw@127.0.0.1:5432/dinar_scratch',
        CONFIRM_DB_HOST: '127.0.0.1',
      },
      confirmPurgeFlag: false,
    })
    expect(dryRun.dryRun).toBe(true)
    expect(dryRun.databaseName).toBe('dinar_scratch')

    expect(() =>
      assertPurgeGuard({
        env: {
          DIRECT_URL: 'postgresql://postgres:pw@127.0.0.1:5432/dinar_scratch',
          CONFIRM_DB_HOST: '127.0.0.1',
        },
        confirmPurgeFlag: true,
        typedDatabaseName: 'wrong_db',
      })
    ).toThrow(/did not match/)

    const apply = assertPurgeGuard({
      env: {
        DIRECT_URL: 'postgresql://postgres:pw@127.0.0.1:5432/dinar_scratch',
        CONFIRM_DB_HOST: '127.0.0.1',
      },
      confirmPurgeFlag: true,
      typedDatabaseName: 'dinar_scratch',
    })
    expect(apply.dryRun).toBe(false)
  })

  it('deletes transactional tables in exact FK-safe order, resets BUKU_TAMU counter, and preserves master tables', async () => {
    const deleteOrder: string[] = []
    const db = makeMockDb(deleteOrder)

    const counts = await collectPurgeTableCounts(db)
    expect(Object.keys(counts.transactional)).toEqual([...PURGE_TRANSACTIONAL_TABLES_IN_ORDER])
    expect(Object.keys(counts.preserved)).toEqual([...PRESERVED_MASTER_TABLES])
    expect(deleteOrder).toEqual([])

    const res = await executePurgeInTransaction(db)
    expect(deleteOrder).toEqual([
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
      'SequenceCounter:BUKU_TAMU',
    ])
    expect(res.resetBukuTamuCounters).toBe(1)
  })
})
