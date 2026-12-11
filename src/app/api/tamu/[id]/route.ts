import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { createAuditLogInTransaction } from '@/lib/audit'
import { requireSameOrigin } from '@/lib/csrf'
import { projectGuestResponse } from '@/lib/financial-fields'
import {
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import { encryptText } from '@/lib/crypto'
import { validateGuestAddress } from '@/lib/guest-validation'
import {
  ACTIVE_GUEST_WHERE,
  ACTIVE_RESERVATION_STATUSES,
  maskGuestIdentitasForAudit,
  revealGuestIdentitas,
} from '@/lib/guest-identity'

type RouteContext = { params: Promise<{ id: string }> }

function sanitizeGuestForAudit(guest: {
  nama: string
  telepon: string | null
  email: string | null
  jenisIdentitas: string | null
  nomorIdentitas: string | null
  kewarganegaraan: string
  kotaAsal: string | null
  alamat: string | null
  flagVip: boolean
  flagBlacklist: boolean
  tamuLangganan: boolean
  catatan: string | null
  persetujuanPrivasi: boolean
}) {
  return {
    nama: guest.nama,
    telepon: guest.telepon,
    email: guest.email,
    jenisIdentitas: guest.jenisIdentitas,
    nomorIdentitas: maskGuestIdentitasForAudit(guest.nomorIdentitas),
    kewarganegaraan: guest.kewarganegaraan,
    kotaAsal: guest.kotaAsal,
    alamat: guest.alamat,
    flagVip: guest.flagVip,
    flagBlacklist: guest.flagBlacklist,
    tamuLangganan: guest.tamuLangganan,
    catatan: guest.catatan,
    persetujuanPrivasi: guest.persetujuanPrivasi,
  }
}

function toOptionalTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    const auth = await authorizeApi('tamu.read')
    if (auth.error) return auth.error
    const unlocked = await isFinancialUnlocked(
      auth.user,
      _request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )

    const { id } = await params
    const guest = await prisma.guest.findFirst({
      where: { id, ...ACTIVE_GUEST_WHERE },
      include: {
        reservations: {
          include: {
            room: true,
            ratePlan: true,
          },
          orderBy: { tanggalCheckIn: 'desc' },
        },
        _count: {
          select: { reservations: true },
        },
      },
    })

    if (!guest) {
      return NextResponse.json({ error: 'Tamu tidak ditemukan' }, { status: 404 })
    }

    return NextResponse.json(
      projectGuestResponse({ guest: revealGuestIdentitas(guest) }, unlocked)
    )
  } catch (err) {
    return handleApiError(err, 'GET /api/tamu/[id]')
  }
}

export async function PUT(request: NextRequest, { params }: RouteContext) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  try {
    const { user, error } = await authorizeApi('tamu.write')
    if (error) return error
    const unlocked = await isFinancialUnlocked(
      user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )

    const { id } = await params
    const existing = await prisma.guest.findFirst({ where: { id, ...ACTIVE_GUEST_WHERE } })
    if (!existing) {
      return NextResponse.json({ error: 'Tamu tidak ditemukan' }, { status: 404 })
    }

    const body = await request.json()
    const {
      nama,
      telepon,
      email,
      jenisIdentitas,
      nomorIdentitas,
      kewarganegaraan,
      kotaAsal,
      alamat,
      flagVip,
      flagBlacklist,
      tamuLangganan,
      catatan,
      persetujuanPrivasi,
    } = body

    const updateData: {
      nama?: string
      telepon?: string | null
      email?: string | null
      jenisIdentitas?: string | null
      nomorIdentitas?: string | null
      kewarganegaraan?: string
      kotaAsal?: string | null
      alamat?: string | null
      flagVip?: boolean
      flagBlacklist?: boolean
      tamuLangganan?: boolean
      catatan?: string | null
      persetujuanPrivasi?: boolean
    } = {}

    if (nama !== undefined) {
      if (typeof nama !== 'string' || !nama.trim()) {
        return NextResponse.json({ error: 'Nama tamu tidak boleh kosong' }, { status: 400 })
      }
      updateData.nama = nama.trim()
    }

    if (telepon !== undefined) updateData.telepon = toOptionalTrimmedString(telepon)
    if (email !== undefined) updateData.email = toOptionalTrimmedString(email)
    if (jenisIdentitas !== undefined) updateData.jenisIdentitas = toOptionalTrimmedString(jenisIdentitas)
    if (kewarganegaraan !== undefined) {
      updateData.kewarganegaraan = toOptionalTrimmedString(kewarganegaraan) ?? 'WNI'
    }
    if (kotaAsal !== undefined) updateData.kotaAsal = toOptionalTrimmedString(kotaAsal)
    if (alamat !== undefined) {
      const addressCheck = validateGuestAddress(alamat, { required: false })
      if (!addressCheck.valid) {
        return NextResponse.json({ error: addressCheck.error }, { status: 400 })
      }
      updateData.alamat = addressCheck.value
    }
    if (flagVip !== undefined) updateData.flagVip = Boolean(flagVip)
    if (flagBlacklist !== undefined) updateData.flagBlacklist = Boolean(flagBlacklist)
    if (tamuLangganan !== undefined) updateData.tamuLangganan = Boolean(tamuLangganan)
    if (catatan !== undefined) updateData.catatan = toOptionalTrimmedString(catatan)
    if (persetujuanPrivasi !== undefined) updateData.persetujuanPrivasi = Boolean(persetujuanPrivasi)

    if (nomorIdentitas !== undefined) {
      if (nomorIdentitas === null) {
        updateData.nomorIdentitas = null
      } else if (typeof nomorIdentitas === 'string') {
        const trimmed = nomorIdentitas.trim()
        if (trimmed === '') {
          updateData.nomorIdentitas = null
        } else if (!trimmed.startsWith('****')) {
          // A '****1234' value is a legacy masked echo; keep the stored ciphertext.
          updateData.nomorIdentitas = encryptText(trimmed)
        }
      }
    }

    const guest = await prisma.$transaction(async (tx) => {
      const updatedGuest = await tx.guest.update({
        where: { id },
        data: updateData,
        include: {
          reservations: {
            include: {
              room: true,
              ratePlan: true,
            },
            orderBy: { tanggalCheckIn: 'desc' },
          },
          _count: {
            select: { reservations: true },
          },
        },
      })

      await createAuditLogInTransaction(tx, {
        userId: user.id,
        aksi: 'UPDATE',
        entitas: 'Guest',
        entitasId: id,
        dataBefore: sanitizeGuestForAudit(existing),
        dataAfter: sanitizeGuestForAudit(updatedGuest),
        keterangan: `Memperbarui data tamu: ${updatedGuest.nama}`,
      })

      return updatedGuest
    })

    return NextResponse.json(
      projectGuestResponse({ guest: revealGuestIdentitas(guest) }, unlocked)
    )
  } catch (err) {
    return handleApiError(err, 'PUT /api/tamu/[id]')
  }
}

/**
 * Removes a guest from Data Tamu.
 * - Active stay (CONFIRMED / CHECKED_IN): refused with 409.
 * - No reservation and no visit: hard delete.
 * - Stay history exists: soft delete (deletedAt) so Reservation / Kunjungan /
 *   Folio / receipts / cash reports keep their guest relation intact.
 */
export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  try {
    const { user, error } = await authorizeApi('tamu.write')
    if (error) return error

    const { id } = await params

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.guest.findFirst({ where: { id, ...ACTIVE_GUEST_WHERE } })
      if (!existing) return { status: 'NOT_FOUND' as const }

      const [activeReservations, reservationCount, visitCount] = await Promise.all([
        tx.reservation.count({
          where: { guestId: id, status: { in: [...ACTIVE_RESERVATION_STATUSES] } },
        }),
        tx.reservation.count({ where: { guestId: id } }),
        tx.kunjungan.count({ where: { guestId: id } }),
      ])

      if (activeReservations > 0) return { status: 'ACTIVE_STAY' as const }

      const auditBefore = sanitizeGuestForAudit(existing)

      if (reservationCount === 0 && visitCount === 0) {
        await tx.guest.delete({ where: { id } })
        await createAuditLogInTransaction(tx, {
          userId: user.id,
          aksi: 'DELETE',
          entitas: 'Guest',
          entitasId: id,
          dataBefore: auditBefore,
          dataAfter: { mode: 'HARD_DELETE' },
          keterangan: `Menghapus permanen data tamu: ${existing.nama}`,
        })
        return { status: 'DELETED' as const, mode: 'HARD' as const }
      }

      const deletedAt = new Date()
      await tx.guest.update({
        where: { id },
        data: { deletedAt, tamuLangganan: false },
      })
      await createAuditLogInTransaction(tx, {
        userId: user.id,
        aksi: 'DELETE',
        entitas: 'Guest',
        entitasId: id,
        dataBefore: auditBefore,
        dataAfter: {
          mode: 'SOFT_DELETE',
          deletedAt: deletedAt.toISOString(),
          reservationCount,
          visitCount,
        },
        keterangan: `Menghapus data tamu dari daftar (riwayat menginap dipertahankan): ${existing.nama}`,
      })
      return { status: 'DELETED' as const, mode: 'SOFT' as const }
    })

    if (result.status === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Tamu tidak ditemukan' }, { status: 404 })
    }
    if (result.status === 'ACTIVE_STAY') {
      return NextResponse.json(
        {
          error:
            'Tamu masih memiliki reservasi aktif (terkonfirmasi atau sedang menginap). Selesaikan check-out atau batalkan reservasinya terlebih dahulu.',
        },
        { status: 409 }
      )
    }

    return NextResponse.json({ success: true, mode: result.mode })
  } catch (err) {
    return handleApiError(err, 'DELETE /api/tamu/[id]')
  }
}
