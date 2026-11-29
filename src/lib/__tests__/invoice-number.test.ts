import { describe, it, expect } from 'vitest'
import {
  formatInvoiceNumber,
  getWibYearMonthPeriod,
  createInMemoryLockedInvoiceStore,
  issueOrReprintInvoiceRecord,
} from '../invoice-number'

describe('formatInvoiceNumber & getWibYearMonthPeriod', () => {
  it('formats sequential invoice numbers with prefix, YYYYMM period, and zero-padded sequence', () => {
    expect(formatInvoiceNumber('BP', '202611', 1)).toBe('BP/202611/0001')
    expect(formatInvoiceNumber('BP', '202611', 42)).toBe('BP/202611/0042')
    expect(formatInvoiceNumber('BP', '202611', 10005)).toBe('BP/202611/10005')
  })

  it('derives YYYYMM period in WIB (Asia/Jakarta) across UTC month/midnight boundary', () => {
    // 2026-11-30T16:59:59Z = 2026-11-30 23:59:59 WIB -> 202611
    expect(getWibYearMonthPeriod(new Date('2026-11-30T16:59:59.000Z'))).toBe('202611')
    // 2026-11-30T17:00:00Z = 2026-12-01 00:00:00 WIB -> 202612
    expect(getWibYearMonthPeriod(new Date('2026-11-30T17:00:00.000Z'))).toBe('202612')
  })
})

describe('concurrent invoice issuance & locked counter guarantees', () => {
  it('two staff issuing at the exact same time never get the same number', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const issuedAt = new Date('2026-11-29T05:00:00.000Z')

    const [first, second] = await Promise.all([
      issueOrReprintInvoiceRecord(store, {
        reservationId: 'res-1',
        folioId: 'fol-1',
        createdById: 'user-staf-1',
        snapshotJson: '{"total":180000}',
        issuedAt,
      }),
      issueOrReprintInvoiceRecord(store, {
        reservationId: 'res-2',
        folioId: 'fol-2',
        createdById: 'user-staf-2',
        snapshotJson: '{"total":100000}',
        issuedAt,
      }),
    ])

    const numbers = [first.invoice.nomorInvoice, second.invoice.nomorInvoice].sort()
    expect(numbers).toEqual(['BP/202611/0001', 'BP/202611/0002'])
    expect(first.invoice.nomorUrut).not.toBe(second.invoice.nomorUrut)
    expect(first.isReprint).toBe(false)
    expect(second.isReprint).toBe(false)
  })

  it('20 concurrent issuances allocate strict 1..20 with zero duplicates', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const issuedAt = new Date('2026-11-29T05:00:00.000Z')

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        issueOrReprintInvoiceRecord(store, {
          reservationId: `res-${i + 1}`,
          folioId: `fol-${i + 1}`,
          createdById: 'user-staf-1',
          snapshotJson: '{}',
          issuedAt,
        })
      )
    )

    const seqs = results.map((r) => r.invoice.nomorUrut).sort((a, b) => a - b)
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
  })

  it('leaves no sequence gap when an issuance transaction rolls back', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const issuedAt = new Date('2026-11-29T05:00:00.000Z')

    await expect(
      issueOrReprintInvoiceRecord(store, {
        reservationId: 'res-fail',
        folioId: 'fol-fail',
        createdById: 'user-staf-1',
        snapshotJson: '{}',
        issuedAt,
        simulateFailureAfterLock: true,
      })
    ).rejects.toThrow('Simulated failure after counter increment')

    const next = await issueOrReprintInvoiceRecord(store, {
      reservationId: 'res-ok',
      folioId: 'fol-ok',
      createdById: 'user-staf-1',
      snapshotJson: '{}',
      issuedAt,
    })

    expect(next.invoice.nomorUrut).toBe(1)
    expect(next.invoice.nomorInvoice).toBe('BP/202611/0001')
  })

  it('returns the same number marked SALINAN on reprint and never reuses voided numbers on replacement', async () => {
    const store = createInMemoryLockedInvoiceStore()
    const issuedAt = new Date('2026-11-29T05:00:00.000Z')

    const original = await issueOrReprintInvoiceRecord(store, {
      reservationId: 'res-10',
      folioId: 'fol-10',
      createdById: 'user-staf-1',
      snapshotJson: '{"total":180000}',
      issuedAt,
    })
    expect(original.invoice.nomorInvoice).toBe('BP/202611/0001')
    expect(original.isReprint).toBe(false)
    expect(original.copyWatermark).toBeNull()

    // Reprint of ISSUED invoice returns identical stored invoice marked SALINAN
    const reprint = await issueOrReprintInvoiceRecord(store, {
      reservationId: 'res-10',
      folioId: 'fol-10',
      createdById: 'user-staf-2',
      snapshotJson: '{"total":999999}',
      issuedAt: new Date('2026-11-30T05:00:00.000Z'),
    })
    expect(reprint.invoice.id).toBe(original.invoice.id)
    expect(reprint.invoice.nomorInvoice).toBe('BP/202611/0001')
    expect(reprint.invoice.snapshotJson).toBe('{"total":180000}')
    expect(reprint.isReprint).toBe(true)
    expect(reprint.copyWatermark).toBe('SALINAN')

    // Voiding invoice #1 and issuing replacement allocates #2 (never reuses #1)
    await store.voidInvoice({
      invoiceId: original.invoice.id,
      voidedById: 'user-staf-1',
      voidReason: 'Salah input metode pembayaran',
      voidedAt: new Date('2026-11-29T05:10:00.000Z'),
    })

    const replacement = await issueOrReprintInvoiceRecord(store, {
      reservationId: 'res-10',
      folioId: 'fol-10',
      createdById: 'user-staf-1',
      snapshotJson: '{"total":180000,"method":"TRANSFER_BRI"}',
      issuedAt: new Date('2026-11-29T05:11:00.000Z'),
    })
    expect(replacement.invoice.nomorInvoice).toBe('BP/202611/0002')
    expect(replacement.invoice.replacesInvoiceId).toBe(original.invoice.id)
    expect(replacement.isReprint).toBe(false)
  })
})
