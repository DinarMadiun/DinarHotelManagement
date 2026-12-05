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
    property: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    taxConfig: { findFirst: vi.fn(), findMany: vi.fn() },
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
vi.mock('@/lib/audit', () => ({
  createAuditLog: mockCreateAuditLog,
}))
vi.mock('@/lib/csrf', () => ({
  requireSameOrigin: mockRequireSameOrigin,
}))

import { DEFAULT_PROPERTY_NAME, resolvePropertyName } from '@/lib/property-branding'
import { projectVisitReceipt } from '@/lib/financial-fields'
import { GET as getProperti, PUT as putProperti } from '@/app/api/properti/route'

describe('Handover Items 3 & 4: Property branding, /api/properti settings & validation, and receipt signer', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRequireSameOrigin.mockReturnValue(null)
    mockAuthorizeApi.mockResolvedValue({
      user: { id: 'user-owner', role: 'OWNER', nama: 'Owner' },
    })
    mockIsFinancialUnlocked.mockResolvedValue(true)
  })

  it('resolves property display name with Hotel Din.Ar fallback', () => {
    expect(DEFAULT_PROPERTY_NAME).toBe('Hotel Din.Ar')
    expect(resolvePropertyName(null)).toBe('Hotel Din.Ar')
    expect(resolvePropertyName('   ')).toBe('Hotel Din.Ar')
    expect(resolvePropertyName('Hotel Mawar')).toBe('Hotel Mawar')
  })

  it('requires unlocked Kunci Keuangan on PUT /api/properti (403 when locked)', async () => {
    mockIsFinancialUnlocked.mockResolvedValue(false)
    const req = new NextRequest('http://localhost/api/properti', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nama: 'Hotel Din.Ar' }),
    })
    const res = await putProperti(req)
    expect(res.status).toBe(403)
  })

  it('returns actual saved lateCheckOutPct on GET /api/properti (both locked & unlocked)', async () => {
    mockPrisma.property.findFirst.mockResolvedValue({
      id: 'prop-1',
      nama: 'Hotel Din.Ar',
      alamat: 'Jl. Merdeka 1',
      telepon: '0351-123456',
      jamCheckIn: '14:00',
      jamCheckOut: '12:00',
      lateCheckOutPct: 15,
      rekeningTransfer: 'BCA 123',
      namaPenandatangan: 'Ibu Rina',
    })
    mockPrisma.taxConfig.findFirst.mockResolvedValue(null)
    mockPrisma.taxConfig.findMany.mockResolvedValue([])

    mockIsFinancialUnlocked.mockResolvedValue(false)
    const lockedRes = await getProperti(new NextRequest('http://localhost/api/properti'))
    expect(lockedRes.status).toBe(200)
    const lockedJson = await lockedRes.json()
    expect(lockedJson.property).toEqual({
      nama: 'Hotel Din.Ar',
      alamat: 'Jl. Merdeka 1',
      telepon: '0351-123456',
      jamCheckIn: '14:00',
      jamCheckOut: '12:00',
      lateCheckOutPct: 15,
    })
  })

  it.each([
    [{ setoranRumusMode: 'INVALID_MODE' }, 'setoran'],
    [{ kasAwalSetoran: -1 }, 'Kas awal'],
    [{ kasAwalSetoran: 10.5 }, 'Kas awal'],
    [{ bukuTamuZeroPad: -1 }, 'Zero padding'],
    [{ bukuTamuZeroPad: 13 }, 'Zero padding'],
    [{ bukuTamuResetPeriod: 'WEEKLY' }, 'YEARLY, MONTHLY, atau NEVER'],
    [{ bukuTamuStartingNumber: 0 }, '>= 1'],
    [{ lateCheckOutPct: 150 }, '0 dan 100'],
    [{ jamCheckIn: '25:99' }, 'HH:mm'],
  ])(
    'rejects invalid property settings payload %o with 400',
    async (badPayload, expectedMsg) => {
      const req = new NextRequest('http://localhost/api/properti', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(badPayload),
      })
      const res = await putProperti(req)
      expect(res.status).toBe(400)
      const json = await res.json()
      expect(json.error).toContain(expectedMsg)
      expect(mockPrisma.property.update).not.toHaveBeenCalled()
    }
  )

  it('saves all handover /properti settings and records AuditLog when unlocked', async () => {
    const existingProp = {
      id: 'prop-1',
      nama: 'Hotel Lama',
      alamat: null,
      kota: null,
      provinsi: null,
      zonaWaktu: 'Asia/Jakarta',
      jamCheckIn: '14:00',
      jamCheckOut: '12:00',
      cutOffHariBisnis: '00:00',
      telepon: null,
      email: null,
      rekeningTransfer: null,
      namaPenandatangan: null,
      lateCheckOutPct: 10,
      setoranRumusMode: 'TUNAI_MIN_TUNAI_EXPENSE',
      kasAwalSetoran: 0,
      bukuTamuPrefix: '',
      bukuTamuZeroPad: 0,
      bukuTamuResetPeriod: 'YEARLY',
      bukuTamuStartingNumber: 1,
    }
    mockPrisma.property.findFirst.mockResolvedValue(existingProp)
    mockPrisma.property.update.mockImplementation(async ({ data }) => ({
      ...existingProp,
      ...data,
    }))

    const req = new NextRequest('http://localhost/api/properti', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        nama: 'Hotel Din.Ar Madiun',
        alamat: 'Jl. Pahlawan No. 10',
        telepon: '0351-555000',
        jamCheckIn: '13:30',
        jamCheckOut: '12:00',
        lateCheckOutPct: 15,
        rekeningTransfer: 'BRI 0011223344 a.n. Hotel Din.Ar',
        namaPenandatangan: 'Pak Hendra',
        setoranRumusMode: 'TUNAI_MIN_CASH_AND_PETTY_EXPENSE',
        kasAwalSetoran: 250000,
        bukuTamuPrefix: 'BT-',
        bukuTamuZeroPad: 4,
        bukuTamuResetPeriod: 'MONTHLY',
        bukuTamuStartingNumber: 100,
      }),
    })

    const res = await putProperti(req)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.property).toMatchObject({
      nama: 'Hotel Din.Ar Madiun',
      rekeningTransfer: 'BRI 0011223344 a.n. Hotel Din.Ar',
      namaPenandatangan: 'Pak Hendra',
      setoranRumusMode: 'TUNAI_MIN_CASH_AND_PETTY_EXPENSE',
      kasAwalSetoran: 250000,
      bukuTamuPrefix: 'BT-',
      bukuTamuZeroPad: 4,
      bukuTamuResetPeriod: 'MONTHLY',
      bukuTamuStartingNumber: 100,
      lateCheckOutPct: 15,
    })
    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        aksi: 'UPDATE',
        entitas: 'Property',
        entitasId: 'prop-1',
      })
    )
  })

  it('includes namaPenandatangan in projectVisitReceipt while still stripping rekeningTransfer', () => {
    const projected = projectVisitReceipt({
      property: {
        nama: 'Hotel Din.Ar',
        alamat: 'Madiun',
        telepon: '0351-555000',
        jamCheckIn: '14:00',
        jamCheckOut: '12:00',
        lateCheckOutPct: 10,
        namaPenandatangan: 'Pak Hendra',
        rekeningTransfer: 'SECRET',
      },
      guest: { id: 'g-1', nama: 'Tamu' },
      kunjungan: { id: 'k-1', nomorBukuTamu: 5 },
      reservations: [],
    })
    expect(projected.property).toEqual({
      nama: 'Hotel Din.Ar',
      alamat: 'Madiun',
      telepon: '0351-555000',
      jamCheckIn: '14:00',
      jamCheckOut: '12:00',
      lateCheckOutPct: 10,
      namaPenandatangan: 'Pak Hendra',
    })
  })
})
