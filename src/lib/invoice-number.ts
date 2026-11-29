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
  kunjunganId: string
  reservationId: string | null
  folioId: string
  paymentId: string | null
  snapshotJson: string
  createdById: string
  voidReason: string | null
  voidedAt: Date | null
  voidedById: string | null
  replacesInvoiceId: string | null
}

export interface IssueInvoiceInput {
  kunjunganId: string
  reservationId?: string | null
  folioId: string
  paymentId?: string | null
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

export interface AssignVisitBukuTamuInput {
  kunjunganId: string
  checkInAt: Date
  resetPeriod?: BukuTamuResetPeriod
  startingNumber?: number
  manualOverride?: number | null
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

export interface LockedSequenceTransactionContext {
  findIssuedUtamaByVisit(kunjunganId: string): Promise<StoredInvoiceRecord | null>
  findIssuedTambahanByPayment(paymentId: string): Promise<StoredInvoiceRecord | null>
  findLatestUnreplacedVoidedInvoice(params: {
    kunjunganId: string
    jenis: InvoiceJenis
    paymentId?: string | null
  }): Promise<StoredInvoiceRecord | null>
  incrementCounter(
    counterKey: string,
    periodKey: string,
    initialStartValue?: number
  ): Promise<number>
  advanceCounterFloor(counterKey: string, periodKey: string, floorValue: number): Promise<void>
  insertInvoice(record: Omit<StoredInvoiceRecord, 'id'>): Promise<StoredInvoiceRecord>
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
 * Issues a sequential UTAMA (unique per visit/kunjunganId) or TAMBAHAN (unique per paymentId)
 * invoice, or returns the existing ISSUED invoice marked 'SALINAN' without mutating stored data.
 */
export async function issueOrReprintInvoiceRecord(
  store: LockedInvoiceStore,
  input: IssueInvoiceInput
): Promise<IssueOrReprintResult> {
  const kunjunganId = input.kunjunganId?.trim()
  if (!kunjunganId) {
    throw new Error('kunjunganId is required to issue an invoice')
  }

  const jenis: InvoiceJenis = input.jenis ?? 'UTAMA'
  const paymentId = input.paymentId?.trim() || null
  if (jenis === 'TAMBAHAN' && !paymentId) {
    throw new Error('paymentId is required when issuing a TAMBAHAN invoice')
  }

  const issuedAt = input.issuedAt ?? new Date()
  const prefix = input.prefix ?? 'BP'
  const periodeUrutan = getWibYearMonthPeriod(issuedAt)
  const targetLockKey =
    jenis === 'UTAMA'
      ? `visit-inv:${kunjunganId}:UTAMA`
      : `pay-inv:${paymentId}:TAMBAHAN`

  return store.runLockedTransaction(
    [targetLockKey, `seq:INVOICE:${periodeUrutan}`],
    async (ctx) => {
      const existingIssued =
        jenis === 'UTAMA'
          ? await ctx.findIssuedUtamaByVisit(kunjunganId)
          : await ctx.findIssuedTambahanByPayment(paymentId!)

      if (existingIssued) {
        return {
          invoice: existingIssued,
          isReprint: true,
          copyWatermark: 'SALINAN',
        }
      }

      const latestVoided = await ctx.findLatestUnreplacedVoidedInvoice({
        kunjunganId,
        jenis,
        paymentId,
      })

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
        kunjunganId,
        reservationId: input.reservationId ?? null,
        folioId: input.folioId,
        paymentId,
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
 * Auto-assigns or manually overrides integer "Buku Tamu No." on a Kunjungan (visit):
 * - Multi-room visits ("15.17") share ONE Kunjungan and therefore ONE Buku Tamu No.
 * - startingNumber applies ONLY when the SequenceCounter row for the period is first created.
 * - Manual integer override checks duplicates in the active period and advances the counter floor.
 */
export async function assignVisitBukuTamuNumber(
  store: LockedInvoiceStore,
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

      // If this visit already has a Buku Tamu No. (e.g. 2nd room of a multi-room visit), reuse it
      const existing = await ctx.getVisitBukuTamu(kunjunganId)
      if (existing) {
        return {
          nomorBukuTamu: existing.nomorBukuTamu,
          bukuTamuPeriode: existing.bukuTamuPeriode,
          isManualOverride: false,
        }
      }

      // Auto-assign next unused integer; startingNumber applies ONLY if counter row does not exist yet
      let nextSeq = 0
      do {
        nextSeq = await ctx.incrementCounter('BUKU_TAMU', bukuTamuPeriode, startingNumber)
      } while (await ctx.isBukuTamuTaken(bukuTamuPeriode, nextSeq, kunjunganId))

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
 * Production PostgreSQL/Prisma store backed by generic "SequenceCounter" and "Kunjungan".
 */
export function createPrismaLockedInvoiceStore(prisma: PrismaClient): LockedInvoiceStore {
  return {
    async runLockedTransaction<T>(
      lockKeys: string[],
      fn: (ctx: LockedSequenceTransactionContext) => Promise<T>
    ): Promise<T> {
      return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        for (const key of Array.from(new Set(lockKeys)).sort()) {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
        }

        const ctx: LockedSequenceTransactionContext = {
          async findIssuedUtamaByVisit(kunjunganId) {
            return tx.invoice.findFirst({
              where: { kunjunganId, jenis: 'UTAMA', status: 'ISSUED' },
            }) as Promise<StoredInvoiceRecord | null>
          },
          async findIssuedTambahanByPayment(paymentId) {
            return tx.invoice.findFirst({
              where: { paymentId, jenis: 'TAMBAHAN', status: 'ISSUED' },
            }) as Promise<StoredInvoiceRecord | null>
          },
          async findLatestUnreplacedVoidedInvoice({ kunjunganId, jenis, paymentId }) {
            return tx.invoice.findFirst({
              where: {
                jenis,
                status: 'VOID',
                replacedByInvoice: null,
                ...(jenis === 'UTAMA' ? { kunjunganId } : { paymentId: paymentId ?? undefined }),
              },
              orderBy: { nomorUrut: 'desc' },
            }) as Promise<StoredInvoiceRecord | null>
          },
          async incrementCounter(counterKey, periodKey, initialStartValue = 1) {
            const initialStart = Math.max(1, Math.trunc(initialStartValue))
            // initialStart applies ONLY when the row for (counterKey, periodKey) is first inserted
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
          async insertInvoice(record) {
            return tx.invoice.create({
              data: record,
            }) as Promise<StoredInvoiceRecord>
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
      fn: (ctx: LockedSequenceTransactionContext) => Promise<T>
    ): Promise<T> {
      return withSortedLocks(lockKeys, async () => {
        const snapshotCounters = new Map(counters)
        const snapshotInvoices = new Map(invoices)
        const snapshotBukuTamu = new Map(bukuTamuByVisit)

        try {
          const ctx: LockedSequenceTransactionContext = {
            async findIssuedUtamaByVisit(kunjunganId) {
              for (const inv of invoices.values()) {
                if (
                  inv.kunjunganId === kunjunganId &&
                  inv.jenis === 'UTAMA' &&
                  inv.status === 'ISSUED'
                ) {
                  return { ...inv }
                }
              }
              return null
            },
            async findIssuedTambahanByPayment(paymentId) {
              for (const inv of invoices.values()) {
                if (
                  inv.paymentId === paymentId &&
                  inv.jenis === 'TAMBAHAN' &&
                  inv.status === 'ISSUED'
                ) {
                  return { ...inv }
                }
              }
              return null
            },
            async findLatestUnreplacedVoidedInvoice({ kunjunganId, jenis, paymentId }) {
              const replacedIds = new Set<string>()
              for (const inv of invoices.values()) {
                if (inv.replacesInvoiceId) {
                  replacedIds.add(inv.replacesInvoiceId)
                }
              }

              let latest: StoredInvoiceRecord | null = null
              for (const inv of invoices.values()) {
                const targetMatches =
                  jenis === 'UTAMA'
                    ? inv.kunjunganId === kunjunganId
                    : inv.paymentId === paymentId
                if (
                  targetMatches &&
                  inv.jenis === jenis &&
                  inv.status === 'VOID' &&
                  !replacedIds.has(inv.id)
                ) {
                  if (!latest || inv.nomorUrut > latest.nomorUrut) {
                    latest = inv
                  }
                }
              }
              return latest ? { ...latest } : null
            },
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
            async insertInvoice(record) {
              if (record.jenis === 'TAMBAHAN' && !record.paymentId) {
                throw new Error('paymentId is required for TAMBAHAN invoice')
              }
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
                if (record.status === 'ISSUED' && inv.status === 'ISSUED') {
                  if (
                    record.jenis === 'UTAMA' &&
                    inv.jenis === 'UTAMA' &&
                    (inv.kunjunganId === record.kunjunganId ||
                      (record.reservationId !== null &&
                        inv.reservationId === record.reservationId))
                  ) {
                    throw new Error('Active ISSUED UTAMA invoice already exists for visit/stay')
                  }
                  if (
                    record.jenis === 'TAMBAHAN' &&
                    inv.jenis === 'TAMBAHAN' &&
                    inv.paymentId === record.paymentId
                  ) {
                    throw new Error(
                      `Active ISSUED TAMBAHAN invoice already exists for paymentId ${record.paymentId}`
                    )
                  }
                }
              }

              const created: StoredInvoiceRecord = {
                id: randomUUID(),
                ...record,
              }
              invoices.set(created.id, created)
              return { ...created }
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
          invoices.clear()
          for (const [k, v] of snapshotInvoices) invoices.set(k, v)
          bukuTamuByVisit.clear()
          for (const [k, v] of snapshotBukuTamu) bukuTamuByVisit.set(k, v)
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
