import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockPrisma,
  mockAuthorizeApi,
  mockIsFinancialUnlocked,
  mockCreateAuditLog,
  mockRequireSameOrigin,
  mockRecalculateFolio,
} = vi.hoisted(() => ({
  mockPrisma: {
    folio: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    reservation: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    payment: { create: vi.fn(), findMany: vi.fn() },
    folioCharge: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
    property: { findFirst: vi.fn() },
    room: { count: vi.fn() },
    expense: { findMany: vi.fn() },
    recurringExpense: { findMany: vi.fn() },
    dailyClose: { findFirst: vi.fn(), findUnique: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
  mockAuthorizeApi: vi.fn(),
  mockIsFinancialUnlocked: vi.fn(),
  mockCreateAuditLog: vi.fn(),
  mockRequireSameOrigin: vi.fn(),
  mockRecalculateFolio: vi.fn(),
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
vi.mock('@/lib/audit', () => ({
  createAuditLog: mockCreateAuditLog,
}))
vi.mock('@/lib/csrf', () => ({
  requireSameOrigin: mockRequireSameOrigin,
}))
vi.mock('@/lib/reservasi-folio', async () => {
  const actual = await vi.importActual<typeof import('../reservasi-folio')>(
    '@/lib/reservasi-folio'
  )
  return {
    ...actual,
    recalculateFolio: mockRecalculateFolio,
  }
})

import {
  ALLOWED_PAYMENT_METHODS,
  PAYMENT_METHOD_OPTIONS,
  formatPaymentMethodLabel,
  isAllowedPaymentMethod,
} from '@/lib/cash-basis'
import { computeDailyMetrics } from '@/lib/daily-metrics'
import { POST as postPayment } from '@/app/api/folio/[id]/payment/route'
import { PUT as putReservation } from '@/app/api/reservasi/[id]/route'

describe('Handover Item 1: payment method allowlist (TUNAI, TRANSFER, REDDOORZ) & daily cash reporting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequireSameOrigin.mockReturnValue(null)
    mockAuthorizeApi.mockResolvedValue({
      user: { id: 'user-staff', role: 'FRONT_DESK', nama: 'Front Desk' },
    })
    mockIsFinancialUnlocked.mockResolvedValue(false)
    mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockPrisma) => unknown) =>
      cb(mockPrisma)
    )
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('exposes only TUNAI, TRANSFER, REDDOORZ options with exact labels while keeping old labels readable', () => {
    expect(ALLOWED_PAYMENT_METHODS).toEqual(['TUNAI', 'TRANSFER', 'REDDOORZ'])
    expect(PAYMENT_METHOD_OPTIONS).toEqual([
      { value: 'TUNAI', label: 'Tunai' },
      { value: 'TRANSFER', label: 'Transfer' },
      { value: 'REDDOORZ', label: 'RedDoorz' },
    ])
    expect(isAllowedPaymentMethod('TUNAI')).toBe(true)
    expect(isAllowedPaymentMethod('TRANSFER')).toBe(true)
    expect(isAllowedPaymentMethod('REDDOORZ')).toBe(true)
    expect(isAllowedPaymentMethod('QRIS')).toBe(false)
    expect(isAllowedPaymentMethod('KARTU_DEBIT')).toBe(false)
    expect(isAllowedPaymentMethod('KARTU_KREDIT')).toBe(false)
    expect(isAllowedPaymentMethod('DIBAYAR_OTA')).toBe(false)
    expect(isAllowedPaymentMethod('DEPOSIT')).toBe(false)

    // Old rows remain human-readable
    expect(formatPaymentMethodLabel('QRIS')).toBe('QRIS')
    expect(formatPaymentMethodLabel('KARTU_DEBIT')).toBe('KARTU DEBIT')
    expect(formatPaymentMethodLabel('DIBAYAR_OTA')).toBe('DIBAYAR OTA')
  })

  it.each(['QRIS', 'KARTU_DEBIT', 'KARTU_KREDIT', 'DIBAYAR_OTA', 'DEPOSIT', 'CASH'])(
    'rejects disallowed NEW payment method %s on POST /api/folio/[id]/payment with HTTP 400',
    async (badMethod) => {
      const req = new NextRequest('http://localhost/api/folio/fol-1/payment', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          metode: badMethod,
          nominal: 150000,
        }),
      })

      const res = await postPayment(req, { params: Promise.resolve({ id: 'fol-1' }) })
      expect(res.status).toBe(400)
      const json = await res.json()
      expect(json.error).toMatch(/Tunai, Transfer, atau RedDoorz/i)
      expect(mockPrisma.payment.create).not.toHaveBeenCalled()
    }
  )

  it('rejects disallowed late check-out payment method (e.g. QRIS) on PUT /api/reservasi/[id]', async () => {
    vi.useFakeTimers()
    // 2026-10-28 13:30 WIB (after 12:00 noon WIB -> triggers late check-out charge flow)
    vi.setSystemTime(new Date('2026-10-28T06:30:00.000Z'))

    mockPrisma.reservation.findUnique.mockResolvedValue({
      id: 'res-1',
      kodeBooking: 'RSV-001',
      status: 'CHECKED_IN',
      tarifPerMalam: 160000,
      roomId: 'room-1',
      guestId: 'guest-1',
      tanggalCheckIn: new Date('2026-10-27T07:00:00.000Z'),
      tanggalCheckOut: new Date('2026-10-28T05:00:00.000Z'),
      jumlahMalam: 1,
      totalKeseluruhan: 160000,
      guest: { id: 'guest-1', nama: 'Tamu Uji', alamat: 'Madiun' },
      room: { id: 'room-1', nomor: '01' },
      folio: { id: 'fol-1' },
    })
    mockPrisma.folioCharge.findFirst.mockResolvedValue(null)

    const req = new NextRequest('http://localhost/api/reservasi/res-1', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'CHECK_OUT',
        lateCheckOutDecision: 'CHARGE',
        paymentMetode: 'QRIS',
      }),
    })

    const res = await putReservation(req, { params: Promise.resolve({ id: 'res-1' }) })
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.error).toMatch(/Tunai, Transfer, atau RedDoorz/i)
    expect(mockPrisma.payment.create).not.toHaveBeenCalled()
  })

  it('records a REDDOORZ payment via POST /api/folio/[id]/payment and includes it in daily cash by method', async () => {
    const recordedPayments: Array<{
      metode: string
      nominal: number
      isVoid: boolean
    }> = []

    mockPrisma.folio.findUnique.mockResolvedValue({
      id: 'fol-rd-1',
      status: 'OPEN',
      reservation: {
        kunjunganId: null,
        room: { nomor: '12' },
      },
    })
    mockPrisma.payment.create.mockImplementation(async ({ data }) => {
      const created = {
        id: 'pay-rd-1',
        folioId: data.folioId,
        paymentGroupId: null,
        tanggal: data.tanggal,
        metode: data.metode,
        nominal: data.nominal,
        keterangan: data.keterangan,
        nomorReferensi: data.nomorReferensi,
        isVoid: false,
      }
      recordedPayments.push({
        metode: created.metode,
        nominal: created.nominal,
        isVoid: false,
      })
      return created
    })
    mockRecalculateFolio.mockResolvedValue({
      id: 'fol-rd-1',
      status: 'OPEN',
      totalCharge: 180000,
      totalPayment: 180000,
      balance: 0,
    })

    const req = new NextRequest('http://localhost/api/folio/fol-rd-1/payment', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        metode: 'REDDOORZ',
        nominal: 180000,
        tanggal: '2026-10-28T08:00:00.000Z',
        nomorReferensi: 'RD-2026-001',
      }),
    })

    const res = await postPayment(req, { params: Promise.resolve({ id: 'fol-rd-1' }) })
    expect(res.status).toBe(201)
    expect(recordedPayments).toEqual([
      { metode: 'REDDOORZ', nominal: 180000, isVoid: false },
    ])

    // Now simulate computeDailyMetrics reading the day's payments & expenses
    mockPrisma.property.findFirst.mockResolvedValue({
      totalKamarAktif: 21,
      tarifDasarDefault: 150000,
      cutOffHariBisnis: '00:00',
      setoranRumusMode: 'TUNAI_MIN_TUNAI_EXPENSE',
      kasAwalSetoran: 0,
    })
    mockPrisma.room.count.mockResolvedValue(21)
    mockPrisma.reservation.findMany.mockResolvedValue([])
    mockPrisma.folioCharge.findMany.mockResolvedValue([])
    mockPrisma.payment.findMany.mockResolvedValue(recordedPayments)
    mockPrisma.expense.findMany.mockResolvedValue([])
    mockPrisma.recurringExpense.findMany.mockResolvedValue([])

    const metrics = await computeDailyMetrics('2026-10-28')
    expect(metrics.uangMasukByMethod).toEqual({ REDDOORZ: 180000 })
    expect(metrics.uangMasuk).toBe(180000)
  })
})
