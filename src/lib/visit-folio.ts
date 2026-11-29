import { randomUUID } from 'crypto'
import type { Prisma } from '@prisma/client'
import {
  assignVisitBukuTamuNumber,
  formatBukuTamuDisplay,
  LockedBukuTamuStore,
} from './sequence-number'

/**
 * Exact FK-safe table deletion order when rolling back an M7 legacy Excel ImportBatch (Item 7).
 * Guests that matched an ALREADY-EXISTING Guest row MUST NEVER have importBatchId set on them
 * and MUST NEVER be deleted by batch rollback.
 */
export const IMPORT_BATCH_ROLLBACK_DELETE_ORDER = [
  'FolioCharge',
  'Payment',
  'Folio',
  'Reservation',
  'Kunjungan',
  'Guest',
] as const

export type ImportBatchRollbackEntity = (typeof IMPORT_BATCH_ROLLBACK_DELETE_ORDER)[number]

export interface FolioAllocationTarget {
  folioId: string
  roomNomor: string
  targetAmount: number
}

export interface FolioPaymentAllocation {
  folioId: string
  roomNomor: string
  allocatedNominal: number
  isAnchorFolio: boolean
}

/**
 * Whole-Rupiah boundary allocation across 1..N room Folios of a Kunjungan (D3, B1, Item 9):
 * 1. Sort room Folios deterministically by roomNomor (id-ID numeric natural order); index 0 is the anchor Folio.
 * 2. Round inputs to whole Rupiah at entry; let T_i = max(0, round(targetAmount_i)) and T = sum(T_i).
 * 3. If roundedPayment === T: allocate A_i = T_i (0 balance on every Folio).
 * 4. Otherwise (partial or overpayment with T > 0): allocate A_i = floor(roundedPayment * T_i / T)
 *    and place the integer Rupiah remainder (roundedPayment - sum(A_i)) on the anchor Folio A_0.
 */
export function allocateVisitPaymentAcrossFolios(
  targets: FolioAllocationTarget[],
  totalPaymentNominal: number
): FolioPaymentAllocation[] {
  if (targets.length === 0) {
    throw new Error('At least one room Folio is required to allocate a visit payment')
  }
  const roundedPayment = Math.round(totalPaymentNominal)
  if (!Number.isFinite(roundedPayment) || roundedPayment <= 0) {
    throw new Error('totalPaymentNominal must be a positive amount')
  }

  const sorted = [...targets].sort((a, b) =>
    a.roomNomor.localeCompare(b.roomNomor, 'id-ID', { numeric: true })
  )
  const roundedTargets = sorted.map((item) => Math.max(0, Math.round(item.targetAmount)))
  const totalTarget = roundedTargets.reduce((sum, val) => sum + val, 0)

  if (totalTarget <= 0) {
    return sorted.map((item, idx) => ({
      folioId: item.folioId,
      roomNomor: item.roomNomor,
      allocatedNominal: idx === 0 ? roundedPayment : 0,
      isAnchorFolio: idx === 0,
    }))
  }

  if (roundedPayment === totalTarget) {
    return sorted.map((item, idx) => ({
      folioId: item.folioId,
      roomNomor: item.roomNomor,
      allocatedNominal: roundedTargets[idx],
      isAnchorFolio: idx === 0,
    }))
  }

  const rawShares = roundedTargets.map((t) => Math.floor((roundedPayment * t) / totalTarget))
  const distributed = rawShares.reduce((sum, v) => sum + v, 0)
  rawShares[0] += roundedPayment - distributed

  return sorted.map((item, idx) => ({
    folioId: item.folioId,
    roomNomor: item.roomNomor,
    allocatedNominal: rawShares[idx],
    isAnchorFolio: idx === 0,
  }))
}

/**
 * Lazily ensures a legacy Reservation (created before M2/M3 with kunjunganId = null)
 * receives a Kunjungan row at first print-view/check-out, with nomorBukuTamu = null ("-")
 * so historical stays never consume or shift the live Buku Tamu sequence counter (D4).
 */
export async function ensurePrismaReservationKunjungan(
  tx: Prisma.TransactionClient,
  reservationId: string,
  actorUserId?: string | null
): Promise<{ id: string; nomorBukuTamu: number | null; bukuTamuPeriode: string | null }> {
  const lockKey = `visit-lazy:${reservationId}`
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`

  const reservation = await tx.reservation.findUnique({
    where: { id: reservationId },
    select: {
      id: true,
      guestId: true,
      kunjunganId: true,
      kunjungan: {
        select: {
          id: true,
          nomorBukuTamu: true,
          bukuTamuPeriode: true,
        },
      },
    },
  })

  if (!reservation) {
    throw new Error(`Reservation not found: ${reservationId}`)
  }

  if (reservation.kunjungan) {
    return reservation.kunjungan
  }

  const createdVisit = await tx.kunjungan.create({
    data: {
      guestId: reservation.guestId,
      nomorBukuTamu: null,
      bukuTamuPeriode: null,
      createdById: actorUserId ?? null,
    },
    select: {
      id: true,
      nomorBukuTamu: true,
      bukuTamuPeriode: true,
    },
  })

  await tx.reservation.update({
    where: { id: reservation.id },
    data: { kunjunganId: createdVisit.id },
  })

  return createdVisit
}

export interface VisitPrintChargeLine {
  id: string
  roomNomor: string
  deskripsi: string
  nominal: number
  isLateFee: boolean
}

export interface VisitPrintViewData {
  hotelHeader: string
  kunjunganId: string
  nomorBukuTamuDisplay: string
  guestNama: string
  guestAlamatDisplay: string
  rooms: string[]
  checkInAt: Date
  checkOutAt: Date
  chargeLines: VisitPrintChargeLine[]
  totalCharge: number
  totalPaid: number
  paymentMethods: string[]
}

export interface SandboxKunjungan {
  id: string
  guestId: string
  nomorBukuTamu: number | null
  bukuTamuPeriode: string | null
  importBatchId: string | null
  createdById?: string | null
}

export interface SandboxFolio {
  id: string
  reservationId: string
  status: 'OPEN' | 'CLOSED' | 'VOID'
  totalCharge: number
  totalPayment: number
  balance: number
  importBatchId: string | null
}

export interface SandboxCharge {
  id: string
  folioId: string
  roomNomor: string
  deskripsi: string
  nominal: number
  isLateFee: boolean
  isVoid: boolean
  importBatchId: string | null
}

export interface SandboxPayment {
  id: string
  folioId: string
  paymentGroupId: string | null
  metode: string
  nominal: number
  isLateFeePayment: boolean
  isVoid: boolean
  alasanVoid: string | null
  importBatchId: string | null
  businessDate?: string
}

export interface SandboxAuditEntry {
  userId: string
  aksi: string
  entitas: string
  entitasId: string
  keterangan: string
}

export function createInMemoryVisitFolioSandbox(bukuTamuStore: LockedBukuTamuStore) {
  const guests = new Map<
    string,
    { id: string; nama: string; alamat: string | null; importBatchId: string | null }
  >()
  const visits = new Map<string, SandboxKunjungan>()
  const reservations = new Map<
    string,
    {
      id: string
      guestId: string
      kunjunganId: string | null
      roomNomor: string
      folioId: string
      checkInAt: Date
      checkOutAt: Date
      status: 'CHECKED_IN' | 'CHECKED_OUT'
      editedAfterImport: boolean
      importBatchId: string | null
    }
  >()
  const folios = new Map<string, SandboxFolio>()
  const charges = new Map<string, SandboxCharge>()
  const payments = new Map<string, SandboxPayment>()
  const auditLogs: SandboxAuditEntry[] = []
  let closedBusinessDates = new Set<string>()

  function recalcFolio(folioId: string) {
    const fol = folios.get(folioId)
    if (!fol) return
    let sumCharge = 0
    for (const c of charges.values()) {
      if (c.folioId === folioId && !c.isVoid) {
        sumCharge += Math.round(c.nominal)
      }
    }
    let sumPay = 0
    for (const p of payments.values()) {
      if (p.folioId === folioId && !p.isVoid) {
        sumPay += Math.round(p.nominal)
      }
    }
    fol.totalCharge = Math.round(sumCharge)
    fol.totalPayment = Math.round(sumPay)
    fol.balance = Math.round(fol.totalCharge - fol.totalPayment)
  }

  return {
    async checkInMultiRoomVisit(input: {
      guestId: string
      guestNama?: string
      guestAlamat?: string
      createdById: string
      checkInAt: Date
      checkOutAt: Date
      paymentMetode: string
      totalPaymentNominal: number
      rooms: Array<{
        reservationId: string
        folioId: string
        roomNomor: string
        stayTotal: number
      }>
    }) {
      if (!guests.has(input.guestId)) {
        guests.set(input.guestId, {
          id: input.guestId,
          nama: input.guestNama ?? 'Tamu',
          alamat: input.guestAlamat ?? '-',
          importBatchId: null,
        })
      }

      const kunjunganId = `kunj-${randomUUID()}`
      const bt = await assignVisitBukuTamuNumber(bukuTamuStore, {
        kunjunganId,
        checkInAt: input.checkInAt,
      })

      const visit: SandboxKunjungan = {
        id: kunjunganId,
        guestId: input.guestId,
        nomorBukuTamu: bt.nomorBukuTamu,
        bukuTamuPeriode: bt.bukuTamuPeriode,
        importBatchId: null,
        createdById: input.createdById,
      }
      visits.set(visit.id, visit)

      const sortedRooms = [...input.rooms].sort((a, b) =>
        a.roomNomor.localeCompare(b.roomNomor, 'id-ID', { numeric: true })
      )

      for (const rm of sortedRooms) {
        const roundedStay = Math.round(rm.stayTotal)
        reservations.set(rm.reservationId, {
          id: rm.reservationId,
          guestId: input.guestId,
          kunjunganId,
          roomNomor: rm.roomNomor,
          folioId: rm.folioId,
          checkInAt: input.checkInAt,
          checkOutAt: input.checkOutAt,
          status: 'CHECKED_IN',
          editedAfterImport: false,
          importBatchId: null,
        })
        folios.set(rm.folioId, {
          id: rm.folioId,
          reservationId: rm.reservationId,
          status: 'OPEN',
          totalCharge: 0,
          totalPayment: 0,
          balance: 0,
          importBatchId: null,
        })
        const chId = `chg-${rm.folioId}`
        charges.set(chId, {
          id: chId,
          folioId: rm.folioId,
          roomNomor: rm.roomNomor,
          deskripsi: `Sewa Kamar ${rm.roomNomor}`,
          nominal: roundedStay,
          isLateFee: false,
          isVoid: false,
          importBatchId: null,
        })
      }

      const allocations = allocateVisitPaymentAcrossFolios(
        sortedRooms.map((rm) => ({
          folioId: rm.folioId,
          roomNomor: rm.roomNomor,
          targetAmount: rm.stayTotal,
        })),
        input.totalPaymentNominal
      )

      const paymentGroupId = sortedRooms.length > 1 ? `pg-${randomUUID()}` : null
      const createdPayments: SandboxPayment[] = []

      for (const alloc of allocations) {
        const pay: SandboxPayment = {
          id: `pay-${alloc.folioId}`,
          folioId: alloc.folioId,
          paymentGroupId,
          metode: input.paymentMetode,
          nominal: alloc.allocatedNominal,
          isLateFeePayment: false,
          isVoid: false,
          alasanVoid: null,
          importBatchId: null,
        }
        payments.set(pay.id, pay)
        createdPayments.push(pay)
        recalcFolio(alloc.folioId)
      }

      return {
        kunjungan: visit,
        payments: createdPayments,
      }
    },

    chargeLateCheckOutOnRoom(input: {
      reservationId: string
      lateFeeNominal: number
      paymentMetode: string
      createdById: string
    }) {
      const res = reservations.get(input.reservationId)
      if (!res) throw new Error(`Reservation not found: ${input.reservationId}`)
      const roundedFee = Math.round(input.lateFeeNominal)

      const chargeId = `chg-late-${res.folioId}-${randomUUID()}`
      charges.set(chargeId, {
        id: chargeId,
        folioId: res.folioId,
        roomNomor: res.roomNomor,
        deskripsi: `Denda Late Check-Out 10% Kamar ${res.roomNomor}`,
        nominal: roundedFee,
        isLateFee: true,
        isVoid: false,
        importBatchId: null,
      })

      const payId = `pay-late-${res.folioId}-${randomUUID()}`
      payments.set(payId, {
        id: payId,
        folioId: res.folioId,
        paymentGroupId: null,
        metode: input.paymentMetode,
        nominal: roundedFee,
        isLateFeePayment: true,
        isVoid: false,
        alasanVoid: null,
        importBatchId: null,
      })

      recalcFolio(res.folioId)
      auditLogs.push({
        userId: input.createdById,
        aksi: 'CREATE',
        entitas: 'FolioCharge',
        entitasId: chargeId,
        keterangan: `Denda late check-out kamar ${res.roomNomor}`,
      })
    },

    voidPaymentGroup(input: {
      paymentGroupId: string
      alasanVoid: string
      voidedById: string
    }) {
      const reason = input.alasanVoid?.trim() ?? ''
      if (!reason) {
        throw new Error('alasanVoid wajib diisi untuk membatalkan pembayaran grup.')
      }

      const groupRows = Array.from(payments.values()).filter(
        (p) => p.paymentGroupId === input.paymentGroupId && !p.isVoid
      )
      if (groupRows.length === 0) {
        throw new Error('Grup pembayaran tidak ditemukan atau sudah di-void.')
      }

      const affectedFolios = new Set<string>()
      for (const p of groupRows) {
        p.isVoid = true
        p.alasanVoid = reason
        affectedFolios.add(p.folioId)
      }
      for (const fId of affectedFolios) {
        recalcFolio(fId)
      }

      auditLogs.push({
        userId: input.voidedById,
        aksi: 'VOID',
        entitas: 'PaymentGroup',
        entitasId: input.paymentGroupId,
        keterangan: `Void grup pembayaran (${groupRows.length} folio): ${reason}`,
      })

      return { voidedCount: groupRows.length }
    },

    buildVisitPrintView(
      kunjunganId: string,
      options: { financialUnlocked: boolean }
    ): VisitPrintViewData {
      const visit = visits.get(kunjunganId)
      if (!visit) throw new Error(`Kunjungan not found: ${kunjunganId}`)
      const guest = guests.get(visit.guestId)

      const visitReservations = Array.from(reservations.values())
        .filter((r) => r.kunjunganId === kunjunganId)
        .sort((a, b) => a.roomNomor.localeCompare(b.roomNomor, 'id-ID', { numeric: true }))

      const folioIds = new Set(visitReservations.map((r) => r.folioId))

      // Item 6: late-fee lines are hidden from the print view unless Kunci Keuangan is unlocked
      const visibleCharges = Array.from(charges.values()).filter(
        (c) =>
          folioIds.has(c.folioId) &&
          !c.isVoid &&
          (options.financialUnlocked || !c.isLateFee)
      )
      const visiblePayments = Array.from(payments.values()).filter(
        (p) =>
          folioIds.has(p.folioId) &&
          !p.isVoid &&
          (options.financialUnlocked || !p.isLateFeePayment)
      )

      const totalCharge = Math.round(visibleCharges.reduce((s, c) => s + c.nominal, 0))
      const totalPaid = Math.round(visiblePayments.reduce((s, p) => s + p.nominal, 0))
      const methods = Array.from(new Set(visiblePayments.map((p) => p.metode)))

      return {
        hotelHeader: 'Hotel Din.Ar',
        kunjunganId,
        nomorBukuTamuDisplay: formatBukuTamuDisplay(visit.nomorBukuTamu),
        guestNama: guest?.nama ?? '-',
        guestAlamatDisplay: guest?.alamat || '-',
        rooms: visitReservations.map((r) => r.roomNomor),
        checkInAt: visitReservations[0]?.checkInAt ?? new Date(),
        checkOutAt: visitReservations[0]?.checkOutAt ?? new Date(),
        chargeLines: visibleCharges.map((c) => ({
          id: c.id,
          roomNomor: c.roomNomor,
          deskripsi: c.deskripsi,
          nominal: c.nominal,
          isLateFee: c.isLateFee,
        })),
        totalCharge,
        totalPaid,
        paymentMethods: methods,
      }
    },

    seedExistingGuest(input: { guestId: string; nama: string; alamat?: string }) {
      guests.set(input.guestId, {
        id: input.guestId,
        nama: input.nama,
        alamat: input.alamat ?? 'Madiun',
        importBatchId: null,
      })
    },

    seedLegacyReservation(input: {
      reservationId: string
      folioId: string
      guestId: string
      roomNomor: string
      stayTotal: number
      paidNominal: number
    }) {
      if (!guests.has(input.guestId)) {
        guests.set(input.guestId, {
          id: input.guestId,
          nama: 'Tamu Lama',
          alamat: null,
          importBatchId: null,
        })
      }
      const now = new Date()
      reservations.set(input.reservationId, {
        id: input.reservationId,
        guestId: input.guestId,
        kunjunganId: null,
        roomNomor: input.roomNomor,
        folioId: input.folioId,
        checkInAt: now,
        checkOutAt: now,
        status: 'CHECKED_IN',
        editedAfterImport: false,
        importBatchId: null,
      })
      folios.set(input.folioId, {
        id: input.folioId,
        reservationId: input.reservationId,
        status: 'OPEN',
        totalCharge: Math.round(input.stayTotal),
        totalPayment: Math.round(input.paidNominal),
        balance: Math.round(input.stayTotal - input.paidNominal),
        importBatchId: null,
      })
    },

    async ensureReservationKunjungan(reservationId: string, actorUserId?: string) {
      const res = reservations.get(reservationId)
      if (!res) throw new Error(`Reservation not found: ${reservationId}`)
      if (res.kunjunganId && visits.has(res.kunjunganId)) {
        return visits.get(res.kunjunganId)!
      }
      const lazyVisit: SandboxKunjungan = {
        id: `kunj-lazy-${reservationId}`,
        guestId: res.guestId,
        nomorBukuTamu: null,
        bukuTamuPeriode: null,
        importBatchId: null,
        createdById: actorUserId ?? null,
      }
      visits.set(lazyVisit.id, lazyVisit)
      res.kunjunganId = lazyVisit.id
      return lazyVisit
    },

    simulateImportBatchCommit(input: {
      batchId: string
      rows: Array<{
        matchedExistingGuestId: string | null
        newGuestId: string | null
        kunjunganId: string
        reservationId: string
        folioId: string
        chargeId: string
        paymentId: string
        amount: number
        businessDate: string
      }>
    }) {
      for (const row of input.rows) {
        let guestId: string
        if (row.matchedExistingGuestId) {
          // Item 7 CRITICAL RULE: NEVER set or overwrite importBatchId on an existing matched Guest!
          const existingGuest = guests.get(row.matchedExistingGuestId)
          if (!existingGuest) {
            throw new Error(`Matched guest not found: ${row.matchedExistingGuestId}`)
          }
          guestId = existingGuest.id
        } else {
          guestId = row.newGuestId!
          guests.set(guestId, {
            id: guestId,
            nama: `Tamu Impor ${guestId}`,
            alamat: 'Madiun',
            importBatchId: input.batchId,
          })
        }

        visits.set(row.kunjunganId, {
          id: row.kunjunganId,
          guestId,
          nomorBukuTamu: null,
          bukuTamuPeriode: null,
          importBatchId: input.batchId,
        })
        const dt = new Date(`${row.businessDate}T06:00:00.000Z`)
        reservations.set(row.reservationId, {
          id: row.reservationId,
          guestId,
          kunjunganId: row.kunjunganId,
          roomNomor: '01',
          folioId: row.folioId,
          checkInAt: dt,
          checkOutAt: dt,
          status: 'CHECKED_OUT',
          editedAfterImport: false,
          importBatchId: input.batchId,
        })
        folios.set(row.folioId, {
          id: row.folioId,
          reservationId: row.reservationId,
          status: 'CLOSED',
          totalCharge: Math.round(row.amount),
          totalPayment: Math.round(row.amount),
          balance: 0,
          importBatchId: input.batchId,
        })
        charges.set(row.chargeId, {
          id: row.chargeId,
          folioId: row.folioId,
          roomNomor: '01',
          deskripsi: 'Impor Historis',
          nominal: Math.round(row.amount),
          isLateFee: false,
          isVoid: false,
          importBatchId: input.batchId,
        })
        payments.set(row.paymentId, {
          id: row.paymentId,
          folioId: row.folioId,
          paymentGroupId: null,
          metode: 'TUNAI',
          nominal: Math.round(row.amount),
          isLateFeePayment: false,
          isVoid: false,
          alasanVoid: null,
          importBatchId: input.batchId,
          businessDate: row.businessDate,
        })
      }
    },

    setClosedBusinessDates(dates: string[]) {
      closedBusinessDates = new Set(dates)
    },

    rollbackImportBatch(input: {
      batchId: string
      rolledBackById: string
      reason: string
    }) {
      if (!input.reason?.trim()) {
        throw new Error('Rollback reason is required.')
      }

      // Guard 1: Check if any imported row was edited, voided, or falls on a closed business day
      for (const r of reservations.values()) {
        if (r.importBatchId === input.batchId && r.editedAfterImport) {
          throw new Error('Batch rollback blocked: an imported reservation was edited.')
        }
      }
      for (const c of charges.values()) {
        if (c.importBatchId === input.batchId && c.isVoid) {
          throw new Error('Batch rollback blocked: an imported charge was voided.')
        }
      }
      for (const p of payments.values()) {
        if (p.importBatchId === input.batchId) {
          if (p.isVoid) {
            throw new Error('Batch rollback blocked: an imported payment was voided.')
          }
          if (p.businessDate && closedBusinessDates.has(p.businessDate)) {
            throw new Error(
              `Batch rollback blocked: payment date ${p.businessDate} belongs to a closed DailyClose.`
            )
          }
        }
      }

      const executedDeleteOrder: ImportBatchRollbackEntity[] = []
      const deletedCounts: Record<ImportBatchRollbackEntity, number> = {
        FolioCharge: 0,
        Payment: 0,
        Folio: 0,
        Reservation: 0,
        Kunjungan: 0,
        Guest: 0,
      }

      for (const step of IMPORT_BATCH_ROLLBACK_DELETE_ORDER) {
        executedDeleteOrder.push(step)
        switch (step) {
          case 'FolioCharge':
            for (const [id, row] of charges.entries()) {
              if (row.importBatchId === input.batchId) {
                charges.delete(id)
                deletedCounts.FolioCharge++
              }
            }
            break
          case 'Payment':
            for (const [id, row] of payments.entries()) {
              if (row.importBatchId === input.batchId) {
                payments.delete(id)
                deletedCounts.Payment++
              }
            }
            break
          case 'Folio':
            for (const [id, row] of folios.entries()) {
              if (row.importBatchId === input.batchId) {
                folios.delete(id)
                deletedCounts.Folio++
              }
            }
            break
          case 'Reservation':
            for (const [id, row] of reservations.entries()) {
              if (row.importBatchId === input.batchId) {
                reservations.delete(id)
                deletedCounts.Reservation++
              }
            }
            break
          case 'Kunjungan':
            for (const [id, row] of visits.entries()) {
              if (row.importBatchId === input.batchId) {
                visits.delete(id)
                deletedCounts.Kunjungan++
              }
            }
            break
          case 'Guest':
            for (const [id, row] of guests.entries()) {
              if (row.importBatchId === input.batchId) {
                const stillReferenced =
                  Array.from(reservations.values()).some((r) => r.guestId === id) ||
                  Array.from(visits.values()).some((k) => k.guestId === id)
                if (!stillReferenced) {
                  guests.delete(id)
                  deletedCounts.Guest++
                }
              }
            }
            break
        }
      }

      auditLogs.push({
        userId: input.rolledBackById,
        aksi: 'VOID',
        entitas: 'ImportBatch',
        entitasId: input.batchId,
        keterangan: `Rollback batch impor: ${input.reason.trim()}`,
      })

      return { executedDeleteOrder, deletedCounts }
    },

    getGuest(guestId: string) {
      return guests.get(guestId)
    },

    getFolio(folioId: string): SandboxFolio | undefined {
      const f = folios.get(folioId)
      return f ? { ...f } : undefined
    },

    getReservationStatus(reservationId: string) {
      return reservations.get(reservationId)?.status
    },

    getAuditLogs() {
      return [...auditLogs]
    },

    checkOutReservation(reservationId: string) {
      const res = reservations.get(reservationId)
      if (!res) throw new Error(`Reservation not found: ${reservationId}`)
      recalcFolio(res.folioId)
      const fol = folios.get(res.folioId)!
      if (fol.balance <= 0) {
        fol.status = 'CLOSED'
      }
      res.status = 'CHECKED_OUT'
      return { reservationStatus: res.status, folioStatus: fol.status }
    },

    inspectDailyCloseReadiness() {
      const foliosWithUnpaidBalance: string[] = []
      for (const f of folios.values()) {
        if (f.balance > 0) foliosWithUnpaidBalance.push(f.id)
      }
      const uangMasukByMethod: Record<string, number> = {}
      let totalUangMasuk = 0
      for (const p of payments.values()) {
        if (p.isVoid) continue
        uangMasukByMethod[p.metode] = (uangMasukByMethod[p.metode] ?? 0) + p.nominal
        totalUangMasuk += p.nominal
      }
      return { foliosWithUnpaidBalance, uangMasukByMethod, totalUangMasuk }
    },
  }
}
