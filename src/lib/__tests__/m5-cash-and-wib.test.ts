import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockPrisma,
  mockAuthorizeApi,
  mockIsFinancialUnlocked,
  mockCreateAuditLog,
  mockRequireSameOrigin,
} = vi.hoisted(() => ({
  mockPrisma: {
    property: { findFirst: vi.fn() },
    room: { count: vi.fn() },
    reservation: { findMany: vi.fn() },
    folioCharge: { findMany: vi.fn(), aggregate: vi.fn(), create: vi.fn() },
    expense: { findMany: vi.fn() },
    recurringExpense: { findMany: vi.fn() },
    payment: { findMany: vi.fn(), aggregate: vi.fn() },
    dailyClose: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    folio: { create: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
  mockAuthorizeApi: vi.fn(),
  mockIsFinancialUnlocked: vi.fn(),
  mockCreateAuditLog: vi.fn(),
  mockRequireSameOrigin: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }))
vi.mock('@/lib/api-utils', () => ({
  authorizeApi: mockAuthorizeApi,
  handleApiError: (err: unknown) => {
    throw err
  },
}))
vi.mock('@/lib/financial-unlock', () => ({
  FINANCIAL_LOCKED_MESSAGE: 'Kunci Keuangan diperlukan.',
  FINANCIAL_UNLOCK_COOKIE: 'hotel_fin_unlock',
  isFinancialUnlocked: mockIsFinancialUnlocked,
}))
vi.mock('@/lib/audit', () => ({ createAuditLog: mockCreateAuditLog }))
vi.mock('@/lib/csrf', () => ({ requireSameOrigin: mockRequireSameOrigin }))

import {
  bucketCashBasisByWibDay,
  calculateCashVariance,
  calculateExpectedCashForMode,
} from '../cash-basis'
import { computeDailyMetrics } from '../daily-metrics'
import { GET as getLaporan } from '../../app/api/laporan/route'
import { GET as getTutupHari, POST as postTutupHari } from '../../app/api/tutup-hari/route'

describe('M5 golden cash-basis + WIB business-day tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequireSameOrigin.mockReturnValue(null)
    mockAuthorizeApi.mockResolvedValue({
      user: { id: 'user-1', role: 'STAFF', aktif: true },
      error: null,
    })
    mockIsFinancialUnlocked.mockResolvedValue(true)
    mockPrisma.room.count.mockResolvedValue(21)
    mockPrisma.reservation.findMany.mockResolvedValue([])
    mockPrisma.folioCharge.findMany.mockResolvedValue([])
    mockPrisma.expense.findMany.mockResolvedValue([])
    mockPrisma.recurringExpense.findMany.mockResolvedValue([])
    mockPrisma.dailyClose.findFirst.mockResolvedValue(null)
    mockPrisma.dailyClose.findUnique.mockResolvedValue(null)
    mockPrisma.dailyClose.findMany.mockResolvedValue([])
    mockPrisma.payment.findMany.mockResolvedValue([])
  })

  it('buckets 27/10 23:10 WIB vs 28/10 04:00, 05:00, 07:15 WIB and computes uangMasuk + labaKas', () => {
    const payments = [
      {
        tanggal: new Date('2026-10-27T23:10:00+07:00'),
        metode: 'TUNAI',
        nominal: 180_000,
        isVoid: false,
      },
      {
        tanggal: new Date('2026-10-28T04:00:00+07:00'), // 2026-10-27T21:00:00Z
        metode: 'TRANSFER',
        nominal: 160_000,
        isVoid: false,
      },
      {
        tanggal: new Date('2026-10-28T05:00:00+07:00'), // 2026-10-27T22:00:00Z
        metode: 'TUNAI',
        nominal: 80_000,
        isVoid: false,
      },
      {
        tanggal: new Date('2026-10-28T07:15:00+07:00'), // 2026-10-28T00:15:00Z
        metode: 'REDDOORZ',
        nominal: 80_000,
        isVoid: false,
      },
      {
        tanggal: new Date('2026-10-28T10:00:00+07:00'),
        metode: 'DIBAYAR_OTA',
        nominal: 500_000,
        isVoid: false,
      },
    ]
    const expenses = [
      {
        tanggal: new Date('2026-10-28T11:30:00+07:00'),
        nominal: 50_000,
        statusApproval: 'APPROVED',
        metodeBayar: 'TUNAI',
      },
    ]

    const buckets = bucketCashBasisByWibDay(payments, expenses, '00:00')

    expect(buckets['2026-10-27']).toEqual({
      uangMasukByMethod: { TUNAI: 180_000 },
      uangMasuk: 180_000,
      uangKeluar: 0,
      labaKas: 180_000,
    })

    expect(buckets['2026-10-28']).toEqual({
      uangMasukByMethod: {
        TRANSFER: 160_000,
        TUNAI: 80_000,
        REDDOORZ: 80_000,
      },
      uangMasuk: 320_000,
      uangKeluar: 50_000,
      labaKas: 270_000,
    })
  })

  it('supports all three setoranRumusMode formulas with whole-Rupiah rounding', () => {
    expect(
      calculateExpectedCashForMode({
        mode: 'TUNAI_MIN_TUNAI_EXPENSE',
        openingBalance: 100_000.4,
        tunaiReceipts: 80_000.4,
        tunaiExpenses: 50_000.2,
        pettyCashExpenses: 20_000,
      })
    ).toBe(130_000)

    expect(
      calculateExpectedCashForMode({
        mode: 'TUNAI_MIN_CASH_AND_PETTY_EXPENSE',
        openingBalance: 100_000,
        tunaiReceipts: 80_000,
        tunaiExpenses: 50_000,
        pettyCashExpenses: 20_000,
      })
    ).toBe(110_000)

    expect(
      calculateExpectedCashForMode({
        mode: 'TUNAI_GROSS',
        openingBalance: 100_000,
        tunaiReceipts: 80_000,
        tunaiExpenses: 50_000,
        pettyCashExpenses: 20_000,
      })
    ).toBe(180_000)

    expect(calculateCashVariance(125_000, 130_000)).toBe(-5_000)
    expect(() =>
      calculateExpectedCashForMode({
        mode: 'UNKNOWN_MODE',
        openingBalance: 0,
        tunaiReceipts: 0,
        tunaiExpenses: 0,
      })
    ).toThrow(/Unsupported setoran formula/)
  })

  it('computeDailyMetrics queries Prisma with WIB business-day bounds and Property.cutOffHariBisnis', async () => {
    mockPrisma.property.findFirst.mockResolvedValue({
      totalKamarAktif: 21,
      tarifDasarDefault: 150_000,
      cutOffHariBisnis: '00:00',
    })
    mockPrisma.payment.findMany.mockResolvedValue([
      { metode: 'TRANSFER', nominal: 160_000, isVoid: false },
      { metode: 'TUNAI', nominal: 80_000, isVoid: false },
      { metode: 'REDDOORZ', nominal: 80_000, isVoid: false },
    ])
    mockPrisma.expense.findMany.mockResolvedValue([
      { categoryId: 'ec-1', jenisBeban: 'OPERASIONAL', nominal: 50_000, statusApproval: 'APPROVED' },
    ])

    const metrics = await computeDailyMetrics('2026-10-28')

    expect(metrics.uangMasuk).toBe(320_000)
    expect(metrics.uangKeluar).toBe(50_000)
    expect(metrics.labaKas).toBe(270_000)
    expect(metrics.uangMasukByMethod).toEqual({
      TRANSFER: 160_000,
      TUNAI: 80_000,
      REDDOORZ: 80_000,
    })

    const paymentCall = mockPrisma.payment.findMany.mock.calls[0]?.[0]
    expect(paymentCall.where.tanggal.gte.toISOString()).toBe('2026-10-27T17:00:00.000Z')
    expect(paymentCall.where.tanggal.lte.toISOString()).toBe('2026-10-28T16:59:59.999Z')

    const closeLookup = mockPrisma.dailyClose.findFirst.mock.calls[0]?.[0]
    expect(closeLookup.where.tanggalBisnis.lt.toISOString()).toBe('2026-10-28T00:00:00.000Z')
  })

  it('applies the configured cut-off to both payment and expense queries', async () => {
    mockPrisma.property.findFirst.mockResolvedValue({
      totalKamarAktif: 21,
      tarifDasarDefault: 150_000,
      cutOffHariBisnis: '05:00',
    })

    await computeDailyMetrics('2026-10-28')

    const expectedStart = '2026-10-27T22:00:00.000Z'
    const expectedEnd = '2026-10-28T21:59:59.999Z'
    const paymentBounds = mockPrisma.payment.findMany.mock.calls[0]?.[0].where.tanggal
    const expenseBounds = mockPrisma.expense.findMany.mock.calls[0]?.[0].where.tanggal
    expect(paymentBounds.gte.toISOString()).toBe(expectedStart)
    expect(paymentBounds.lte.toISOString()).toBe(expectedEnd)
    expect(expenseBounds.gte.toISOString()).toBe(expectedStart)
    expect(expenseBounds.lte.toISOString()).toBe(expectedEnd)
  })

  it('tutup-hari POST writes calcVersion WIB_CASH_V2 with configured cutOffJam and AuditLog', async () => {
    mockPrisma.property.findFirst.mockResolvedValue({
      totalKamarAktif: 21,
      tarifDasarDefault: 150_000,
      cutOffHariBisnis: '02:00',
      setoranRumusMode: 'TUNAI_MIN_CASH_AND_PETTY_EXPENSE',
      kasAwalSetoran: 100_000,
    })
    mockPrisma.dailyClose.findUnique.mockResolvedValue(null)
    mockPrisma.payment.findMany.mockResolvedValue([
      { metode: 'TUNAI', nominal: 80_000, isVoid: false },
    ])
    mockPrisma.expense.findMany.mockResolvedValue([
      { metodeBayar: 'TUNAI', nominal: 30_000, statusApproval: 'APPROVED', categoryId: 'ec-1', jenisBeban: 'OPERASIONAL' },
      { metodeBayar: 'KAS_KECIL', nominal: 10_000, statusApproval: 'APPROVED', categoryId: 'ec-2', jenisBeban: 'OPERASIONAL' },
    ])
    mockPrisma.dailyClose.upsert.mockImplementation(async ({ create }) => ({
      id: 'dc-new',
      ...create,
      closedBy: { id: 'user-1', nama: 'Staff', username: 'staff' },
    }))

    const req = new NextRequest('http://localhost/api/tutup-hari', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'CLOSE',
        tanggal: '2026-10-28',
        kasAktual: 145_000,
        postRoomCharges: false,
      }),
    })

    const res = await postTutupHari(req)
    expect(res.status).toBe(201)
    const json = await res.json()

    expect(json.dailyClose.calcVersion).toBe('WIB_CASH_V2')
    expect(json.dailyClose.cutOffJam).toBe('02:00')
    expect(json.dailyClose.kasDiharapkan).toBe(140_000)
    expect(json.dailyClose.kasFisikHitung).toBe(145_000)
    expect(json.dailyClose.selisihKas).toBe(5_000)

    const upsertArgs = mockPrisma.dailyClose.upsert.mock.calls[0]?.[0]
    expect(upsertArgs.where.tanggalBisnis.toISOString()).toBe('2026-10-28T00:00:00.000Z')
    expect(upsertArgs.create.calcVersion).toBe('WIB_CASH_V2')
    expect(upsertArgs.create.cutOffJam).toBe('02:00')

    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        aksi: 'CLOSE_DAY',
        entitas: 'DailyClose',
        entitasId: 'dc-new',
      })
    )
  })

  it('enforces blind count when locked on GET /api/tutup-hari and preserves closed LEGACY_UTC_V1 rows untouched', async () => {
    const legacyRow = {
      id: 'dc-legacy',
      tanggalBisnis: new Date('2026-10-20T00:00:00.000Z'),
      status: 'CLOSED',
      calcVersion: 'LEGACY_UTC_V1',
      cutOffJam: '00:00',
      kasDiharapkan: 500_000,
      kasFisikHitung: 495_000,
      selisihKas: -5_000,
      catatanSetoran: 'Shift malam',
      kamarTersedia: 21,
      kamarTerjual: 5,
      okupansi: 23.81,
      adr: 160_000,
      revpar: 38_095,
      pendapatanKamar: 800_000,
      pendapatanLain: 0,
      totalPajak: 0,
      totalServiceCharge: 0,
      totalBiaya: 100_000,
      biayaOperasional: 100_000,
      biayaAlokasi: 0,
      komisiOta: 0,
      labaOperasional: 700_000,
      labaKas: 750_000,
      uangMasuk: 850_000,
      uangKeluar: 100_000,
      posisiKas: 750_000,
      closedBy: { id: 'user-1', nama: 'Staff', username: 'staff' },
      closedAt: new Date('2026-10-20T23:55:00.000Z'),
    }

    mockPrisma.property.findFirst.mockResolvedValue({
      cutOffHariBisnis: '00:00',
      setoranRumusMode: 'TUNAI_MIN_TUNAI_EXPENSE',
      kasAwalSetoran: 0,
    })
    mockPrisma.dailyClose.findUnique.mockResolvedValue(legacyRow)
    mockPrisma.payment.findMany.mockResolvedValue([
      { metode: 'TUNAI', nominal: 850_000, isVoid: false },
    ])
    mockPrisma.expense.findMany.mockResolvedValue([])

    // Unlocked view exposes legacy stored numbers without recomputing from live rows
    mockIsFinancialUnlocked.mockResolvedValue(true)
    const unlockedRes = await getTutupHari(
      new NextRequest('http://localhost/api/tutup-hari?tanggal=2026-10-20')
    )
    const unlockedJson = await unlockedRes.json()
    expect(unlockedJson.preview.uangMasuk).toBe(850_000)
    expect(unlockedJson.preview.labaKas).toBe(750_000)
    expect(unlockedJson.preview.kasDiharapkan).toBe(500_000)
    expect(unlockedJson.preview.selisihKas).toBe(-5_000)
    expect(unlockedJson.preview.dailyClose.calcVersion).toBe('LEGACY_UTC_V1')

    // Legacy method lookup stays within legacy UTC bounds
    const methodQuery = mockPrisma.payment.findMany.mock.calls[0]?.[0]
    expect(methodQuery.where.tanggal.gte.toISOString()).toBe('2026-10-20T00:00:00.000Z')
    expect(methodQuery.where.tanggal.lte.toISOString()).toBe('2026-10-20T23:59:59.999Z')

    // Laporan GET on closed LEGACY_UTC_V1 row also uses stored values verbatim
    const laporanRes = await getLaporan(
      new NextRequest('http://localhost/api/laporan?tanggal=2026-10-20&bulan=2026-10')
    )
    const laporanJson = await laporanRes.json()
    expect(laporanJson.dailyFlash.uangMasuk).toBe(850_000)
    expect(laporanJson.dailyFlash.labaKas).toBe(750_000)

    // Locked GET /api/tutup-hari enforces blind count (hides kasDiharapkan, selisihKas, and expected cash details)
    mockIsFinancialUnlocked.mockResolvedValue(false)
    const lockedRes = await getTutupHari(
      new NextRequest('http://localhost/api/tutup-hari?tanggal=2026-10-20')
    )
    const lockedJson = await lockedRes.json()
    expect(lockedJson.preview.kasDiharapkan).toBeUndefined()
    expect(lockedJson.preview.selisihKas).toBeUndefined()
    expect(lockedJson.preview.kasAktual).toBeUndefined()
    expect(lockedJson.preview.dailyClose?.kasDiharapkan).toBeUndefined()
    expect(lockedJson.preview.dailyClose?.selisihKas).toBeUndefined()
    expect(lockedJson.preview.dailyClose?.status).toBe('CLOSED')
  })

  it('does not replace missing legacy expected cash with zero during an adjustment', async () => {
    mockPrisma.property.findFirst.mockResolvedValue({
      cutOffHariBisnis: '00:00',
      setoranRumusMode: 'TUNAI_MIN_TUNAI_EXPENSE',
      kasAwalSetoran: 0,
    })
    mockPrisma.dailyClose.findUnique.mockResolvedValue({
      id: 'dc-legacy-null',
      status: 'CLOSED',
      calcVersion: 'LEGACY_UTC_V1',
      kasDiharapkan: null,
      kasFisikHitung: null,
      selisihKas: null,
      catatanSetoran: null,
    })

    const res = await postTutupHari(
      new NextRequest('http://localhost/api/tutup-hari', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'ADJUST_SETORAN',
          tanggal: '2026-10-20',
          kasAktual: 500_000,
        }),
      })
    )

    expect(res.status).toBe(409)
    expect(mockPrisma.dailyClose.update).not.toHaveBeenCalled()
  })

  it('hides ADR, RevPAR, and accrual profit from locked report responses', async () => {
    mockIsFinancialUnlocked.mockResolvedValue(false)
    const res = await getLaporan(
      new NextRequest('http://localhost/api/laporan')
    )
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.dailyFlash.adr).toBeUndefined()
    expect(json.dailyFlash.revpar).toBeUndefined()
    expect(json.dailyFlash.labaOperasional).toBeUndefined()
    expect(json.dailyFlash.labaKas).toBeUndefined()
    expect(json.mtd).toBeUndefined()
  })
})
