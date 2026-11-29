import { describe, it, expect } from 'vitest'
import {
  createInMemoryLockedInvoiceStore,
  formatBukuTamuDisplay,
} from '../invoice-number'
import {
  allocateVisitPaymentAcrossFolios,
  createInMemoryVisitFolioSandbox,
} from '../visit-folio'

describe('D3: 2-room visit ("15.17", Rp 160.000) Folio allocation, UTAMA Invoice.folioId, check-out, and daily close', () => {
  it('allocates Rp 160.000 across Room 15 (80.000) and Room 17 (80.000) with zero false balance, one UTAMA receipt, unblocked check-out, and Rp 160.000 daily cash', async () => {
    // 1. Pure allocation check: 80.000 + 80.000 = 160.000
    const allocations = allocateVisitPaymentAcrossFolios(
      [
        { folioId: 'fol-15', roomNomor: '15', targetAmount: 80000 },
        { folioId: 'fol-17', roomNomor: '17', targetAmount: 80000 },
      ],
      160000
    )
    expect(allocations).toEqual([
      { folioId: 'fol-15', roomNomor: '15', allocatedNominal: 80000, isAnchorFolio: true },
      { folioId: 'fol-17', roomNomor: '17', allocatedNominal: 80000, isAnchorFolio: false },
    ])

    // 2. End-to-end transactional flow in visit+folio sandbox
    const invoiceStore = createInMemoryLockedInvoiceStore()
    const sandbox = createInMemoryVisitFolioSandbox(invoiceStore)
    const checkInAt = new Date('2026-10-28T06:30:00.000Z') // 28/10 13:30 WIB

    const visitResult = await sandbox.checkInMultiRoomVisit({
      guestId: 'guest-excel-15-17',
      createdById: 'user-staff',
      checkInAt,
      checkOutAt: new Date('2026-10-29T05:00:00.000Z'),
      paymentMetode: 'TRANSFER',
      totalPaymentNominal: 160000,
      rooms: [
        { reservationId: 'res-17', folioId: 'fol-17', roomNomor: '17', stayTotal: 80000 },
        { reservationId: 'res-15', folioId: 'fol-15', roomNomor: '15', stayTotal: 80000 },
      ],
    })

    // ONE Kunjungan & ONE Buku Tamu No.
    expect(visitResult.kunjungan.nomorBukuTamu).toBe(1)
    expect(formatBukuTamuDisplay(visitResult.kunjungan.nomorBukuTamu)).toBe('1')

    // Two per-folio Payment rows sharing one paymentGroupId (80.000 + 80.000 = 160.000)
    expect(visitResult.payments).toHaveLength(2)
    expect(visitResult.payments[0].paymentGroupId).toBeTruthy()
    expect(visitResult.payments[0].paymentGroupId).toBe(visitResult.payments[1].paymentGroupId)
    expect(visitResult.payments.map((p) => ({ folioId: p.folioId, nominal: p.nominal }))).toEqual([
      { folioId: 'fol-15', nominal: 80000 },
      { folioId: 'fol-17', nominal: 80000 },
    ])

    // ONE UTAMA Invoice anchored on lowest room number's folio ('fol-15') & anchor payment, covering Rp 160.000
    expect(visitResult.utamaInvoice.jenis).toBe('UTAMA')
    expect(visitResult.utamaInvoice.kunjunganId).toBe(visitResult.kunjungan.id)
    expect(visitResult.utamaInvoice.folioId).toBe('fol-15')
    expect(visitResult.utamaInvoice.reservationId).toBe('res-15')
    expect(JSON.parse(visitResult.utamaInvoice.snapshotJson)).toMatchObject({
      rooms: ['15', '17'],
      totalPaid: 160000,
    })

    // Looking up UTAMA receipt from Room 17's reservation resolves the exact same receipt
    const resolvedFromRoom17 = sandbox.findUtamaInvoiceForReservation('res-17')
    expect(resolvedFromRoom17?.id).toBe(visitResult.utamaInvoice.id)

    // Neither Folio has a false outstanding or negative balance; both remain OPEN until check-out
    const fol15 = sandbox.getFolio('fol-15')
    const fol17 = sandbox.getFolio('fol-17')
    expect(fol15).toMatchObject({
      status: 'OPEN',
      totalCharge: 80000,
      totalPayment: 80000,
      balance: 0,
    })
    expect(fol17).toMatchObject({
      status: 'OPEN',
      totalCharge: 80000,
      totalPayment: 80000,
      balance: 0,
    })

    // Daily close preview: zero unpaid folios blocking close, and daily cash uangMasuk = Rp 160.000
    const dailyCloseCheck = sandbox.inspectDailyCloseReadiness()
    expect(dailyCloseCheck.foliosWithUnpaidBalance).toEqual([])
    expect(dailyCloseCheck.uangMasukByMethod).toEqual({ TRANSFER: 160000 })
    expect(dailyCloseCheck.totalUangMasuk).toBe(160000)

    // Check-out both rooms: neither Folio blocks check-out; both transition cleanly to CLOSED
    const co15 = sandbox.checkOutReservation('res-15')
    const co17 = sandbox.checkOutReservation('res-17')
    expect(co15.folioStatus).toBe('CLOSED')
    expect(co17.folioStatus).toBe('CLOSED')
  })
})

describe('D4: Legacy Reservation without Kunjungan gets one lazily with nomorBukuTamu = null ("-")', () => {
  it('lazily creates Kunjungan with null Buku Tamu No. ("-") at first invoice/check-out without touching SequenceCounter', async () => {
    const invoiceStore = createInMemoryLockedInvoiceStore()
    const sandbox = createInMemoryVisitFolioSandbox(invoiceStore)

    // Seed a pre-M2 legacy reservation (kunjunganId = null)
    sandbox.seedLegacyReservation({
      reservationId: 'res-legacy-1',
      folioId: 'fol-legacy-1',
      guestId: 'guest-legacy',
      roomNomor: '06',
      stayTotal: 180000,
      paidNominal: 180000,
    })

    const ensuredFirst = await sandbox.ensureReservationKunjungan('res-legacy-1', 'user-staff')
    const ensuredSecond = await sandbox.ensureReservationKunjungan('res-legacy-1', 'user-staff')

    expect(ensuredFirst.id).toBe(ensuredSecond.id)
    expect(ensuredFirst.nomorBukuTamu).toBeNull()
    expect(ensuredFirst.bukuTamuPeriode).toBeNull()
    expect(formatBukuTamuDisplay(ensuredFirst.nomorBukuTamu)).toBe('-')

    // Issuing an invoice for the legacy reservation succeeds because kunjunganId is now populated,
    // AND the next new check-in still starts Buku Tamu No. cleanly at 1!
    const legacyInvoice = await sandbox.issueLegacyUtamaInvoice('res-legacy-1', 'user-staff')
    expect(legacyInvoice.kunjunganId).toBe(ensuredFirst.id)

    const nextNewVisit = await sandbox.checkInMultiRoomVisit({
      guestId: 'guest-new-1',
      createdById: 'user-staff',
      checkInAt: new Date('2026-11-29T06:00:00.000Z'),
      checkOutAt: new Date('2026-11-30T05:00:00.000Z'),
      paymentMetode: 'TUNAI',
      totalPaymentNominal: 180000,
      rooms: [{ reservationId: 'res-new-1', folioId: 'fol-new-1', roomNomor: '01', stayTotal: 180000 }],
    })
    expect(nextNewVisit.kunjungan.nomorBukuTamu).toBe(1)
  })
})
