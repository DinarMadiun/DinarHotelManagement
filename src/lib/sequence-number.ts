import type { Prisma, PrismaClient } from '@prisma/client'
import { extractWibWallClock } from './wib-time'

export type BukuTamuResetPeriod = 'YEARLY' | 'MONTHLY' | 'NEVER'

export interface BukuTamuFormatOptions {
  prefix?: string
  zeroPad?: number
}

export interface AssignVisitBukuTamuInput {
  kunjunganId: string
  checkInAt: Date
  resetPeriod?: BukuTamuResetPeriod
  startingNumber?: number
  manualOverride?: number | null
  simulateFailureAfterIncrement?: boolean
}

export interface AssignVisitBukuTamuResult {
  nomorBukuTamu: number
  bukuTamuPeriode: string
  isManualOverride: boolean
}

export interface VisitBukuTamuState {
  nomorBukuTamu: number
  bukuTamuPeriode: string
}

export interface LockedBukuTamuTransactionContext {
  incrementCounter(
    counterKey: string,
    periodKey: string,
    initialStartValue?: number
  ): Promise<number>
  advanceCounterFloor(counterKey: string, periodKey: string, floorValue: number): Promise<void>
  getVisitBukuTamu(kunjunganId: string): Promise<VisitBukuTamuState | null>
  isBukuTamuTaken(
    bukuTamuPeriode: string,
    nomorBukuTamu: number,
    excludeKunjunganId: string
  ): Promise<boolean>
  saveVisitBukuTamu(
    kunjunganId: string,
    bukuTamuPeriode: string,
    nomorBukuTamu: number
  ): Promise<void>
}

export interface LockedBukuTamuStore {
  runLockedTransaction<T>(
    lockKeys: string[],
    fn: (ctx: LockedBukuTamuTransactionContext) => Promise<T>
  ): Promise<T>
}

/**
 * Formats an integer "Buku Tamu No." at display time ("-" when null/undefined, plain "1", "2" by default).
 */
export function formatBukuTamuDisplay(
  sequenceValue: number | null | undefined,
  options?: BukuTamuFormatOptions
): string {
  if (sequenceValue === null || sequenceValue === undefined) {
    return '-'
  }
  if (!Number.isInteger(sequenceValue) || sequenceValue < 1) {
    throw new Error(`Invalid Buku Tamu sequence number: ${sequenceValue}`)
  }
  const prefix = options?.prefix ?? ''
  const zeroPad = Math.max(0, Math.trunc(options?.zeroPad ?? 0))
  const digits =
    zeroPad > 0 ? String(sequenceValue).padStart(zeroPad, '0') : String(sequenceValue)
  return `${prefix}${digits}`
}

export function formatBukuTamuNumber(
  sequenceValue: number,
  options?: BukuTamuFormatOptions
): string {
  return formatBukuTamuDisplay(sequenceValue, options)
}

export function getBukuTamuPeriodKey(
  instant: Date,
  resetPeriod: BukuTamuResetPeriod = 'YEARLY'
): string {
  const wib = extractWibWallClock(instant)
  switch (resetPeriod) {
    case 'YEARLY':
      return String(wib.year)
    case 'MONTHLY':
      return `${wib.year}${String(wib.month).padStart(2, '0')}`
    case 'NEVER':
      return 'ALL'
  }
}

/**
 * Auto-assigns or manually overrides integer "Buku Tamu No." on a Kunjungan (visit):
 * - Digital Invoice numbering was deferred per Consolidated Work Order A1; SequenceCounter now powers BUKU_TAMU.
 * - Multi-room visits ("15.17") share ONE Kunjungan and therefore ONE Buku Tamu No.
 * - startingNumber applies ONLY when the SequenceCounter row for the period is first created.
 * - Manual integer override checks duplicates in the active period and advances the counter floor.
 */
export async function assignVisitBukuTamuNumber(
  store: LockedBukuTamuStore,
  input: AssignVisitBukuTamuInput
): Promise<AssignVisitBukuTamuResult> {
  const kunjunganId = input.kunjunganId?.trim()
  if (!kunjunganId) {
    throw new Error('kunjunganId is required to assign Buku Tamu No.')
  }

  const resetPeriod = input.resetPeriod ?? 'YEARLY'
  const startingNumber = Math.max(1, Math.trunc(input.startingNumber ?? 1))
  const bukuTamuPeriode = getBukuTamuPeriodKey(input.checkInAt, resetPeriod)
  const hasManualOverride = input.manualOverride !== undefined && input.manualOverride !== null

  return store.runLockedTransaction(
    [`seq:BUKU_TAMU:${bukuTamuPeriode}`, `visit-bt:${kunjunganId}`],
    async (ctx) => {
      if (hasManualOverride) {
        const manualVal = input.manualOverride as number
        if (!Number.isSafeInteger(manualVal) || manualVal < 1) {
          throw new Error('Nomor Buku Tamu harus berupa bilangan bulat positif.')
        }

        const taken = await ctx.isBukuTamuTaken(bukuTamuPeriode, manualVal, kunjunganId)
        if (taken) {
          throw new Error(
            `Nomor Buku Tamu "${manualVal}" sudah digunakan pada periode ${bukuTamuPeriode}.`
          )
        }

        await ctx.advanceCounterFloor('BUKU_TAMU', bukuTamuPeriode, manualVal)
        await ctx.saveVisitBukuTamu(kunjunganId, bukuTamuPeriode, manualVal)
        return {
          nomorBukuTamu: manualVal,
          bukuTamuPeriode,
          isManualOverride: true,
        }
      }

      const existing = await ctx.getVisitBukuTamu(kunjunganId)
      if (existing) {
        return {
          nomorBukuTamu: existing.nomorBukuTamu,
          bukuTamuPeriode: existing.bukuTamuPeriode,
          isManualOverride: false,
        }
      }

      let nextSeq = 0
      do {
        nextSeq = await ctx.incrementCounter('BUKU_TAMU', bukuTamuPeriode, startingNumber)
      } while (await ctx.isBukuTamuTaken(bukuTamuPeriode, nextSeq, kunjunganId))

      if (input.simulateFailureAfterIncrement) {
        throw new Error('Simulated failure after counter increment')
      }

      await ctx.saveVisitBukuTamu(kunjunganId, bukuTamuPeriode, nextSeq)
      return {
        nomorBukuTamu: nextSeq,
        bukuTamuPeriode,
        isManualOverride: false,
      }
    }
  )
}

/**
 * Production PostgreSQL/Prisma store backed by "SequenceCounter" and "Kunjungan".
 */
function createPrismaBukuTamuTransactionStore(
  tx: Prisma.TransactionClient
): LockedBukuTamuStore {
  return {
    async runLockedTransaction<T>(
      lockKeys: string[],
      fn: (ctx: LockedBukuTamuTransactionContext) => Promise<T>
    ): Promise<T> {
      for (const key of Array.from(new Set(lockKeys)).sort()) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
      }

      const ctx: LockedBukuTamuTransactionContext = {
        async incrementCounter(counterKey, periodKey, initialStartValue = 1) {
          const initialStart = Math.max(1, Math.trunc(initialStartValue))
          const rows = await tx.$queryRaw<Array<{ lastValue: number }>>`
            INSERT INTO "SequenceCounter" ("counterKey", "periodKey", "lastValue", "updatedAt")
            VALUES (${counterKey}, ${periodKey}, ${initialStart}, CURRENT_TIMESTAMP)
            ON CONFLICT ("counterKey", "periodKey")
            DO UPDATE SET
              "lastValue" = "SequenceCounter"."lastValue" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
            RETURNING "lastValue"
          `
          return Number(rows[0].lastValue)
        },
        async advanceCounterFloor(counterKey, periodKey, floorValue) {
          const floor = Math.max(1, Math.trunc(floorValue))
          await tx.$executeRaw`
            INSERT INTO "SequenceCounter" ("counterKey", "periodKey", "lastValue", "updatedAt")
            VALUES (${counterKey}, ${periodKey}, ${floor}, CURRENT_TIMESTAMP)
            ON CONFLICT ("counterKey", "periodKey")
            DO UPDATE SET
              "lastValue" = GREATEST("SequenceCounter"."lastValue", ${floor}),
              "updatedAt" = CURRENT_TIMESTAMP
          `
        },
        async getVisitBukuTamu(kunjunganId) {
          const visit = await tx.kunjungan.findUnique({
            where: { id: kunjunganId },
            select: { nomorBukuTamu: true, bukuTamuPeriode: true },
          })
          if (
            !visit ||
            visit.nomorBukuTamu === null ||
            visit.nomorBukuTamu === undefined ||
            !visit.bukuTamuPeriode
          ) {
            return null
          }
          return {
            nomorBukuTamu: visit.nomorBukuTamu,
            bukuTamuPeriode: visit.bukuTamuPeriode,
          }
        },
        async isBukuTamuTaken(bukuTamuPeriode, nomorBukuTamu, excludeKunjunganId) {
          const found = await tx.kunjungan.findFirst({
            where: {
              bukuTamuPeriode,
              nomorBukuTamu,
              id: { not: excludeKunjunganId },
            },
            select: { id: true },
          })
          return Boolean(found)
        },
        async saveVisitBukuTamu(kunjunganId, bukuTamuPeriode, nomorBukuTamu) {
          await tx.kunjungan.update({
            where: { id: kunjunganId },
            data: { bukuTamuPeriode, nomorBukuTamu },
          })
        },
      }

      return fn(ctx)
    },
  }
}

export async function assignVisitBukuTamuNumberInTransaction(
  tx: Prisma.TransactionClient,
  input: AssignVisitBukuTamuInput
): Promise<AssignVisitBukuTamuResult> {
  return assignVisitBukuTamuNumber(createPrismaBukuTamuTransactionStore(tx), input)
}

export function createPrismaLockedBukuTamuStore(prisma: PrismaClient): LockedBukuTamuStore {
  return {
    async runLockedTransaction<T>(
      lockKeys: string[],
      fn: (ctx: LockedBukuTamuTransactionContext) => Promise<T>
    ): Promise<T> {
      return prisma.$transaction((tx) =>
        createPrismaBukuTamuTransactionStore(tx).runLockedTransaction(lockKeys, fn)
      )
    },
  }
}

/**
 * Deterministic in-memory transactional store with sorted async key locks and full rollback.
 */
export function createInMemoryLockedBukuTamuStore(): LockedBukuTamuStore {
  const counters = new Map<string, number>()
  const bukuTamuByVisit = new Map<string, VisitBukuTamuState>()
  const lockQueues = new Map<string, Promise<void>>()

  async function withSingleLock<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = lockQueues.get(key) ?? Promise.resolve()
    let release!: () => void
    const current = new Promise<void>((resolve) => {
      release = resolve
    })
    const chained = previous.then(() => current)
    lockQueues.set(key, chained)

    await previous
    try {
      return await work()
    } finally {
      release()
      if (lockQueues.get(key) === chained) {
        lockQueues.delete(key)
      }
    }
  }

  async function withSortedLocks<T>(keys: string[], work: () => Promise<T>): Promise<T> {
    const uniqueSorted = Array.from(new Set(keys)).sort()
    const runAt = (idx: number): Promise<T> => {
      if (idx >= uniqueSorted.length) return work()
      return withSingleLock(uniqueSorted[idx], () => runAt(idx + 1))
    }
    return runAt(0)
  }

  return {
    async runLockedTransaction<T>(
      lockKeys: string[],
      fn: (ctx: LockedBukuTamuTransactionContext) => Promise<T>
    ): Promise<T> {
      return withSortedLocks(lockKeys, async () => {
        const snapshotCounters = new Map(counters)
        const snapshotBukuTamu = new Map(bukuTamuByVisit)

        try {
          const ctx: LockedBukuTamuTransactionContext = {
            async incrementCounter(counterKey, periodKey, initialStartValue = 1) {
              await Promise.resolve()
              const composite = `${counterKey}:${periodKey}`
              const next = counters.has(composite)
                ? counters.get(composite)! + 1
                : Math.max(1, Math.trunc(initialStartValue))
              counters.set(composite, next)
              return next
            },
            async advanceCounterFloor(counterKey, periodKey, floorValue) {
              const composite = `${counterKey}:${periodKey}`
              const floor = Math.max(1, Math.trunc(floorValue))
              const current = counters.get(composite)
              counters.set(composite, current === undefined ? floor : Math.max(current, floor))
            },
            async getVisitBukuTamu(kunjunganId) {
              const found = bukuTamuByVisit.get(kunjunganId)
              return found ? { ...found } : null
            },
            async isBukuTamuTaken(bukuTamuPeriode, nomorBukuTamu, excludeKunjunganId) {
              for (const [visitId, entry] of bukuTamuByVisit.entries()) {
                if (
                  visitId !== excludeKunjunganId &&
                  entry.bukuTamuPeriode === bukuTamuPeriode &&
                  entry.nomorBukuTamu === nomorBukuTamu
                ) {
                  return true
                }
              }
              return false
            },
            async saveVisitBukuTamu(kunjunganId, bukuTamuPeriode, nomorBukuTamu) {
              bukuTamuByVisit.set(kunjunganId, {
                bukuTamuPeriode,
                nomorBukuTamu,
              })
            },
          }

          return await fn(ctx)
        } catch (err) {
          counters.clear()
          for (const [k, v] of snapshotCounters) counters.set(k, v)
          bukuTamuByVisit.clear()
          for (const [k, v] of snapshotBukuTamu) bukuTamuByVisit.set(k, v)
          throw err
        }
      })
    },
  }
}
