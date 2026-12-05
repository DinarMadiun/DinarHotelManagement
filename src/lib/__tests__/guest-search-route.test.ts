import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({
  authorizeApi: vi.fn(),
  prisma: {
    guest: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  },
}))

vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }))
vi.mock('@/lib/api-utils', () => ({
  authorizeApi: mocks.authorizeApi,
  handleApiError: (error: unknown) =>
    NextResponse.json({ error: error instanceof Error ? error.message : 'internal error' }, { status: 500 }),
}))

import { GET } from '../../app/api/tamu/search/route'

function request(query: string) {
  return new NextRequest(`http://localhost/api/tamu/search${query ? `?${query}` : ''}`)
}

function guest(id: string, phone: string) {
  return {
    id,
    nama: `Tamu ${id}`,
    telepon: phone,
    reservations: [{ tanggalCheckIn: new Date('2026-10-27T17:00:00.000Z') }],
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.authorizeApi.mockResolvedValue({ user: { id: 'user-1' }, error: null })
  mocks.prisma.guest.findMany.mockResolvedValue([])
  mocks.prisma.guest.findFirst.mockResolvedValue(null)
})

describe('saved guest search route', () => {
  it('requires an authenticated reservation writer', async () => {
    for (const status of [401, 403]) {
      mocks.authorizeApi.mockResolvedValueOnce({
        user: null,
        error: NextResponse.json({ error: 'denied' }, { status }),
      })
      const response = await GET(request('q=Tamu'))
      expect(response.status).toBe(status)
    }
    expect(mocks.prisma.guest.findMany).not.toHaveBeenCalled()
  })

  it('rejects short or empty searches on the server instead of listing all guests', async () => {
    for (const query of ['', 'q=ab']) {
      const response = await GET(request(query))
      expect(response.status).toBe(400)
    }
    expect(mocks.prisma.guest.findMany).not.toHaveBeenCalled()
  })

  it('limits results to ten saved guests and returns only safe search fields', async () => {
    const rows = Array.from({ length: 15 }, (_, index) =>
      guest(`guest-${index}`, '08123456789')
    )
    mocks.prisma.guest.findMany.mockImplementation(
      async ({ take }: { take: number }) => rows.slice(0, take)
    )

    const response = await GET(request('q=Tamu&limit=1000'))
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.guests).toHaveLength(10)
    expect(mocks.prisma.guest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tamuLangganan: true }),
        take: 10,
      })
    )
    expect(data.guests[0]).toEqual({
      id: 'guest-0',
      nama: 'Tamu guest-0',
      telepon: '••••••••789',
      lastStay: '2026-10-28',
    })
    expect(JSON.stringify(data)).not.toContain('nomorIdentitas')
    expect(JSON.stringify(data)).not.toContain('08123456789')
  })

  it('returns a duplicate hint without merging or creating a guest', async () => {
    mocks.prisma.guest.findFirst.mockResolvedValue(guest('saved-1', '08123456789'))

    const response = await GET(
      request('q=Nama%20Cocok&nama=Nama%20Cocok&telepon=08123456789')
    )
    const data = await response.json()

    expect(data.duplicate).toMatchObject({
      id: 'saved-1',
      telepon: '••••••••789',
    })
    expect(mocks.prisma.guest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tamuLangganan: true }),
      })
    )
    expect(mocks.prisma.guest.create).not.toHaveBeenCalled()
    expect(JSON.stringify(data)).not.toContain('08123456789')
  })
})
