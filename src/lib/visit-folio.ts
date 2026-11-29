import { randomUUID } from 'crypto'
import type { Prisma } from '@prisma/client'
import {
  assignVisitBukuTamuNumber,
  issueOrReprintInvoiceRecord,
  LockedInvoiceStore,
  StoredInvoiceRecord,
} from './invoice-number'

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
 * Allocates a single multi-room visit payment (e.g. rooms "15" & "17", Rp 160.000)
 * across each room's Folio so every room Folio shows its true balance (0 when paid in full),
 * neither Folio blocks check-out or DailyClose, and Invoice.folioId points deterministically
 * to the primary (anchor) Folio (lowest room number in natural Indonesian sort order).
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
  const totalTarget = sorted.reduce((sum, item) => sum + Math.max(0, Math.round(item.targetAmount)), 0)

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
      allocatedNominal: Math.round(item.targetAmount),
      isAnchorFolio: idx === 0,
    }))
  }

  // Proportional integer Rupiah allocation with rounding remainder placed on anchor Folio
  const rawShares = sorted.map((item) =>
    Math.floor((roundedPayment * Math.max(0, Math.round(item.targetAmount))) / totalTarget)
  )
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
 * receives a Kunjungan row at first invoice issuance or check-out, with nomorBukuTamu = null ("-")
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

export interface SandboxKunjungan {
  id: string
  guestId: string
  nomorBukuTamu: number | null
  bukuTamuPeriode: string | null
  createdById?: string | null
}

export interface SandboxFolio {
  id: string
  reservationId: string
  status: 'OPEN' | 'CLOSED' | 'VOID'
  totalCharge: number
  totalPayment: number
  balance: number
}

export interface SandboxPayment {
  id: string
  folioId: string
  paymentGroupId: string | null
  metode: string
  nominal: number
  isVoid: boolean
}

export function createInMemoryVisitFolioSandbox(invoiceStore: LockedInvoiceStore) {
  const visits = new Map<string, SandboxKunjungan>()
  const reservations = new Map<
    string,
    {
      id: string
      guestId: string
      kunjunganId: string | null
      roomNomor: string
      folioId: string
      status: 'CHECKED_IN' | 'CHECKED_OUT'
    }
  >()
  const folios = new Map<string, SandboxFolio>()
  const payments = new Map<string, SandboxPayment>()
  const utamaInvoicesByVisit = new Map<string, StoredInvoiceRecord>()

  return {
    async checkInMultiRoomVisit(input: {
      guestId: string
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
      const kunjunganId = `kunj-${randomUUID()}`
      const bt = await assignVisitBukuTamuNumber(invoiceStore, {
        kunjunganId,
        checkInAt: input.checkInAt,
      })

      const visit: SandboxKunjungan = {
        id: kunjunganId,
        guestId: input.guestId,
        nomorBukuTamu: bt.nomorBukuTamu,
        bukuTamuPeriode: bt.bukuTamuPeriode,
      }
      visits.set(visit.id, visit)

      const sortedRooms = [...input.rooms].sort((a, b) =>
        a.roomNomor.localeCompare(b.roomNomor, 'id-ID', { numeric: true })
      )

      for (const rm of sortedRooms) {
        reservations.set(rm.reservationId, {
          id: rm.reservationId,
          guestId: input.guestId,
          kunjunganId,
          roomNomor: rm.roomNomor,
          folioId: rm.folioId,
          status: 'CHECKED_IN',
        })
        folios.set(rm.folioId, {
          id: rm.folioId,
          reservationId: rm.reservationId,
          status: 'OPEN',
          totalCharge: rm.stayTotal,
          totalPayment: 0,
          balance: rm.stayTotal,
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
          isVoid: false,
        }
        payments.set(pay.id, pay)
        createdPayments.push(pay)

        const fol = folios.get(alloc.folioId)!
        fol.totalPayment += pay.nominal
        fol.balance = fol.totalCharge - fol.totalPayment
      }

      const anchorRoom = sortedRooms[0]
      const anchorPayment = createdPayments[0]
      const snapshotJson = JSON.stringify({
        rooms: sortedRooms.map((r) => r.roomNomor),
        nomorBukuTamu: bt.nomorBukuTamu,
        totalPaid: input.totalPaymentNominal,
        metode: input.paymentMetode,
      })

      const issued = await issueOrReprintInvoiceRecord(invoiceStore, {
        kunjunganId,
        reservationId: anchorRoom.reservationId,
        folioId: anchorRoom.folioId,
        paymentId: anchorPayment.id,
        jenis: 'UTAMA',
        createdById: input.createdById,
        snapshotJson,
        issuedAt: input.checkInAt,
      })
      utamaInvoicesByVisit.set(kunjunganId, issued.invoice)

      return {
        kunjungan: visit,
        payments: createdPayments,
        utamaInvoice: issued.invoice,
      }
    },

    seedLegacyReservation(input: {
      reservationId: string
      folioId: string
      guestId: string
      roomNomor: string
      stayTotal: number
      paidNominal: number
    }) {
      reservations.set(input.reservationId, {
        id: input.reservationId,
        guestId: input.guestId,
        kunjunganId: null,
        roomNomor: input.roomNomor,
        folioId: input.folioId,
        status: 'CHECKED_IN',
      })
      folios.set(input.folioId, {
        id: input.folioId,
        reservationId: input.reservationId,
        status: 'OPEN',
        totalCharge: input.stayTotal,
        totalPayment: input.paidNominal,
        balance: input.stayTotal - input.paidNominal,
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
        createdById: actorUserId ?? null,
      }
      visits.set(lazyVisit.id, lazyVisit)
      res.kunjunganId = lazyVisit.id
      return lazyVisit
    },

    async issueLegacyUtamaInvoice(reservationId: string, createdById: string) {
      const visit = await this.ensureReservationKunjungan(reservationId, createdById)
      const res = reservations.get(reservationId)!
      const fol = folios.get(res.folioId)!
      const issued = await issueOrReprintInvoiceRecord(invoiceStore, {
        kunjunganId: visit.id,
        reservationId: res.id,
        folioId: fol.id,
        jenis: 'UTAMA',
        createdById,
        snapshotJson: JSON.stringify({
          rooms: [res.roomNomor],
          nomorBukuTamu: visit.nomorBukuTamu,
          totalPaid: fol.totalPayment,
        }),
      })
      utamaInvoicesByVisit.set(visit.id, issued.invoice)
      return issued.invoice
    },

    findUtamaInvoiceForReservation(reservationId: string): StoredInvoiceRecord | null {
      const res = reservations.get(reservationId)
      if (!res?.kunjunganId) return null
      return utamaInvoicesByVisit.get(res.kunjunganId) ?? null
    },

    getFolio(folioId: string): SandboxFolio | undefined {
      const f = folios.get(folioId)
      return f ? { ...f } : undefined
    },

    checkOutReservation(reservationId: string) {
      const res = reservations.get(reservationId)
      if (!res) throw new Error(`Reservation not found: ${reservationId}`)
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
