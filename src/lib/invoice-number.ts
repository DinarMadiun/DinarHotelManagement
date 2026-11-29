import { randomUUID } from 'crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { extractWibWallClock } from './wib-time'

export type InvoiceStatus = 'ISSUED' | 'VOID'

export interface StoredInvoiceRecord {
  id: string
  nomorInvoice: string
  periodeUrutan: string
  nomorUrut: number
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

export interface LockedInvoiceTransactionContext {
  findIssuedByReservation(reservationId: string): Promise<StoredInvoiceRecord | null>
  findLatestVoidedByReservation(reservationId: string): Promise<StoredInvoiceRecord | null>
  incrementPeriodCounter(periodeUrutan: string): Promise<number>
  insertInvoice(record: Omit<StoredInvoiceRecord, 'id'>): Promise<StoredInvoiceRecord>
}

export interface LockedInvoiceStore {
  runLockedIssuance<T>(
    reservationId: string,
    periodeUrutan: string,
    fn: (ctx: LockedInvoiceTransactionContext) => Promise<T>
  ): Promise<T>
  voidInvoice(input: VoidInvoiceInput): Promise<StoredInvoiceRecord>
}

/**
 * Formats sequential invoice number (default prefix 'BP' -> 'BP/202611/0001').
 */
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
 * Computes YYYYMM period from a Date in Asia/Jakarta (WIB) wall-clock time.
 */
export function getWibYearMonthPeriod(instant: Date): string {
  const wib = extractWibWallClock(instant)
  return `${wib.year}${String(wib.month).padStart(2, '0')}`
}

/**
 * Issues a new sequential invoice or returns the existing ISSUED invoice marked 'SALINAN'.
 * Executes inside a row-locked transaction so:
 * - Concurrent staff never receive the same sequence number.
 * - Transaction rollback rolls back the counter increment (no sequence gaps).
 * - Voided numbers remain permanently consumed; replacement invoices link via replacesInvoiceId.
 */
export async function issueOrReprintInvoiceRecord(
  store: LockedInvoiceStore,
  input: IssueInvoiceInput
): Promise<IssueOrReprintResult> {
  const issuedAt = input.issuedAt ?? new Date()
  const prefix = input.prefix ?? 'BP'
  const periodeUrutan = getWibYearMonthPeriod(issuedAt)

  return store.runLockedIssuance(input.reservationId, periodeUrutan, async (ctx) => {
    const existingIssued = await ctx.findIssuedByReservation(input.reservationId)
    if (existingIssued) {
      return {
        invoice: existingIssued,
        isReprint: true,
        copyWatermark: 'SALINAN',
      }
    }

    const latestVoided = await ctx.findLatestVoidedByReservation(input.reservationId)
    const nomorUrut = await ctx.incrementPeriodCounter(periodeUrutan)

    if (input.simulateFailureAfterLock) {
      throw new Error('Simulated failure after counter increment')
    }

    const nomorInvoice = formatInvoiceNumber(prefix, periodeUrutan, nomorUrut)
    const created = await ctx.insertInvoice({
      nomorInvoice,
      periodeUrutan,
      nomorUrut,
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
  })
}

/**
 * Production PostgreSQL/Prisma store using FOR UPDATE reservation lock +
 * atomic INSERT ... ON CONFLICT ("periodeUrutan") DO UPDATE ... RETURNING "lastNomorUrut".
 */
export function createPrismaLockedInvoiceStore(prisma: PrismaClient): LockedInvoiceStore {
  return {
    async runLockedIssuance<T>(
      reservationId: string,
      _periodeUrutan: string,
      fn: (ctx: LockedInvoiceTransactionContext) => Promise<T>
    ): Promise<T> {
      return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        // Lock the Reservation row so concurrent prints for the same stay serialize cleanly
        await tx.$queryRaw`SELECT "id" FROM "Reservation" WHERE "id" = ${reservationId} FOR UPDATE`

        const ctx: LockedInvoiceTransactionContext = {
          async findIssuedByReservation(resId) {
            return tx.invoice.findFirst({
              where: { reservationId: resId, status: 'ISSUED' },
            }) as Promise<StoredInvoiceRecord | null>
          },
          async findLatestVoidedByReservation(resId) {
            return tx.invoice.findFirst({
              where: { reservationId: resId, status: 'VOID' },
              orderBy: { nomorUrut: 'desc' },
            }) as Promise<StoredInvoiceRecord | null>
          },
          async incrementPeriodCounter(period) {
            const rows = await tx.$queryRaw<Array<{ lastNomorUrut: number }>>`
              INSERT INTO "InvoiceCounter" ("periodeUrutan", "lastNomorUrut", "updatedAt")
              VALUES (${period}, 1, CURRENT_TIMESTAMP)
              ON CONFLICT ("periodeUrutan")
              DO UPDATE SET
                "lastNomorUrut" = "InvoiceCounter"."lastNomorUrut" + 1,
                "updatedAt" = CURRENT_TIMESTAMP
              RETURNING "lastNomorUrut"
            `
            return Number(rows[0].lastNomorUrut)
          },
          async insertInvoice(record) {
            return tx.invoice.create({
              data: record,
            }) as Promise<StoredInvoiceRecord>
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
 * Deterministic in-memory transactional store with per-key async mutex locks
 * and full state rollback on error (mirrors PostgreSQL row-level locking for tests).
 */
export function createInMemoryLockedInvoiceStore(): LockedInvoiceStore {
  const counters = new Map<string, number>()
  const invoices = new Map<string, StoredInvoiceRecord>()
  const lockQueues = new Map<string, Promise<void>>()

  async function withKeyLock<T>(key: string, work: () => Promise<T>): Promise<T> {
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

  return {
    async runLockedIssuance<T>(
      reservationId: string,
      periodeUrutan: string,
      fn: (ctx: LockedInvoiceTransactionContext) => Promise<T>
    ): Promise<T> {
      return withKeyLock(`res:${reservationId}`, () =>
        withKeyLock(`period:${periodeUrutan}`, async () => {
          const prevCounter = counters.get(periodeUrutan)
          const insertedIds: string[] = []

          try {
            const ctx: LockedInvoiceTransactionContext = {
              async findIssuedByReservation(resId) {
                for (const inv of invoices.values()) {
                  if (inv.reservationId === resId && inv.status === 'ISSUED') {
                    return { ...inv }
                  }
                }
                return null
              },
              async findLatestVoidedByReservation(resId) {
                let latest: StoredInvoiceRecord | null = null
                for (const inv of invoices.values()) {
                  if (inv.reservationId === resId && inv.status === 'VOID') {
                    if (!latest || inv.nomorUrut > latest.nomorUrut) {
                      latest = inv
                    }
                  }
                }
                return latest ? { ...latest } : null
              },
              async incrementPeriodCounter(period) {
                // Yield microtask to force real interleaving under Promise.all
                await Promise.resolve()
                const next = (counters.get(period) ?? 0) + 1
                counters.set(period, next)
                return next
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
                    (inv.reservationId === record.reservationId || inv.folioId === record.folioId)
                  ) {
                    throw new Error('Active ISSUED invoice already exists for reservation/folio')
                  }
                }

                const created: StoredInvoiceRecord = {
                  id: randomUUID(),
                  ...record,
                }
                invoices.set(created.id, created)
                insertedIds.push(created.id)
                return { ...created }
              },
            }

            return await fn(ctx)
          } catch (err) {
            if (prevCounter === undefined) {
              counters.delete(periodeUrutan)
            } else {
              counters.set(periodeUrutan, prevCounter)
            }
            for (const id of insertedIds) {
              invoices.delete(id)
            }
            throw err
          }
        })
      )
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
