import { randomUUID } from 'crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { extractWibWallClock } from './wib-time'

export type InvoiceStatus = 'ISSUED' | 'VOID'
export type InvoiceJenis = 'UTAMA' | 'TAMBAHAN'
export type BukuTamuResetPeriod = 'YEARLY' | 'MONTHLY' | 'NEVER'

export interface StoredInvoiceRecord {
  id: string
  nomorInvoice: string
  periodeUrutan: string
  nomorUrut: number
  jenis: InvoiceJenis
  status: InvoiceStatus
  tanggalTerbit: Date
  reservationId: string
  folioId: string
  snapshotJson: string
  createdById: string
  voidReason: string | null
  voidedAt: Date | null
  voidedById: string | null
  replacesInvoiceId: string | null
}

export interface IssueInvoiceInput {
  reservationId: string
  folioId: string
  jenis?: InvoiceJenis
  createdById: string
  snapshotJson: string
  issuedAt?: Date
  prefix?: string
  simulateFailureAfterLock?: boolean
}

export interface VoidInvoiceInput {
  invoiceId: string
  voidedById: string
  voidReason: string
  voidedAt?: Date
}

export interface IssueOrReprintResult {
  invoice: StoredInvoiceRecord
  isReprint: boolean
  copyWatermark: 'SALINAN' | null
}

export interface BukuTamuFormatOptions {
  prefix?: string
  zeroPad?: number
}

export interface AssignBukuTamuInput {
  reservationId: string
  checkInAt: Date
  resetPeriod?: BukuTamuResetPeriod
  startingNumber?: number
  prefix?: string
  zeroPad?: number
  manualOverride?: string | null
}

export interface AssignBukuTamuResult {
  nomorBukuTamu: string
  bukuTamuPeriode: string
  isManualOverride: boolean
}

export interface LockedSequenceTransactionContext {
  findIssuedInvoice(reservationId: string, jenis: InvoiceJenis): Promise<StoredInvoiceRecord | null>
  findLatestVoidedInvoice(
    reservationId: string,
    jenis: InvoiceJenis
  ): Promise<StoredInvoiceRecord | null>
  incrementCounter(counterKey: string, periodKey: string, minStartValue?: number): Promise<number>
  advanceCounterFloor(counterKey: string, periodKey: string, floorValue: number): Promise<void>
  insertInvoice(record: Omit<StoredInvoiceRecord, 'id'>): Promise<StoredInvoiceRecord>
  isBukuTamuTaken(
    bukuTamuPeriode: string,
    nomorBukuTamu: string,
    excludeReservationId: string
  ): Promise<boolean>
  saveReservationBukuTamu(
    reservationId: string,
    bukuTamuPeriode: string,
    nomorBukuTamu: string
  ): Promise<void>
}

export interface LockedInvoiceStore {
  runLockedTransaction<T>(
    lockKeys: string[],
    fn: (ctx: LockedSequenceTransactionContext) => Promise<T>
  ): Promise<T>
  voidInvoice(input: VoidInvoiceInput): Promise<StoredInvoiceRecord>
}

export function formatInvoiceNumber(
  prefix: string,
  periodeUrutan: string,
  nomorUrut: number
): string {
  const cleanPrefix = prefix.trim() || 'BP'
  if (!/^\d{6}$/.test(periodeUrutan)) {
    throw new Error(`Invalid invoice period (expected YYYYMM): "${periodeUrutan}"`)
  }
  if (!Number.isInteger(nomorUrut) || nomorUrut < 1) {
    throw new Error(`Invalid invoice sequence number: ${nomorUrut}`)
  }
  return `${cleanPrefix}/${periodeUrutan}/${String(nomorUrut).padStart(4, '0')}`
}

/**
 * Formats "Buku Tamu No." — plain running number ("1", "2", "3") by default.
 */
export function formatBukuTamuNumber(
  sequenceValue: number,
  options?: BukuTamuFormatOptions
): string {
  if (!Number.isInteger(sequenceValue) || sequenceValue < 1) {
    throw new Error(`Invalid Buku Tamu sequence number: ${sequenceValue}`)
  }
  const prefix = options?.prefix ?? ''
  const zeroPad = Math.max(0, Math.trunc(options?.zeroPad ?? 0))
  const digits =
    zeroPad > 0 ? String(sequenceValue).padStart(zeroPad, '0') : String(sequenceValue)
  return `${prefix}${digits}`
}

export function getWibYearMonthPeriod(instant: Date): string {
  const wib = extractWibWallClock(instant)
  return `${wib.year}${String(wib.month).padStart(2, '0')}`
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
 * Issues a sequential UTAMA or TAMBAHAN invoice, or returns the existing ISSUED invoice marked 'SALINAN'.
 */
export async function issueOrReprintInvoiceRecord(
  store: LockedInvoiceStore,
  input: IssueInvoiceInput
): Promise<IssueOrReprintResult> {
  const issuedAt = input.issuedAt ?? new Date()
  const jenis: InvoiceJenis = input.jenis ?? 'UTAMA'
  const prefix = input.prefix ?? 'BP'
  const periodeUrutan = getWibYearMonthPeriod(issuedAt)

  return store.runLockedTransaction(
    [`res:${input.reservationId}:${jenis}`, `seq:INVOICE:${periodeUrutan}`],
    async (ctx) => {
      const existingIssued = await ctx.findIssuedInvoice(input.reservationId, jenis)
      if (existingIssued) {
        return {
          invoice: existingIssued,
          isReprint: true,
          copyWatermark: 'SALINAN',
        }
      }

      const latestVoided = await ctx.findLatestVoidedInvoice(input.reservationId, jenis)
      const nomorUrut = await ctx.incrementCounter('INVOICE', periodeUrutan, 1)

      if (input.simulateFailureAfterLock) {
        throw new Error('Simulated failure after counter increment')
      }

      const nomorInvoice = formatInvoiceNumber(prefix, periodeUrutan, nomorUrut)
      const created = await ctx.insertInvoice({
        nomorInvoice,
        periodeUrutan,
        nomorUrut,
        jenis,
        status: 'ISSUED',
        tanggalTerbit: issuedAt,
        reservationId: input.reservationId,
        folioId: input.folioId,
        snapshotJson: input.snapshotJson,
        createdById: input.createdById,
        voidReason: null,
        voidedAt: null,
        voidedById: null,
        replacesInvoiceId: latestVoided?.id ?? null,
      })

      return {
        invoice: created,
        isReprint: false,
        copyWatermark: null,
      }
    }
  )
}

/**
 * Auto-assigns or manually overrides "Buku Tamu No." per stay using the generic SequenceCounter.
 * - Starts at startingNumber (default 1) so numbering continues from the physical/Excel book.
 * - Rejects duplicate numbers within the active period.
 * - Advances the sequence floor on numeric manual override so numbers are never reused.
 */
export async function assignBukuTamuNumber(
  store: LockedInvoiceStore,
  input: AssignBukuTamuInput
): Promise<AssignBukuTamuResult> {
  const resetPeriod = input.resetPeriod ?? 'YEARLY'
  const startingNumber = Math.max(1, Math.trunc(input.startingNumber ?? 1))
  const bukuTamuPeriode = getBukuTamuPeriodKey(input.checkInAt, resetPeriod)
  const rawManual = typeof input.manualOverride === 'string' ? input.manualOverride.trim() : ''

  return store.runLockedTransaction(
    [`seq:BUKU_TAMU:${bukuTamuPeriode}`, `res-bt:${input.reservationId}`],
    async (ctx) => {
      if (rawManual) {
        if (/[\r\n]/.test(rawManual) || rawManual.length > 50) {
          throw new Error('Nomor Buku Tamu tidak valid.')
        }
        const taken = await ctx.isBukuTamuTaken(
          bukuTamuPeriode,
          rawManual,
          input.reservationId
        )
        if (taken) {
          throw new Error(
            `Nomor Buku Tamu "${rawManual}" sudah digunakan pada periode ${bukuTamuPeriode}.`
          )
        }

        const trailingDigits = /(\d+)$/.exec(rawManual)
        if (trailingDigits) {
          const numericVal = Number(trailingDigits[1])
          if (Number.isSafeInteger(numericVal) && numericVal >= 1) {
            await ctx.advanceCounterFloor('BUKU_TAMU', bukuTamuPeriode, numericVal)
          }
        }

        await ctx.saveReservationBukuTamu(input.reservationId, bukuTamuPeriode, rawManual)
        return {
          nomorBukuTamu: rawManual,
          bukuTamuPeriode,
          isManualOverride: true,
        }
      }

      // Auto-assign next unused number >= startingNumber
      let nomorBukuTamu = ''
      do {
        const nextSeq = await ctx.incrementCounter(
          'BUKU_TAMU',
          bukuTamuPeriode,
          startingNumber
        )
        nomorBukuTamu = formatBukuTamuNumber(nextSeq, {
          prefix: input.prefix,
          zeroPad: input.zeroPad,
        })
      } while (
        await ctx.isBukuTamuTaken(bukuTamuPeriode, nomorBukuTamu, input.reservationId)
      )

      await ctx.saveReservationBukuTamu(
        input.reservationId,
        bukuTamuPeriode,
        nomorBukuTamu
      )

      return {
        nomorBukuTamu,
        bukuTamuPeriode,
        isManualOverride: false,
      }
    }
  )
}

/**
 * Production PostgreSQL/Prisma store backed by generic "SequenceCounter".
 */
export function createPrismaLockedInvoiceStore(prisma: PrismaClient): LockedInvoiceStore {
  return {
    async runLockedTransaction<T>(
      lockKeys: string[],
      fn: (ctx: LockedSequenceTransactionContext) => Promise<T>
    ): Promise<T> {
      return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        for (const key of [...lockKeys].sort()) {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
        }

        const ctx: LockedSequenceTransactionContext = {
          async findIssuedInvoice(reservationId, jenis) {
            return tx.invoice.findFirst({
              where: { reservationId, jenis, status: 'ISSUED' },
            }) as Promise<StoredInvoiceRecord | null>
          },
          async findLatestVoidedInvoice(reservationId, jenis) {
            return tx.invoice.findFirst({
              where: { reservationId, jenis, status: 'VOID' },
              orderBy: { nomorUrut: 'desc' },
            }) as Promise<StoredInvoiceRecord | null>
          },
          async incrementCounter(counterKey, periodKey, minStartValue = 1) {
            const start = Math.max(1, Math.trunc(minStartValue))
            const rows = await tx.$queryRaw<Array<{ lastValue: number }>>`
              INSERT INTO "SequenceCounter" ("counterKey", "periodKey", "lastValue", "updatedAt")
              VALUES (${counterKey}, ${periodKey}, ${start}, CURRENT_TIMESTAMP)
              ON CONFLICT ("counterKey", "periodKey")
              DO UPDATE SET
                "lastValue" = GREATEST("SequenceCounter"."lastValue" + 1, ${start}),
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
          async insertInvoice(record) {
            return tx.invoice.create({
              data: record,
            }) as Promise<StoredInvoiceRecord>
          },
          async isBukuTamuTaken(bukuTamuPeriode, nomorBukuTamu, excludeReservationId) {
            const found = await tx.reservation.findFirst({
              where: {
                bukuTamuPeriode,
                nomorBukuTamu,
                id: { not: excludeReservationId },
              },
              select: { id: true },
            })
            return Boolean(found)
          },
          async saveReservationBukuTamu(reservationId, bukuTamuPeriode, nomorBukuTamu) {
            await tx.reservation.update({
              where: { id: reservationId },
              data: { bukuTamuPeriode, nomorBukuTamu },
            })
          },
        }

        return fn(ctx)
      })
    },

    async voidInvoice(input: VoidInvoiceInput): Promise<StoredInvoiceRecord> {
      const reason = input.voidReason.trim()
      if (!reason) {
        throw new Error('Alasan void invoice wajib diisi.')
      }
      return prisma.invoice.update({
        where: { id: input.invoiceId },
        data: {
          status: 'VOID',
          voidReason: reason,
          voidedById: input.voidedById,
          voidedAt: input.voidedAt ?? new Date(),
        },
      }) as Promise<StoredInvoiceRecord>
    },
  }
}

/**
 * Deterministic in-memory transactional store with sorted async key locks and full rollback.
 */
export function createInMemoryLockedInvoiceStore(): LockedInvoiceStore {
  const counters = new Map<string, number>()
  const invoices = new Map<string, StoredInvoiceRecord>()
  const bukuTamuByReservation = new Map<string, { periode: string; nomor: string }>()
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
      fn: (ctx: LockedSequenceTransactionContext) => Promise<T>
    ): Promise<T> {
      return withSortedLocks(lockKeys, async () => {
        const snapshotCounters = new Map(counters)
        const snapshotInvoices = new Map(invoices)
        const snapshotBukuTamu = new Map(bukuTamuByReservation)

        try {
          const ctx: LockedSequenceTransactionContext = {
            async findIssuedInvoice(reservationId, jenis) {
              for (const inv of invoices.values()) {
                if (
                  inv.reservationId === reservationId &&
                  inv.jenis === jenis &&
                  inv.status === 'ISSUED'
                ) {
                  return { ...inv }
                }
              }
              return null
            },
            async findLatestVoidedInvoice(reservationId, jenis) {
              let latest: StoredInvoiceRecord | null = null
              for (const inv of invoices.values()) {
                if (
                  inv.reservationId === reservationId &&
                  inv.jenis === jenis &&
                  inv.status === 'VOID'
                ) {
                  if (!latest || inv.nomorUrut > latest.nomorUrut) {
                    latest = inv
                  }
                }
              }
              return latest ? { ...latest } : null
            },
            async incrementCounter(counterKey, periodKey, minStartValue = 1) {
              await Promise.resolve()
              const composite = `${counterKey}:${periodKey}`
              const current = counters.get(composite) ?? 0
              const next = Math.max(current + 1, Math.max(1, Math.trunc(minStartValue)))
              counters.set(composite, next)
              return next
            },
            async advanceCounterFloor(counterKey, periodKey, floorValue) {
              const composite = `${counterKey}:${periodKey}`
              const current = counters.get(composite) ?? 0
              counters.set(composite, Math.max(current, Math.max(1, Math.trunc(floorValue))))
            },
            async insertInvoice(record) {
              for (const inv of invoices.values()) {
                if (inv.nomorInvoice === record.nomorInvoice) {
                  throw new Error(`Duplicate nomorInvoice: ${record.nomorInvoice}`)
                }
                if (
                  inv.periodeUrutan === record.periodeUrutan &&
                  inv.nomorUrut === record.nomorUrut
                ) {
                  throw new Error(
                    `Duplicate sequence: ${record.periodeUrutan}#${record.nomorUrut}`
                  )
                }
                if (
                  record.status === 'ISSUED' &&
                  inv.status === 'ISSUED' &&
                  inv.jenis === record.jenis &&
                  (inv.reservationId === record.reservationId || inv.folioId === record.folioId)
                ) {
                  throw new Error(
                    `Active ISSUED ${record.jenis} invoice already exists for reservation/folio`
                  )
                }
              }

              const created: StoredInvoiceRecord = {
                id: randomUUID(),
                ...record,
              }
              invoices.set(created.id, created)
              return { ...created }
            },
            async isBukuTamuTaken(bukuTamuPeriode, nomorBukuTamu, excludeReservationId) {
              for (const [resId, entry] of bukuTamuByReservation.entries()) {
                if (
                  resId !== excludeReservationId &&
                  entry.periode === bukuTamuPeriode &&
                  entry.nomor === nomorBukuTamu
                ) {
                  return true
                }
              }
              return false
            },
            async saveReservationBukuTamu(reservationId, bukuTamuPeriode, nomorBukuTamu) {
              bukuTamuByReservation.set(reservationId, {
                periode: bukuTamuPeriode,
                nomor: nomorBukuTamu,
              })
            },
          }

          return await fn(ctx)
        } catch (err) {
          counters.clear()
          for (const [k, v] of snapshotCounters) counters.set(k, v)
          invoices.clear()
          for (const [k, v] of snapshotInvoices) invoices.set(k, v)
          bukuTamuByReservation.clear()
          for (const [k, v] of snapshotBukuTamu) bukuTamuByReservation.set(k, v)
          throw err
        }
      })
    },

    async voidInvoice(input: VoidInvoiceInput): Promise<StoredInvoiceRecord> {
      const reason = input.voidReason.trim()
      if (!reason) {
        throw new Error('Alasan void invoice wajib diisi.')
      }
      const existing = invoices.get(input.invoiceId)
      if (!existing) {
        throw new Error('Invoice tidak ditemukan.')
      }
      if (existing.status === 'VOID') {
        throw new Error('Invoice sudah di-void.')
      }
      const updated: StoredInvoiceRecord = {
        ...existing,
        status: 'VOID',
        voidReason: reason,
        voidedById: input.voidedById,
        voidedAt: input.voidedAt ?? new Date(),
      }
      invoices.set(updated.id, updated)
      return { ...updated }
    },
  }
}
