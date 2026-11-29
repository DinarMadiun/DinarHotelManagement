import { describe, it, expect } from 'vitest'
import {
  formatInvoiceNumber,
  formatBukuTamuDisplay,
  getBukuTamuPeriodKey,
  getWibYearMonthPeriod,
  createInMemoryLockedInvoiceStore,
  issueOrReprintInvoiceRecord,
  assignVisitBukuTamuNumber,
} from '../invoice-number'

describe('formatInvoiceNumber, formatBukuTamuDisplay & WIB periods', () => {
  it('formats sequential invoice numbers with prefix, YYYYMM period, and zero-padded sequence', () => {
    expect(formatInvoiceNumber('BP', '202611', 1)).toBe('BP/202611/0001')
    expect(formatInvoiceNumber('BP', '202611', 42)).toBe('BP/202611/0042')
  })

  it('formats integer Buku Tamu No. at display time ("-" when null, plain "1", "2" by default)', () => {
    expect(formatBukuTamuDisplay(null)).toBe('-')
    expect(formatBukuTamuDisplay(undefined)).toBe('-')
    expect(formatBukuTamuDisplay(1)).toBe('1')
    expect(formatBukuTamuDisplay(2)).toBe('2')
    expect(formatBukuTamuDisplay(143)).toBe('143')
    expect(formatBukuTamuDisplay(7, { prefix: 'BT-', zeroPad: 4 })).toBe('BT-0007')
    expect(getBukuTamuPeriodKey(new Date('2026-11-30T16:59:59.000Z'), 'YEARLY')).toBe('2026')
    expect(getBukuTamuPeriodKey(new Date('2026-12-31T17:05:00.000Z'), 'YEARLY')).toBe('2027')
    expect(getBukuTamuPeriodKey(new Date('2026-11-30T17:05:00.000Z'), 'MONTHLY')).toBe('202612')
    expect(getBukuTamuPeriodKey(new Date('2026-11-30T17:05:00.000Z'), 'NEVER')).toBe('ALL')
  })

  it('derives YYYYMM period in WIB (Asia/Jakarta) across UTC month/midnight boundary', () => {
    expect(getWibYearMonthPeriod(new Date('2026-11-30T16:59:59.000Z'))).toBe('202611')
    expect(getWibYearMonthPeriod(new Date('2026-11-30T17:00:00.000Z'))).toBe('202612')
  })
})

describe('A1, A2, A5: multi-room visit, UTAMA per visit, TAMBAHAN per paymentId, and integer Buku Tamu No.', () => {
  it('two staff issuing at the exact same time never get the same number', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const issuedAt = new Date('2026-11-29T05:00:00.000Z')

    const [first, second] = await Promise.all([
      issueOrReprintInvoiceRecord(store, {
        kunjunganId: 'kunj-1',
        reservationId: 'res-1',
        folioId: 'fol-1',
        createdById: 'user-1',
        snapshotJson: '{"total":180000}',
        issuedAt,
      }),
      issueOrReprintInvoiceRecord(store, {
        kunjunganId: 'kunj-2',
        reservationId: 'res-2',
        folioId: 'fol-2',
        createdById: 'user-2',
        snapshotJson: '{"total":100000}',
        issuedAt,
      }),
    ])

    const numbers = [first.invoice.nomorInvoice, second.invoice.nomorInvoice].sort()
    expect(numbers).toEqual(['BP/202611/0001', 'BP/202611/0002'])
    expect(first.invoice.jenis).toBe('UTAMA')
    expect(second.invoice.jenis).toBe('UTAMA')
  })

  it('A1 2-room visit ("15.17", Rp 160.000): shares ONE Buku Tamu No. and ONE UTAMA receipt across both room reservations', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const checkInAt = new Date('2026-10-28T06:00:00.000Z')

    // Visit kunj-15-17 covers room 15 (res-15) and room 17 (res-17)
    const btFirstRoom = await assignVisitBukuTamuNumber(store, {
      kunjunganId: 'kunj-15-17',
      checkInAt,
    })
    const btSecondRoom = await assignVisitBukuTamuNumber(store, {
      kunjunganId: 'kunj-15-17',
      checkInAt,
    })

    expect(btFirstRoom.nomorBukuTamu).toBe(1)
    expect(btSecondRoom.nomorBukuTamu).toBe(1)
    expect(formatBukuTamuDisplay(btSecondRoom.nomorBukuTamu)).toBe('1')

    const utama = await issueOrReprintInvoiceRecord(store, {
      kunjunganId: 'kunj-15-17',
      reservationId: 'res-15',
      folioId: 'fol-15-17',
      paymentId: 'pay-checkin-160k',
      jenis: 'UTAMA',
      createdById: 'user-1',
      snapshotJson: '{"rooms":["15","17"],"total":160000}',
      issuedAt: checkInAt,
    })
    expect(utama.invoice.nomorInvoice).toBe('BP/202610/0001')
    expect(utama.isReprint).toBe(false)

    // Calling UTAMA again for the second reservation of the same visit returns the SAME UTAMA receipt as SALINAN
    const secondAttemptOnSameVisit = await issueOrReprintInvoiceRecord(store, {
      kunjunganId: 'kunj-15-17',
      reservationId: 'res-17',
      folioId: 'fol-15-17',
      jenis: 'UTAMA',
      createdById: 'user-1',
      snapshotJson: '{"rooms":["17"],"total":80000}',
      issuedAt: checkInAt,
    })
    expect(secondAttemptOnSameVisit.invoice.id).toBe(utama.invoice.id)
    expect(secondAttemptOnSameVisit.invoice.nomorInvoice).toBe('BP/202610/0001')
    expect(secondAttemptOnSameVisit.invoice.snapshotJson).toBe(
      '{"rooms":["15","17"],"total":160000}'
    )
    expect(secondAttemptOnSameVisit.isReprint).toBe(true)
    expect(secondAttemptOnSameVisit.copyWatermark).toBe('SALINAN')
  })

  it('A2 allows multiple TAMBAHAN receipts on one stay (stay extension + late check-out), unique per paymentId', async () => {
    const store = createInMemoryLockedInvoiceStore()

    const utama = await issueOrReprintInvoiceRecord(store, {
      kunjunganId: 'kunj-stay-1',
      reservationId: 'res-stay-1',
      folioId: 'fol-stay-1',
      paymentId: 'pay-1-checkin',
      jenis: 'UTAMA',
      createdById: 'user-1',
      snapshotJson: '{"total":100000}',
      issuedAt: new Date('2026-11-28T06:00:00.000Z'),
    })
    expect(utama.invoice.nomorInvoice).toBe('BP/202611/0001')

    // TAMBAHAN #1: stay extension (pay-2-extend)
    const tambahanExtend = await issueOrReprintInvoiceRecord(store, {
      kunjunganId: 'kunj-stay-1',
      reservationId: 'res-stay-1',
      folioId: 'fol-stay-1',
      paymentId: 'pay-2-extend',
      jenis: 'TAMBAHAN',
      createdById: 'user-1',
      snapshotJson: '{"extension":100000}',
      issuedAt: new Date('2026-11-29T04:00:00.000Z'),
    })
    expect(tambahanExtend.invoice.nomorInvoice).toBe('BP/202611/0002')
    expect(tambahanExtend.isReprint).toBe(false)

    // TAMBAHAN #2: late check-out fee (pay-3-late) on the SAME stay succeeds!
    const tambahanLate = await issueOrReprintInvoiceRecord(store, {
      kunjunganId: 'kunj-stay-1',
      reservationId: 'res-stay-1',
      folioId: 'fol-stay-1',
      paymentId: 'pay-3-late',
      jenis: 'TAMBAHAN',
      createdById: 'user-1',
      snapshotJson: '{"lateCheckout":10000}',
      issuedAt: new Date('2026-11-30T07:00:00.000Z'),
    })
    expect(tambahanLate.invoice.nomorInvoice).toBe('BP/202611/0003')
    expect(tambahanLate.isReprint).toBe(false)

    // Reprinting TAMBAHAN for pay-3-late returns #0003 marked SALINAN
    const reprintLate = await issueOrReprintInvoiceRecord(store, {
      kunjunganId: 'kunj-stay-1',
      reservationId: 'res-stay-1',
      folioId: 'fol-stay-1',
      paymentId: 'pay-3-late',
      jenis: 'TAMBAHAN',
      createdById: 'user-1',
      snapshotJson: '{"mutated":true}',
      issuedAt: new Date('2026-11-30T08:00:00.000Z'),
    })
    expect(reprintLate.invoice.id).toBe(tambahanLate.invoice.id)
    expect(reprintLate.isReprint).toBe(true)
    expect(reprintLate.copyWatermark).toBe('SALINAN')

    // TAMBAHAN without paymentId is rejected
    await expect(
      issueOrReprintInvoiceRecord(store, {
        kunjunganId: 'kunj-stay-1',
        reservationId: 'res-stay-1',
        folioId: 'fol-stay-1',
        jenis: 'TAMBAHAN',
        createdById: 'user-1',
        snapshotJson: '{}',
      })
    ).rejects.toThrow(/paymentId/)
  })

  it('leaves no sequence gap on rollback and never reuses voided numbers', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const issuedAt = new Date('2026-11-29T05:00:00.000Z')

    await expect(
      issueOrReprintInvoiceRecord(store, {
        kunjunganId: 'kunj-fail',
        reservationId: 'res-fail',
        folioId: 'fol-fail',
        createdById: 'user-1',
        snapshotJson: '{}',
        issuedAt,
        simulateFailureAfterLock: true,
      })
    ).rejects.toThrow('Simulated failure after counter increment')

    const first = await issueOrReprintInvoiceRecord(store, {
      kunjunganId: 'kunj-ok',
      reservationId: 'res-ok',
      folioId: 'fol-ok',
      createdById: 'user-1',
      snapshotJson: '{}',
      issuedAt,
    })
    expect(first.invoice.nomorUrut).toBe(1)

    await store.voidInvoice({
      invoiceId: first.invoice.id,
      voidedById: 'user-1',
      voidReason: 'Salah input',
    })

    const replacement = await issueOrReprintInvoiceRecord(store, {
      kunjunganId: 'kunj-ok',
      reservationId: 'res-ok',
      folioId: 'fol-ok',
      createdById: 'user-1',
      snapshotJson: '{"corrected":true}',
      issuedAt,
    })
    expect(replacement.invoice.nomorUrut).toBe(2)
    expect(replacement.invoice.replacesInvoiceId).toBe(first.invoice.id)
  })

  it('A5 stores Buku Tamu No. as INTEGER, applies startingNumber ONLY when counter row is first created, and prevents duplicates on override', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const checkInAt = new Date('2026-11-29T06:00:00.000Z')

    // Counter row for 2026 does not exist yet -> initializes at startingNumber = 143
    const first = await assignVisitBukuTamuNumber(store, {
      kunjunganId: 'kunj-a',
      checkInAt,
      startingNumber: 143,
    })
    expect(first).toEqual({
      nomorBukuTamu: 143,
      bukuTamuPeriode: '2026',
      isManualOverride: false,
    })

    // Counter row for 2026 ALREADY exists -> passing a higher startingNumber (999) is ignored; increments to 144!
    const second = await assignVisitBukuTamuNumber(store, {
      kunjunganId: 'kunj-b',
      checkInAt,
      startingNumber: 999,
    })
    expect(second).toEqual({
      nomorBukuTamu: 144,
      bukuTamuPeriode: '2026',
      isManualOverride: false,
    })

    // Manual integer override to 150 succeeds and advances counter floor so next auto gets 151
    const manual = await assignVisitBukuTamuNumber(store, {
      kunjunganId: 'kunj-c',
      checkInAt,
      manualOverride: 150,
    })
    expect(manual).toEqual({
      nomorBukuTamu: 150,
      bukuTamuPeriode: '2026',
      isManualOverride: true,
    })

    // Duplicate manual override 143 in period 2026 is rejected
    await expect(
      assignVisitBukuTamuNumber(store, {
        kunjunganId: 'kunj-d',
        checkInAt,
        manualOverride: 143,
      })
    ).rejects.toThrow(/143/)

    // Next auto-assign continues cleanly at 151
    const nextAuto = await assignVisitBukuTamuNumber(store, {
      kunjunganId: 'kunj-e',
      checkInAt,
    })
    expect(nextAuto).toEqual({
      nomorBukuTamu: 151,
      bukuTamuPeriode: '2026',
      isManualOverride: false,
    })
  })
})
