import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({
  authorizeApi: vi.fn(),
  csrfError: null as Response | null,
  counts: { active: 0, reservations: 0, visits: 0 },
  existing: null as Record<string, unknown> | null,
  prisma: { $transaction: vi.fn(), guest: { findMany: vi.fn(), findFirst: vi.fn() } },
  tx: {
    guest: { findFirst: vi.fn(), delete: vi.fn(), update: vi.fn() },
    reservation: { count: vi.fn() },
    kunjungan: { count: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}))

vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }))
vi.mock('@/lib/api-utils', () => ({
  authorizeApi: mocks.authorizeApi,
  handleApiError: (error: unknown) =>
    NextResponse.json({ error: error instanceof Error ? error.message : 'internal error' }, { status: 500 }),
}))
vi.mock('@/lib/csrf', () => ({ requireSameOrigin: vi.fn(() => mocks.csrfError) }))
vi.mock('@/lib/financial-unlock', () => ({
  FINANCIAL_UNLOCK_COOKIE: 'financial-unlock-token',
  isFinancialUnlocked: vi.fn(async () => false),
}))
vi.mock('@/lib/crypto', () => ({
  encryptText: vi.fn((value: string) => `enc:${value}`),
  decryptText: vi.fn((value: string) => {
    if (value === 'corrupt') throw new Error('bad ciphertext')
    return value.replace(/^enc:/, '')
  }),
}))

import { DELETE, GET as getGuest } from '../../app/api/tamu/[id]/route'
import { GET as listGuests } from '../../app/api/tamu/route'
import { GET as searchGuests } from '../../app/api/tamu/search/route'

function guestRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'guest-1',
    nama: 'Budi Santoso',
    telepon: '08123456789',
    email: null,
    jenisIdentitas: 'KTP',
    nomorIdentitas: 'enc:3519012345678901',
    kewarganegaraan: 'WNI',
    tamuLangganan: true,
    kotaAsal: 'Madiun',
    alamat: 'Jl. Pahlawan 10',
    flagVip: false,
    flagBlacklist: false,
    catatan: null,
    persetujuanPrivasi: true,
    deletedAt: null,
    _count: { reservations: 0 },
    ...overrides,
  }
}

function deleteRequest() {
  return new NextRequest('http://localhost/api/tamu/guest-1', {
    method: 'DELETE',
    headers: { origin: 'http://localhost' },
  })
}

const context = { params: Promise.resolve({ id: 'guest-1' }) }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.csrfError = null
  mocks.counts = { active: 0, reservations: 0, visits: 0 }
  mocks.existing = guestRow()
  mocks.authorizeApi.mockResolvedValue({ user: { id: 'user-1' }, error: null })
  mocks.prisma.$transaction.mockImplementation(
    async (operation: (tx: typeof mocks.tx) => Promise<unknown>) => operation(mocks.tx)
  )
  mocks.tx.guest.findFirst.mockImplementation(async () => mocks.existing)
  mocks.tx.reservation.count.mockImplementation(
    async ({ where }: { where: { status?: unknown } }) =>
      where.status ? mocks.counts.active : mocks.counts.reservations
  )
  mocks.tx.kunjungan.count.mockImplementation(async () => mocks.counts.visits)
  mocks.tx.guest.delete.mockResolvedValue({})
  mocks.tx.guest.update.mockResolvedValue({})
  mocks.tx.auditLog.create.mockResolvedValue({ id: 'audit-1' })
})

describe('DELETE /api/tamu/[id]', () => {
  it('hard-deletes a guest with no reservation and no visit, with a masked audit trail', async () => {
    const response = await DELETE(deleteRequest(), context)
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data).toEqual({ success: true, mode: 'HARD' })
    expect(mocks.tx.guest.findFirst).toHaveBeenCalledWith({
      where: { id: 'guest-1', deletedAt: null },
    })
    expect(mocks.tx.guest.delete).toHaveBeenCalledWith({ where: { id: 'guest-1' } })
    expect(mocks.tx.guest.update).not.toHaveBeenCalled()

    const audit = mocks.tx.auditLog.create.mock.calls[0][0].data
    expect(audit).toMatchObject({ aksi: 'DELETE', entitas: 'Guest', entitasId: 'guest-1' })
    expect(audit.dataBefore).toContain('****8901')
    expect(audit.dataBefore).not.toContain('3519012345678901')
  })

  it('soft-deletes a guest with stay history so reservations, folios, and reports keep the relation', async () => {
    mocks.counts = { active: 0, reservations: 2, visits: 1 }

    const response = await DELETE(deleteRequest(), context)
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data).toEqual({ success: true, mode: 'SOFT' })
    expect(mocks.tx.guest.delete).not.toHaveBeenCalled()
    expect(mocks.tx.guest.update).toHaveBeenCalledWith({
      where: { id: 'guest-1' },
      data: { deletedAt: expect.any(Date), tamuLangganan: false },
    })
    const audit = mocks.tx.auditLog.create.mock.calls[0][0].data
    expect(audit.dataAfter).toContain('SOFT_DELETE')
  })

  it('soft-deletes when only a visit exists without a reservation row', async () => {
    mocks.counts = { active: 0, reservations: 0, visits: 1 }

    const response = await DELETE(deleteRequest(), context)
    expect((await response.json()).mode).toBe('SOFT')
    expect(mocks.tx.guest.delete).not.toHaveBeenCalled()
  })

  it('refuses to delete a guest with an active stay', async () => {
    mocks.counts = { active: 1, reservations: 1, visits: 1 }

    const response = await DELETE(deleteRequest(), context)

    expect(response.status).toBe(409)
    expect(mocks.tx.reservation.count).toHaveBeenCalledWith({
      where: { guestId: 'guest-1', status: { in: ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN'] } },
    })
    expect(mocks.tx.guest.delete).not.toHaveBeenCalled()
    expect(mocks.tx.guest.update).not.toHaveBeenCalled()
    expect(mocks.tx.auditLog.create).not.toHaveBeenCalled()
  })

  it('returns 404 for a missing or already soft-deleted guest', async () => {
    mocks.existing = null

    const response = await DELETE(deleteRequest(), context)

    expect(response.status).toBe(404)
    expect(mocks.tx.auditLog.create).not.toHaveBeenCalled()
  })

  it('rejects cross-origin and unauthorized requests before touching the database', async () => {
    mocks.csrfError = NextResponse.json({ error: 'Permintaan ditolak.' }, { status: 403 })
    expect((await DELETE(deleteRequest(), context)).status).toBe(403)

    mocks.csrfError = null
    mocks.authorizeApi.mockResolvedValueOnce({
      user: null,
      error: NextResponse.json({ error: 'denied' }, { status: 401 }),
    })
    expect((await DELETE(deleteRequest(), context)).status).toBe(401)
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled()
  })
})

describe('guest identity number visibility and KTP search', () => {
  it('returns the full decrypted identity number on guest detail and hides soft-deleted guests', async () => {
    mocks.prisma.guest.findFirst.mockResolvedValue({ ...guestRow(), reservations: [] })

    const response = await getGuest(new NextRequest('http://localhost/api/tamu/guest-1'), context)
    const data = await response.json()

    expect(data.guest.nomorIdentitas).toBe('3519012345678901')
    expect(mocks.prisma.guest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'guest-1', deletedAt: null } })
    )
  })

  it('lists only active guests and matches a partial KTP number in Data Tamu', async () => {
    mocks.prisma.guest.findMany.mockResolvedValue([
      guestRow(),
      guestRow({ id: 'guest-2', nama: 'Siti', telepon: '0899', nomorIdentitas: 'enc:3201999988887777' }),
      guestRow({ id: 'guest-3', nama: 'Rusak', telepon: '0877', nomorIdentitas: 'corrupt' }),
    ])

    const response = await listGuests(new NextRequest('http://localhost/api/tamu?q=3519%200123'))
    const data = await response.json()

    expect(mocks.prisma.guest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { deletedAt: null } })
    )
    expect(data.guests.map((guest: { id: string }) => guest.id)).toEqual(['guest-1'])
    expect(data.guests[0].nomorIdentitas).toBe('3519012345678901')
  })

  it('still matches name, phone, and address case-insensitively in Data Tamu', async () => {
    mocks.prisma.guest.findMany.mockResolvedValue([guestRow()])

    for (const q of ['budi', '0812345', 'pahlawan']) {
      const response = await listGuests(new NextRequest(`http://localhost/api/tamu?q=${q}`))
      const data = await response.json()
      expect(data.guests).toHaveLength(1)
    }
  })

  it('finds a returning guest by KTP digits in the reservation search without leaking the number', async () => {
    mocks.prisma.guest.findMany
      .mockResolvedValueOnce([]) // name / phone match
      .mockResolvedValueOnce([
        { id: 'guest-1', nama: 'Budi Santoso', telepon: '08123456789', nomorIdentitas: 'enc:3519012345678901', reservations: [] },
        { id: 'guest-2', nama: 'Siti', telepon: '0899', nomorIdentitas: 'enc:3201999988887777', reservations: [] },
      ])
    mocks.prisma.guest.findFirst.mockResolvedValue(null)

    const response = await searchGuests(new NextRequest('http://localhost/api/tamu/search?q=5678901'))
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.guests).toEqual([
      { id: 'guest-1', nama: 'Budi Santoso', telepon: '••••••••789', lastStay: null },
    ])
    expect(mocks.prisma.guest.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tamuLangganan: true, deletedAt: null }),
      })
    )
    expect(JSON.stringify(data)).not.toContain('3519012345678901')
  })

  it('does not scan identity numbers for short or non-numeric reservation searches', async () => {
    mocks.prisma.guest.findMany.mockResolvedValue([])
    mocks.prisma.guest.findFirst.mockResolvedValue(null)

    await searchGuests(new NextRequest('http://localhost/api/tamu/search?q=Budi'))
    await searchGuests(new NextRequest('http://localhost/api/tamu/search?q=351'))

    expect(mocks.prisma.guest.findMany).toHaveBeenCalledTimes(2)
  })
})
