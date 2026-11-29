import { describe, it, expect } from 'vitest'
import {
  createInMemoryLockedBukuTamuStore,
  formatBukuTamuDisplay,
} from '../sequence-number'
import {
  allocateVisitPaymentAcrossFolios,
  createInMemoryVisitFolioSandbox,
  IMPORT_BATCH_ROLLBACK_DELETE_ORDER,
} from '../visit-folio'

describe('D3, B1, Item 6 & Item 9: Multi-room visit allocations, independent check-out, grouped void, and Visit Print View', () => {
  it('Excel 2-room equal case ("15.17", Rp 160.000): allocates 80.000 + 80.000, zero false balance, unblocked check-out & daily close, and print view', async () => {
    const store = createInMemoryLockedBukuTamuStore()
    const sandbox = createInMemoryVisitFolioSandbox(store)
    const checkInAt = new Date('2026-10-28T06:30:00.000Z')

    const visitResult = await sandbox.checkInMultiRoomVisit({
      guestId: 'guest-excel-15-17',
      guestNama: 'Tamu Contoh',
      guestAlamat: 'Madiun',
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

    expect(visitResult.kunjungan.nomorBukuTamu).toBe(1)
    expect(visitResult.payments).toHaveLength(2)
    expect(visitResult.payments[0].paymentGroupId).toBeTruthy()
    expect(visitResult.payments[0].paymentGroupId).toBe(visitResult.payments[1].paymentGroupId)
    expect(visitResult.payments.map((p) => ({ folioId: p.folioId, nominal: p.nominal }))).toEqual([
      { folioId: 'fol-15', nominal: 80000 },
      { folioId: 'fol-17', nominal: 80000 },
    ])

    expect(sandbox.getFolio('fol-15')).toMatchObject({
      status: 'OPEN',
      totalCharge: 80000,
      totalPayment: 80000,
      balance: 0,
    })
    expect(sandbox.getFolio('fol-17')).toMatchObject({
      status: 'OPEN',
      totalCharge: 80000,
      totalPayment: 80000,
      balance: 0,
    })

    const printView = sandbox.buildVisitPrintView(visitResult.kunjungan.id, {
      financialUnlocked: false,
    })
    expect(printView).toMatchObject({
      hotelHeader: 'Hotel Din.Ar',
      nomorBukuTamuDisplay: '1',
      rooms: ['15', '17'],
      totalCharge: 160000,
      totalPaid: 160000,
      paymentMethods: ['TRANSFER'],
    })

    const dailyCloseCheck = sandbox.inspectDailyCloseReadiness()
    expect(dailyCloseCheck.foliosWithUnpaidBalance).toEqual([])
    expect(dailyCloseCheck.uangMasukByMethod).toEqual({ TRANSFER: 160000 })
  })

  it('B1 unequal prices (VIP 180.000 + Ekonomi 80.000 = 260.000) & Item 9 odd-amount rounding (100.001 over two rooms)', () => {
    // 1. Unequal full payment: VIP 180.000 + Ekonomi 80.000 = 260.000
    const unequalFull = allocateVisitPaymentAcrossFolios(
      [
        { folioId: 'fol-11', roomNomor: '11', targetAmount: 80000 },
        { folioId: 'fol-06', roomNomor: '06', targetAmount: 180000 },
      ],
      260000
    )
    expect(unequalFull).toEqual([
      { folioId: 'fol-06', roomNomor: '06', allocatedNominal: 180000, isAnchorFolio: true },
      { folioId: 'fol-11', roomNomor: '11', allocatedNominal: 80000, isAnchorFolio: false },
    ])

    // 2. Partial odd payment 100.001 over two equal rooms (80.000 + 80.000): whole Rupiah, remainder on anchor
    const oddEqual = allocateVisitPaymentAcrossFolios(
      [
        { folioId: 'fol-15', roomNomor: '15', targetAmount: 80000 },
        { folioId: 'fol-17', roomNomor: '17', targetAmount: 80000 },
      ],
      100001
    )
    expect(oddEqual).toEqual([
      { folioId: 'fol-15', roomNomor: '15', allocatedNominal: 50001, isAnchorFolio: true },
      { folioId: 'fol-17', roomNomor: '17', allocatedNominal: 50000, isAnchorFolio: false },
    ])
    expect(oddEqual.every((a) => Number.isInteger(a.allocatedNominal))).toBe(true)
    expect(oddEqual.reduce((s, a) => s + a.allocatedNominal, 0)).toBe(100001)

    // 3. Partial odd payment 100.001 over unequal rooms (VIP 180.000 + Ekonomi 80.000)
    // floor(100001 * 180000 / 260000) = 69231; floor(100001 * 80000 / 260000) = 30769; remainder = 1 -> anchor gets 69232
    const oddUnequal = allocateVisitPaymentAcrossFolios(
      [
        { folioId: 'fol-06', roomNomor: '06', targetAmount: 180000 },
        { folioId: 'fol-11', roomNomor: '11', targetAmount: 80000 },
      ],
      100001
    )
    expect(oddUnequal).toEqual([
      { folioId: 'fol-06', roomNomor: '06', allocatedNominal: 69232, isAnchorFolio: true },
      { folioId: 'fol-11', roomNomor: '11', allocatedNominal: 30769, isAnchorFolio: false },
    ])
    expect(oddUnequal.reduce((s, a) => s + a.allocatedNominal, 0)).toBe(100001)
  })

  it('B1 allows one room to check out before the other and voids grouped payments atomically with required reason + AuditLog', async () => {
    const store = createInMemoryLockedBukuTamuStore()
    const sandbox = createInMemoryVisitFolioSandbox(store)

    const visit = await sandbox.checkInMultiRoomVisit({
      guestId: 'guest-2rooms',
      guestNama: 'Tamu Grup',
      guestAlamat: 'Surabaya',
      createdById: 'user-staff',
      checkInAt: new Date('2026-10-28T07:00:00.000Z'),
      checkOutAt: new Date('2026-10-29T05:00:00.000Z'),
      paymentMetode: 'TUNAI',
      totalPaymentNominal: 260000,
      rooms: [
        { reservationId: 'res-06', folioId: 'fol-06', roomNomor: '06', stayTotal: 180000 },
        { reservationId: 'res-11', folioId: 'fol-11', roomNomor: '11', stayTotal: 80000 },
      ],
    })

    // Room 06 checks out early while Room 11 stays CHECKED_IN with OPEN Folio
    const co06 = sandbox.checkOutReservation('res-06')
    expect(co06).toEqual({ reservationStatus: 'CHECKED_OUT', folioStatus: 'CLOSED' })
    expect(sandbox.getReservationStatus('res-11')).toBe('CHECKED_IN')
    expect(sandbox.getFolio('fol-11')?.status).toBe('OPEN')

    // Grouped payment void requires a non-empty reason
    const groupId = visit.payments[0].paymentGroupId!
    expect(() =>
      sandbox.voidPaymentGroup({
        paymentGroupId: groupId,
        alasanVoid: '   ',
        voidedById: 'user-staff',
      })
    ).toThrow(/alasanVoid/)

    // Valid grouped void voids ALL sibling rows together, restores balances, and writes AuditLog
    const voidRes = sandbox.voidPaymentGroup({
      paymentGroupId: groupId,
      alasanVoid: 'Salah metode bayar',
      voidedById: 'user-staff',
    })
    expect(voidRes.voidedCount).toBe(2)
    expect(sandbox.getFolio('fol-06')?.balance).toBe(180000)
    expect(sandbox.getFolio('fol-11')?.balance).toBe(80000)
    expect(sandbox.getAuditLogs()).toContainEqual(
      expect.objectContaining({
        aksi: 'VOID',
        entitas: 'PaymentGroup',
        entitasId: groupId,
        userId: 'user-staff',
      })
    )
  })

  it('B1 & Item 6: records 10% late check-out fee (FolioCharge + Payment #2) on one room of a 2-room visit, hidden in print view without Kunci Keuangan and shown when unlocked', async () => {
    const store = createInMemoryLockedBukuTamuStore()
    const sandbox = createInMemoryVisitFolioSandbox(store)

    const visit = await sandbox.checkInMultiRoomVisit({
      guestId: 'guest-late-1room',
      guestNama: 'Tamu Late',
      guestAlamat: 'Solo',
      createdById: 'user-staff',
      checkInAt: new Date('2026-10-28T06:00:00.000Z'),
      checkOutAt: new Date('2026-10-29T05:00:00.000Z'),
      paymentMetode: 'TUNAI',
      totalPaymentNominal: 160000,
      rooms: [
        { reservationId: 'res-15', folioId: 'fol-15', roomNomor: '15', stayTotal: 80000 },
        { reservationId: 'res-17', folioId: 'fol-17', roomNomor: '17', stayTotal: 80000 },
      ],
    })

    // Room 15 checks out on time; Room 17 checks out late -> 10% flat fee = Rp 8.000 + Payment #2
    sandbox.checkOutReservation('res-15')
    sandbox.chargeLateCheckOutOnRoom({
      reservationId: 'res-17',
      lateFeeNominal: 8000,
      paymentMetode: 'TUNAI',
      createdById: 'user-staff',
    })
    const co17 = sandbox.checkOutReservation('res-17')
    expect(co17.folioStatus).toBe('CLOSED')
    expect(sandbox.getFolio('fol-17')).toMatchObject({
      totalCharge: 88000,
      totalPayment: 88000,
      balance: 0,
    })

    // Without Kunci Keuangan (Item 6): late-fee lines are hidden from the print view
    const lockedPrint = sandbox.buildVisitPrintView(visit.kunjungan.id, {
      financialUnlocked: false,
    })
    expect(lockedPrint.chargeLines.some((c) => c.isLateFee)).toBe(false)
    expect(lockedPrint.totalCharge).toBe(160000)
    expect(lockedPrint.totalPaid).toBe(160000)

    // With Kunci Keuangan unlocked: late-fee line on Room 17 + Payment #2 appear in print view
    const unlockedPrint = sandbox.buildVisitPrintView(visit.kunjungan.id, {
      financialUnlocked: true,
    })
    expect(unlockedPrint.chargeLines).toContainEqual(
      expect.objectContaining({
        roomNomor: '17',
        nominal: 8000,
        isLateFee: true,
      })
    )
    expect(unlockedPrint.totalCharge).toBe(168000)
    expect(unlockedPrint.totalPaid).toBe(168000)
  })
})

describe('D4 & Item 7: Legacy Reservation lazy Kunjungan and M7 ImportBatch rollback order & existing-guest preservation', () => {
  it('lazily creates Kunjungan with null Buku Tamu No. ("-") without touching SequenceCounter', async () => {
    const store = createInMemoryLockedBukuTamuStore()
    const sandbox = createInMemoryVisitFolioSandbox(store)

    sandbox.seedLegacyReservation({
      reservationId: 'res-legacy-1',
      folioId: 'fol-legacy-1',
      guestId: 'guest-legacy',
      roomNomor: '06',
      stayTotal: 180000,
      paidNominal: 180000,
    })

    const ensured = await sandbox.ensureReservationKunjungan('res-legacy-1', 'user-staff')
    expect(ensured.nomorBukuTamu).toBeNull()
    expect(formatBukuTamuDisplay(ensured.nomorBukuTamu)).toBe('-')

    const nextNewVisit = await sandbox.checkInMultiRoomVisit({
      guestId: 'guest-new-1',
      guestNama: 'Tamu Baru',
      guestAlamat: 'Madiun',
      createdById: 'user-staff',
      checkInAt: new Date('2026-11-29T06:00:00.000Z'),
      checkOutAt: new Date('2026-11-30T05:00:00.000Z'),
      paymentMetode: 'TUNAI',
      totalPaymentNominal: 180000,
      rooms: [{ reservationId: 'res-new-1', folioId: 'fol-new-1', roomNomor: '01', stayTotal: 180000 }],
    })
    expect(nextNewVisit.kunjungan.nomorBukuTamu).toBe(1)
  })

  it('Item 7: rolls back an ImportBatch in exact FK order (FolioCharge, Payment, Folio, Reservation, Kunjungan, Guest), never touches matched existing Guests, and blocks rollback if edited/closed', () => {
    expect(IMPORT_BATCH_ROLLBACK_DELETE_ORDER).toEqual([
      'FolioCharge',
      'Payment',
      'Folio',
      'Reservation',
      'Kunjungan',
      'Guest',
    ])

    const store = createInMemoryLockedBukuTamuStore()
    const sandbox = createInMemoryVisitFolioSandbox(store)

    // Pre-existing guest in DB BEFORE Excel import (importBatchId MUST stay null and NEVER be deleted)
    sandbox.seedExistingGuest({ guestId: 'guest-existing-repeat', nama: 'Pelanggan Lama' })

    // Simulate importing batch-1 with 1 existing guest + 1 brand-new guest
    sandbox.simulateImportBatchCommit({
      batchId: 'batch-1',
      rows: [
        {
          matchedExistingGuestId: 'guest-existing-repeat',
          newGuestId: null,
          kunjunganId: 'k-imp-1',
          reservationId: 'r-imp-1',
          folioId: 'f-imp-1',
          chargeId: 'c-imp-1',
          paymentId: 'p-imp-1',
          amount: 180000,
          businessDate: '2026-10-27',
        },
        {
          matchedExistingGuestId: null,
          newGuestId: 'guest-imported-new',
          kunjunganId: 'k-imp-2',
          reservationId: 'r-imp-2',
          folioId: 'f-imp-2',
          chargeId: 'c-imp-2',
          paymentId: 'p-imp-2',
          amount: 80000,
          businessDate: '2026-10-28',
        },
      ],
    })

    // Existing guest did NOT get importBatchId set on it
    expect(sandbox.getGuest('guest-existing-repeat')?.importBatchId).toBeNull()
    expect(sandbox.getGuest('guest-imported-new')?.importBatchId).toBe('batch-1')

    // If 2026-10-27 is CLOSED, rollback is blocked
    sandbox.setClosedBusinessDates(['2026-10-27'])
    expect(() =>
      sandbox.rollbackImportBatch({
        batchId: 'batch-1',
        rolledBackById: 'user-staff',
        reason: 'Uji coba',
      })
    ).toThrow(/closed/i)

    // Reopen / clear closed dates -> rollback succeeds in exact order and preserves existing guest!
    sandbox.setClosedBusinessDates([])
    const rbResult = sandbox.rollbackImportBatch({
      batchId: 'batch-1',
      rolledBackById: 'user-staff',
      reason: 'Batalkan uji impor',
    })

    expect(rbResult.executedDeleteOrder).toEqual([
      'FolioCharge',
      'Payment',
      'Folio',
      'Reservation',
      'Kunjungan',
      'Guest',
    ])
    expect(rbResult.deletedCounts).toEqual({
      FolioCharge: 2,
      Payment: 2,
      Folio: 2,
      Reservation: 2,
      Kunjungan: 2,
      Guest: 1, // ONLY guest-imported-new deleted; guest-existing-repeat preserved!
    })
    expect(sandbox.getGuest('guest-existing-repeat')).toBeDefined()
    expect(sandbox.getGuest('guest-imported-new')).toBeUndefined()
  })
})
