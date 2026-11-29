import { describe, it, expect } from 'vitest'
import {
  formatInvoiceNumber,
  formatBukuTamuNumber,
  getBukuTamuPeriodKey,
  getWibYearMonthPeriod,
  createInMemoryLockedInvoiceStore,
  issueOrReprintInvoiceRecord,
  assignBukuTamuNumber,
} from '../invoice-number'

describe('formatInvoiceNumber, formatBukuTamuNumber & WIB periods', () => {
  it('formats sequential invoice numbers with prefix, YYYYMM period, and zero-padded sequence', () => {
    expect(formatInvoiceNumber('BP', '202611', 1)).toBe('BP/202611/0001')
    expect(formatInvoiceNumber('BP', '202611', 42)).toBe('BP/202611/0042')
  })

  it('formats Buku Tamu No. as plain running numbers ("1", "2", "3") by default, with optional prefix/padding', () => {
    expect(formatBukuTamuNumber(1)).toBe('1')
    expect(formatBukuTamuNumber(2)).toBe('2')
    expect(formatBukuTamuNumber(143)).toBe('143')
    expect(formatBukuTamuNumber(7, { prefix: 'BT-', zeroPad: 4 })).toBe('BT-0007')
    expect(getBukuTamuPeriodKey(new Date('2026-11-30T17:05:00.000Z'), 'YEARLY')).toBe('2026')
    expect(getBukuTamuPeriodKey(new Date('2026-12-31T17:05:00.000Z'), 'YEARLY')).toBe('2027')
    expect(getBukuTamuPeriodKey(new Date('2026-11-30T17:05:00.000Z'), 'MONTHLY')).toBe('202612')
    expect(getBukuTamuPeriodKey(new Date('2026-11-30T17:05:00.000Z'), 'NEVER')).toBe('ALL')
  })

  it('derives YYYYMM period in WIB (Asia/Jakarta) across UTC month/midnight boundary', () => {
    expect(getWibYearMonthPeriod(new Date('2026-11-30T16:59:59.000Z'))).toBe('202611')
    expect(getWibYearMonthPeriod(new Date('2026-11-30T17:00:00.000Z'))).toBe('202612')
  })
})

describe('concurrent invoice issuance, UTAMA + TAMBAHAN supplementary receipts & generic SequenceCounter', () => {
  it('two staff issuing at the exact same time never get the same number', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const issuedAt = new Date('2026-11-29T05:00:00.000Z')

    const [first, second] = await Promise.all([
      issueOrReprintInvoiceRecord(store, {
        reservationId: 'res-1',
        folioId: 'fol-1',
        createdById: 'user-1',
        snapshotJson: '{"total":180000}',
        issuedAt,
      }),
      issueOrReprintInvoiceRecord(store, {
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

  it('allows one UTAMA receipt at check-in AND one TAMBAHAN supplementary receipt for late check-out without voiding UTAMA', async () => {
    const store = createInMemoryLockedInvoiceStore()

    const utama = await issueOrReprintInvoiceRecord(store, {
      reservationId: 'res-stay-1',
      folioId: 'fol-stay-1',
      jenis: 'UTAMA',
      createdById: 'user-1',
      snapshotJson: '{"total":100000}',
      issuedAt: new Date('2026-11-28T06:00:00.000Z'),
    })
    expect(utama.invoice.nomorInvoice).toBe('BP/202611/0001')
    expect(utama.invoice.jenis).toBe('UTAMA')
    expect(utama.isReprint).toBe(false)

    // Issuing TAMBAHAN on the same reservation/folio creates #0002 cleanly
    const tambahan = await issueOrReprintInvoiceRecord(store, {
      reservationId: 'res-stay-1',
      folioId: 'fol-stay-1',
      jenis: 'TAMBAHAN',
      createdById: 'user-1',
      snapshotJson: '{"lateCheckout":10000}',
      issuedAt: new Date('2026-11-29T07:00:00.000Z'),
    })
    expect(tambahan.invoice.nomorInvoice).toBe('BP/202611/0002')
    expect(tambahan.invoice.jenis).toBe('TAMBAHAN')
    expect(tambahan.isReprint).toBe(false)

    // Reprinting UTAMA still returns #0001 marked SALINAN
    const reprintUtama = await issueOrReprintInvoiceRecord(store, {
      reservationId: 'res-stay-1',
      folioId: 'fol-stay-1',
      jenis: 'UTAMA',
      createdById: 'user-1',
      snapshotJson: '{"mutated":true}',
      issuedAt: new Date('2026-11-29T08:00:00.000Z'),
    })
    expect(reprintUtama.invoice.nomorInvoice).toBe('BP/202611/0001')
    expect(reprintUtama.invoice.snapshotJson).toBe('{"total":100000}')
    expect(reprintUtama.isReprint).toBe(true)
    expect(reprintUtama.copyWatermark).toBe('SALINAN')
  })

  it('leaves no sequence gap when an issuance transaction rolls back and never reuses voided numbers', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const issuedAt = new Date('2026-11-29T05:00:00.000Z')

    await expect(
      issueOrReprintInvoiceRecord(store, {
        reservationId: 'res-fail',
        folioId: 'fol-fail',
        createdById: 'user-1',
        snapshotJson: '{}',
        issuedAt,
        simulateFailureAfterLock: true,
      })
    ).rejects.toThrow('Simulated failure after counter increment')

    const first = await issueOrReprintInvoiceRecord(store, {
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
      reservationId: 'res-ok',
      folioId: 'fol-ok',
      createdById: 'user-1',
      snapshotJson: '{"corrected":true}',
      issuedAt,
    })
    expect(replacement.invoice.nomorUrut).toBe(2)
    expect(replacement.invoice.replacesInvoiceId).toBe(first.invoice.id)
  })

  it('assigns Buku Tamu No. from startingNumber, rejects duplicates in same period, and advances counter on manual override', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const checkInAt = new Date('2026-11-29T06:00:00.000Z')

    // Continues from physical book ending at 142 -> startingNumber = 143
    const first = await assignBukuTamuNumber(store, {
      reservationId: 'res-a',
      checkInAt,
      startingNumber: 143,
    })
    expect(first).toEqual({ nomorBukuTamu: '143', bukuTamuPeriode: '2026', isManualOverride: false })

    // Manual override to '150' succeeds and advances counter so next auto gets '151'
    const manual = await assignBukuTamuNumber(store, {
      reservationId: 'res-b',
      checkInAt,
      startingNumber: 143,
      manualOverride: '150',
    })
    expect(manual).toEqual({ nomorBukuTamu: '150', bukuTamuPeriode: '2026', isManualOverride: true })

    // Duplicate manual override '143' in same period 2026 is rejected
    await expect(
      assignBukuTamuNumber(store, {
        reservationId: 'res-c',
        checkInAt,
        startingNumber: 143,
        manualOverride: '143',
      })
    ).rejects.toThrow(/143/)

    // Next auto-assign continues at '151' (never reuses or collides)
    const nextAuto = await assignBukuTamuNumber(store, {
      reservationId: 'res-d',
      checkInAt,
      startingNumber: 143,
    })
    expect(nextAuto).toEqual({ nomorBukuTamu: '151', bukuTamuPeriode: '2026', isManualOverride: false })
  })
})
