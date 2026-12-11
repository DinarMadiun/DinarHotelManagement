import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  authorizeApi: vi.fn(),
  existingGuest: {
    id: 'guest-1',
    nama: 'Tamu Uji',
    telepon: '08123456789',
    email: null,
    jenisIdentitas: 'KTP',
    nomorIdentitas: null,
    kewarganegaraan: 'Indonesia',
    tamuLangganan: false,
    kotaAsal: null,
    alamat: 'Jl. Uji',
    flagVip: false,
    flagBlacklist: false,
    catatan: null,
    persetujuanPrivasi: true,
  },
  prisma: {
    guest: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  tx: {
    guest: { update: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}))

vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }))
vi.mock('@/lib/api-utils', () => ({
  authorizeApi: mocks.authorizeApi,
  handleApiError: (error: unknown) =>
    Response.json({ error: error instanceof Error ? error.message : 'internal error' }, { status: 500 }),
}))
vi.mock('@/lib/csrf', () => ({ requireSameOrigin: vi.fn(() => null) }))
vi.mock('@/lib/financial-unlock', () => ({
  FINANCIAL_UNLOCK_COOKIE: 'financial-unlock-token',
  isFinancialUnlocked: vi.fn(async () => false),
}))

import { PUT } from '../../app/api/tamu/[id]/route'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.authorizeApi.mockResolvedValue({ user: { id: 'user-1' }, error: null })
  mocks.prisma.guest.findFirst.mockResolvedValue(mocks.existingGuest)
  mocks.tx.guest.update.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      ...mocks.existingGuest,
      ...data,
    })
  )
  mocks.tx.auditLog.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({ id: 'audit-1', ...data })
  )
  mocks.prisma.$transaction.mockImplementation(
    async (operation: (tx: typeof mocks.tx) => Promise<unknown>) => operation(mocks.tx)
  )
})

describe('guest subscription toggle', () => {
  it('updates tamuLangganan and writes the change to AuditLog in the transaction', async () => {
    const response = await PUT(
      new NextRequest('http://localhost/api/tamu/guest-1', {
        method: 'PUT',
        headers: { origin: 'http://localhost', 'content-type': 'application/json' },
        body: JSON.stringify({ tamuLangganan: true }),
      }),
      { params: Promise.resolve({ id: 'guest-1' }) }
    )
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.guest.tamuLangganan).toBe(true)
    expect(mocks.tx.guest.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { tamuLangganan: true } })
    )
    expect(mocks.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          entitas: 'Guest',
          entitasId: 'guest-1',
          aksi: 'UPDATE',
          dataBefore: expect.stringContaining('"tamuLangganan":false'),
          dataAfter: expect.stringContaining('"tamuLangganan":true'),
        }),
      })
    )
    expect(mocks.prisma.guest.findFirst).toHaveBeenCalledWith({
      where: { id: 'guest-1', deletedAt: null },
    })
  })
})
