import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  unlocked: false,
  csrfError: null as Response | null,
  roomRows: [] as Array<Record<string, unknown>>,
  tariffRows: [] as Array<Record<string, unknown>>,
  folioCharges: [] as Array<Record<string, unknown>>,
  authorizeApi: vi.fn(),
  assignBookNumber: vi.fn(),
  prisma: {
    guest: { findUnique: vi.fn(), create: vi.fn() },
    property: { findFirst: vi.fn() },
    room: { findMany: vi.fn() },
    roomTypeTariff: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
  tx: {
    guest: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    auditLog: { create: vi.fn() },
    property: { findFirst: vi.fn() },
    kunjungan: { create: vi.fn() },
    room: { findMany: vi.fn(), update: vi.fn() },
    roomTypeTariff: { findMany: vi.fn() },
    reservation: { findFirst: vi.fn(), create: vi.fn() },
    taxConfig: { findFirst: vi.fn() },
    folio: { create: vi.fn(), update: vi.fn() },
    folioCharge: { create: vi.fn(), aggregate: vi.fn() },
    payment: { aggregate: vi.fn() },
  },
}))

vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }))
vi.mock('@/lib/api-utils', () => ({
  authorizeApi: mocks.authorizeApi,
  handleApiError: vi.fn(async (error: unknown) =>
    Response.json({ error: error instanceof Error ? error.message : 'internal error' }, { status: 500 })
  ),
}))
vi.mock('@/lib/csrf', () => ({ requireSameOrigin: vi.fn(() => mocks.csrfError) }))
vi.mock('@/lib/crypto', () => ({
  encryptText: vi.fn((value: string) => `encrypted:${value}`),
  decryptText: vi.fn((value: string) => value.replace(/^encrypted:/, '')),
}))
vi.mock('@/lib/financial-unlock', () => ({
  FINANCIAL_UNLOCK_COOKIE: 'financial-unlock-token',
  isFinancialUnlocked: vi.fn(async () => mocks.unlocked),
}))
vi.mock('@/lib/sequence-number', () => ({
  assignVisitBukuTamuNumberInTransaction: mocks.assignBookNumber,
}))

import { POST } from '../../app/api/reservasi/route'
import { PUT } from '../../app/api/reservasi/[id]/route'
import { GET as previewGET } from '../../app/api/reservasi/preview/route'

const guest = {
  id: 'guest-1',
  nama: 'Tamu Uji',
  alamat: 'Jl. Uji',
  nomorIdentitas: null,
  telepon: '08123456789',
  kewarganegaraan: 'Indonesia',
  tamuLangganan: false,
  jenisIdentitas: 'KTP',
  email: null,
  flagVip: false,
  flagBlacklist: false,
}
const roomEconomi = {
  id: 'room-15',
  nomor: '15',
  roomTypeId: 'type-ekonomi',
  aktif: true,
  status: 'TERSEDIA',
  roomType: { id: 'type-ekonomi', nama: 'Ekonomi' },
}
const economyTariff = {
  id: 'tariff-ekonomi',
  roomTypeId: 'type-ekonomi',
  tarifDasar: 80000,
  tarifLebih2Tamu: 110000,
  berlakuSejak: new Date('2000-01-01T00:00:00+07:00'),
}
const property = {
  over2RateMode: 'REPLACEMENT',
  childrenCountTowardOver2: true,
  bukuTamuResetPeriod: 'YEARLY',
  bukuTamuStartingNumber: 1,
}

function request(path: string, method: string, body: Record<string, unknown>) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { origin: 'http://localhost', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

function reservationBody(extra: Record<string, unknown> = {}) {
  return {
    guestId: 'guest-1',
    roomIds: ['room-15'],
    tanggalCheckIn: '2026-12-05',
    tanggalCheckOut: '2026-12-07',
    jumlahDewasa: 2,
    jumlahAnak: 0,
    ...extra,
  }
}

function newGuestBody(extra: Record<string, unknown> = {}) {
  return reservationBody({
    guestId: null,
    guestData: {
      nama: 'Tamu Baru',
      alamat: 'Jl. Baru',
      telepon: '08123456789',
      kewarganegaraan: 'Indonesia',
      jenisIdentitas: 'KTP',
      nomorIdentitas: '1234567890',
      tamuLangganan: false,
    },
    ...extra,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.unlocked = false
  mocks.csrfError = null
  mocks.folioCharges = []
  mocks.roomRows = [{ ...roomEconomi, roomType: { ...roomEconomi.roomType } }]
  mocks.tariffRows = [economyTariff]

  mocks.authorizeApi.mockResolvedValue({ user: { id: 'user-1' }, error: null })
  mocks.assignBookNumber.mockResolvedValue({
    nomorBukuTamu: 7,
    bukuTamuPeriode: '2026',
    isManualOverride: false,
  })

  mocks.prisma.guest.findUnique.mockResolvedValue(guest)
  mocks.prisma.guest.create.mockResolvedValue(guest)
  mocks.prisma.property.findFirst.mockResolvedValue(property)
  mocks.prisma.room.findMany.mockImplementation(async () => mocks.roomRows)
  mocks.prisma.roomTypeTariff.findMany.mockImplementation(async () => mocks.tariffRows)

  mocks.tx.property.findFirst.mockResolvedValue(property)
  mocks.tx.guest.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    where.id === guest.id ? guest : null
  )
  mocks.tx.guest.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...guest,
    ...data,
    id: 'guest-new',
  }))
  mocks.tx.guest.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...guest,
    ...data,
  }))
  mocks.tx.auditLog.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'audit-1',
    ...data,
  }))
  mocks.tx.kunjungan.create.mockResolvedValue({ id: 'visit-1' })
  mocks.tx.room.findMany.mockImplementation(async () => mocks.roomRows)
  mocks.tx.roomTypeTariff.findMany.mockImplementation(async () => mocks.tariffRows)
  mocks.tx.room.update.mockResolvedValue({})
  mocks.tx.reservation.findFirst.mockResolvedValue(null)
  mocks.tx.reservation.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: `reservation-${String(data.roomId)}`,
    kodeBooking: 'RES-TEST',
    ...data,
  }))
  mocks.tx.taxConfig.findFirst.mockResolvedValue(null)
  mocks.tx.folio.create.mockResolvedValue({
    id: 'folio-1',
    nomorFolio: 'FOL-TEST',
    reservationId: 'reservation-room-15',
    status: 'OPEN',
    totalCharge: 0,
    totalPayment: 0,
    balance: 0,
  })
  mocks.tx.folio.update.mockImplementation(
    async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({
      id: where.id,
      ...data,
    })
  )
  mocks.tx.folioCharge.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => {
      const charge = { id: `charge-${mocks.folioCharges.length + 1}`, ...data }
      mocks.folioCharges.push(charge)
      return charge
    }
  )
  mocks.tx.folioCharge.aggregate.mockImplementation(
    async ({ where }: { where: { folioId: string } }) => ({
      _sum: {
        total: mocks.folioCharges
          .filter((charge) => charge.folioId === where.folioId)
          .reduce((sum, charge) => sum + Number(charge.total), 0),
      },
    })
  )
  mocks.tx.payment.aggregate.mockResolvedValue({ _sum: { nominal: 0 } })
  mocks.prisma.$transaction.mockImplementation(
    async (operation: (tx: typeof mocks.tx) => Promise<unknown>) => operation(mocks.tx)
  )
})

describe('reservation pricing API hotfix', () => {
  it('uses the server preview total and saves without a RatePlan', async () => {
    const previewResponse = await previewGET(
      new NextRequest(
        'http://localhost/api/reservasi/preview?roomId=room-15&checkIn=2026-12-05&checkOut=2026-12-07&adults=2&children=0&discount=0'
      )
    )
    const preview = await previewResponse.json()
    const saveResponse = await POST(
      request('/api/reservasi', 'POST', reservationBody({ ratePlanId: 'ignored-plan-id' }))
    )
    const saved = await saveResponse.json()

    expect(preview.total).toBe(160000)
    expect(saved.reservation.totalKeseluruhan).toBe(preview.total)
    expect(saved.reservation.ratePlanId).toBeNull()
    expect(mocks.tx.reservation.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ratePlanId: null }) })
    )
  })

  describe('inline guest check-in flow', () => {
    it('creates an unsaved guest with encrypted identity and a linked visit in one transaction', async () => {
      const response = await POST(
        request('/api/reservasi', 'POST', newGuestBody())
      )
      const data = await response.json()

      expect(response.status).toBe(201)
      expect(mocks.prisma.$transaction).toHaveBeenCalledTimes(1)
      expect(mocks.tx.guest.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          nama: 'Tamu Baru',
          alamat: 'Jl. Baru',
          kewarganegaraan: 'Indonesia',
          nomorIdentitas: 'encrypted:1234567890',
          tamuLangganan: false,
        }),
      })
      expect(mocks.tx.kunjungan.create).toHaveBeenCalledWith({
        data: { guestId: 'guest-new', createdById: 'user-1' },
      })
      expect(mocks.assignBookNumber).toHaveBeenCalledTimes(1)
      expect(data.kunjungan).toMatchObject({ nomorBukuTamu: 7, bukuTamuPeriode: '2026' })
      expect(JSON.stringify(data)).not.toContain('nomorIdentitas')
      expect(JSON.stringify(data)).not.toContain('1234567890')
    })

    it('links a saved guest, persists an edited address, and audits that edit transactionally', async () => {
      const response = await POST(
        request('/api/reservasi', 'POST', reservationBody({ guestAlamat: 'Jl. Alamat Baru' }))
      )

      expect(response.status).toBe(201)
      expect(mocks.tx.guest.update).toHaveBeenCalledWith({
        where: { id: 'guest-1' },
        data: { alamat: 'Jl. Alamat Baru' },
      })
      expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            entitas: 'Guest',
            entitasId: 'guest-1',
            dataBefore: JSON.stringify({ alamat: 'Jl. Uji' }),
            dataAfter: JSON.stringify({ alamat: 'Jl. Alamat Baru' }),
          }),
        })
      )
    })

    it('rejects a missing address before opening a transaction', async () => {
      const response = await POST(
        request('/api/reservasi', 'POST', newGuestBody({
          guestData: { nama: 'Tamu Baru', alamat: '' },
        }))
      )

      expect(response.status).toBe(400)
      expect((await response.json()).error).toContain('Alamat tamu wajib diisi')
      expect(mocks.prisma.$transaction).not.toHaveBeenCalled()
    })

    it('rolls guest and audit writes back when reservation creation fails', async () => {
      mocks.tx.reservation.create.mockRejectedValueOnce(new Error('reservation creation failed'))

      const response = await POST(
        request('/api/reservasi', 'POST', newGuestBody())
      )

      expect(response.status).toBe(500)
      expect(mocks.prisma.$transaction).toHaveBeenCalledTimes(1)
      expect(mocks.tx.guest.create).toHaveBeenCalledTimes(1)
      expect(mocks.tx.auditLog.create).toHaveBeenCalled()
      expect(mocks.prisma.guest.create).not.toHaveBeenCalled()
    })

    it('rejects a failed CSRF check before starting writes', async () => {
      mocks.csrfError = Response.json({ error: 'CSRF ditolak' }, { status: 403 })

      const response = await POST(
        request('/api/reservasi', 'POST', newGuestBody())
      )

      expect(response.status).toBe(403)
      expect(mocks.prisma.$transaction).not.toHaveBeenCalled()
    })
  })

  it('enforces the discount threshold and records a discounted reservation audit entry', async () => {
    const allowed = await POST(
      request('/api/reservasi', 'POST', reservationBody({
        diskonNominal: 32000,
        alasanDiskon: 'Promo',
      }))
    )
    expect(allowed.status).toBe(201)
    expect((await allowed.json()).reservation.totalKeseluruhan).toBe(128000)

    const denied = await POST(
      request('/api/reservasi', 'POST', reservationBody({
        diskonNominal: 32001,
        alasanDiskon: 'Promo',
      }))
    )
    expect(denied.status).toBe(403)
    expect((await denied.json()).error).toBe('Potongan di atas 20% perlu Kunci Keuangan')

    mocks.unlocked = true
    const approved = await POST(
      request('/api/reservasi', 'POST', reservationBody({
        diskonNominal: 32001,
        alasanDiskon: 'Promo',
      }))
    )
    const saved = await approved.json()
    expect(approved.status).toBe(201)
    expect(saved.reservation.totalKeseluruhan).toBe(127999)
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          entitas: 'ReservationDiscount',
          entitasId: 'reservation-room-15',
          dataAfter: expect.stringContaining('"amount":32001'),
        }),
      })
    )
  })

  it('splits a multi-room discount with the remainder on the anchor room', async () => {
    mocks.unlocked = true
    mocks.roomRows = [
      { ...roomEconomi, id: 'room-17', nomor: '17' },
      roomEconomi,
    ]
    const response = await POST(
      request(
        '/api/reservasi',
        'POST',
        reservationBody({
          roomIds: ['room-17', 'room-15'],
          tanggalCheckOut: '2026-12-06',
          diskonNominal: 32001,
          alasanDiskon: 'Promo',
        })
      )
    )
    const result = await response.json()

    expect(response.status).toBe(201)
    expect(result.reservations.map((item: { roomId: string; diskonNominal: number; totalKeseluruhan: number }) => ({
      roomId: item.roomId,
      diskonNominal: item.diskonNominal,
      totalKeseluruhan: item.totalKeseluruhan,
    }))).toEqual([
      { roomId: 'room-15', diskonNominal: 16001, totalKeseluruhan: 63999 },
      { roomId: 'room-17', diskonNominal: 16000, totalKeseluruhan: 64000 },
    ])
  })

  it('keeps the first-night folio due net of discount without adding an adjustment charge', async () => {
    const response = await POST(
      request('/api/reservasi', 'POST', reservationBody({
        walkIn: true,
        diskonNominal: 32000,
        alasanDiskon: 'Promo',
      }))
    )
    const result = await response.json()

    expect(response.status).toBe(201)
    expect(result.folio.balance).toBe(64000)
    expect(mocks.folioCharges).toHaveLength(1)
    expect(mocks.folioCharges[0]).toMatchObject({
      kategori: 'KAMAR',
      nominal: 64000,
      total: 64000,
    })
  })

  it('returns a clear preview error when a room type has no tariff row', async () => {
    mocks.tariffRows = []
    const response = await previewGET(
      new NextRequest(
        'http://localhost/api/reservasi/preview?roomId=room-15&checkIn=2026-12-05&checkOut=2026-12-06&adults=2&children=0'
      )
    )
    const data = await response.json()
    expect(response.status).toBe(400)
    expect(data.error).toContain('Tarif kamar 15 (Ekonomi) belum tersedia')
  })

  it('rejects negative discounts, missing reasons, excess discounts, and tariff overrides', async () => {
    const cases = [
      { diskonNominal: -1, alasanDiskon: 'Promo' },
      { diskonNominal: 1 },
      { diskonNominal: 160001, alasanDiskon: 'Promo' },
    ]
    for (const values of cases) {
      const response = await POST(
        request('/api/reservasi', 'POST', reservationBody(values))
      )
      expect(response.status).toBe(400)
    }

    const postOverride = await POST(
      request('/api/reservasi', 'POST', reservationBody({ tarifPerMalam: 80000 }))
    )
    expect(postOverride.status).toBe(400)
    const putOverride = await PUT(
      request('/api/reservasi/reservation-1', 'PUT', {
        action: 'CHECK_IN',
        tarifPerMalam: 80000,
      }),
      { params: Promise.resolve({ id: 'reservation-1' }) }
    )
    expect(putOverride.status).toBe(400)
  })
})
