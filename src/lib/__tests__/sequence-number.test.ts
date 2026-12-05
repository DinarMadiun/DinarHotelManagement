import { describe, it, expect } from 'vitest'
import * as bukuTamuSeq from '../sequence-number'
import {
  formatBukuTamuDisplay,
  getBukuTamuPeriodKey,
  createInMemoryLockedBukuTamuStore,
  assignVisitBukuTamuNumber,
} from '../sequence-number'

describe('A1 & A5: BUKU_TAMU SequenceCounter & display (Invoice deferred & removed)', () => {
  it('does not expose deferred digital Invoice numbering helpers (A1)', () => {
    expect('issueOrReprintInvoiceRecord' in bukuTamuSeq).toBe(false)
    expect('formatInvoiceNumber' in bukuTamuSeq).toBe(false)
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

  it('two staff checking in visits at the exact same time never get the same Buku Tamu No.', async () => {
    const store = createInMemoryLockedBukuTamuStore()
    const checkInAt = new Date('2026-11-29T05:00:00.000Z')

    const [first, second] = await Promise.all([
      assignVisitBukuTamuNumber(store, {
        kunjunganId: 'kunj-1',
        checkInAt,
      }),
      assignVisitBukuTamuNumber(store, {
        kunjunganId: 'kunj-2',
        checkInAt,
      }),
    ])

    const numbers = [first.nomorBukuTamu, second.nomorBukuTamu].sort((a, b) => a - b)
    expect(numbers).toEqual([1, 2])
  })

  it('2-room visit ("15.17"): shares ONE Buku Tamu No. across both room reservations', async () => {
    const store = createInMemoryLockedBukuTamuStore()
    const checkInAt = new Date('2026-10-28T06:00:00.000Z')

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
  })

  it('leaves no Buku Tamu sequence gap when a transaction rolls back', async () => {
    const store = createInMemoryLockedBukuTamuStore()
    const checkInAt = new Date('2026-11-29T05:00:00.000Z')

    await expect(
      assignVisitBukuTamuNumber(store, {
        kunjunganId: 'kunj-fail',
        checkInAt,
        simulateFailureAfterIncrement: true,
      })
    ).rejects.toThrow('Simulated failure after counter increment')

    const nextOk = await assignVisitBukuTamuNumber(store, {
      kunjunganId: 'kunj-ok',
      checkInAt,
    })
    expect(nextOk.nomorBukuTamu).toBe(1)
  })

  it('stores Buku Tamu No. as INTEGER, applies startingNumber ONLY when counter row is first created, and prevents duplicates on override', async () => {
    const store = createInMemoryLockedBukuTamuStore()
    const checkInAt = new Date('2026-11-29T06:00:00.000Z')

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

    await expect(
      assignVisitBukuTamuNumber(store, {
        kunjunganId: 'kunj-d',
        checkInAt,
        manualOverride: 143,
      })
    ).rejects.toThrow(/143/)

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
