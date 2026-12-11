import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'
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
  identitasMatches,
  maskGuestIdentitasForAudit,
  revealGuestIdentitas,
} from '@/lib/guest-identity'

const MAX_QUERY_LENGTH = 100

function textMatches(value: string | null, needle: string): boolean {
  return Boolean(value && value.toLowerCase().includes(needle))
}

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

export async function GET(request: NextRequest) {
  try {
    const auth = await authorizeApi('tamu.read')
    if (auth.error) return auth.error
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )

    const { searchParams } = new URL(request.url)
    const q = (searchParams.get('q')?.trim() || '').slice(0, MAX_QUERY_LENGTH)
    const kewarganegaraan = searchParams.get('kewarganegaraan')?.trim() || ''

    const where: Prisma.GuestWhereInput = { ...ACTIVE_GUEST_WHERE }

    if (kewarganegaraan) {
      where.kewarganegaraan = kewarganegaraan
    }

    const rawGuests = await prisma.guest.findMany({
      where,
      include: {
        _count: {
          select: { reservations: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    })

    // nomorIdentitas is AES-256-GCM with a random IV, so it cannot be matched in SQL.
    // Decrypt in memory and match name/contact/address/identity in one pass.
    const needle = q.toLowerCase()
    const guests = rawGuests
      .map(revealGuestIdentitas)
      .filter((guest) =>
        !needle ||
        textMatches(guest.nama, needle) ||
        textMatches(guest.telepon, needle) ||
        textMatches(guest.email, needle) ||
        textMatches(guest.kotaAsal, needle) ||
        textMatches(guest.alamat, needle) ||
        identitasMatches(guest.nomorIdentitas, q)
      )

    return NextResponse.json(projectGuestResponse({ guests }, unlocked))
  } catch (err) {
    return handleApiError(err, 'GET /api/tamu')
  }
}

export async function POST(request: NextRequest) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  try {
    const { user, error } = await authorizeApi('tamu.write')
    if (error) return error
    const unlocked = await isFinancialUnlocked(
      user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )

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
      forceCreate,
    } = body

    if (!nama || typeof nama !== 'string' || !nama.trim()) {
      return NextResponse.json({ error: 'Nama tamu wajib diisi' }, { status: 400 })
    }

    const trimmedNama = nama.trim()
    const trimmedTelepon = toOptionalTrimmedString(telepon)

    if (!forceCreate && trimmedTelepon) {
      const candidates = await prisma.guest.findMany({
        where: { telepon: trimmedTelepon, ...ACTIVE_GUEST_WHERE },
        include: {
          _count: {
            select: { reservations: true },
          },
        },
      })

      const duplicate = candidates.find(
        (g) => g.nama.trim().toLowerCase() === trimmedNama.toLowerCase()
      )

      if (duplicate) {
        return NextResponse.json(
          projectGuestResponse({
            error: 'Potensi tamu duplikat ditemukan',
            duplicate: revealGuestIdentitas(duplicate),
          }, unlocked),
          { status: 409 }
        )
      }
    }

    const addressCheck = validateGuestAddress(alamat, { required: false })
    if (!addressCheck.valid) {
      return NextResponse.json({ error: addressCheck.error }, { status: 400 })
    }

    const rawIdentitas = toOptionalTrimmedString(nomorIdentitas)
    const encryptedIdentitas = rawIdentitas ? encryptText(rawIdentitas) : null

    const guest = await prisma.guest.create({
      data: {
        nama: trimmedNama,
        telepon: trimmedTelepon,
        email: toOptionalTrimmedString(email),
        jenisIdentitas: toOptionalTrimmedString(jenisIdentitas),
        nomorIdentitas: encryptedIdentitas,
        kewarganegaraan: toOptionalTrimmedString(kewarganegaraan) ?? 'WNI',
        kotaAsal: toOptionalTrimmedString(kotaAsal),
        alamat: addressCheck.value,
        flagVip: Boolean(flagVip),
        flagBlacklist: Boolean(flagBlacklist),
        tamuLangganan: Boolean(tamuLangganan),
        catatan: toOptionalTrimmedString(catatan),
        persetujuanPrivasi: Boolean(persetujuanPrivasi),
      },
      include: {
        _count: {
          select: { reservations: true },
        },
      },
    })

    await createAuditLog({
      userId: user.id,
      aksi: 'CREATE',
      entitas: 'Guest',
      entitasId: guest.id,
      dataAfter: sanitizeGuestForAudit(guest),
      keterangan: `Menambahkan data tamu: ${guest.nama}`,
    })

    return NextResponse.json(
      projectGuestResponse({ guest: revealGuestIdentitas(guest) }, unlocked),
      { status: 201 }
    )
  } catch (err) {
    return handleApiError(err, 'POST /api/tamu')
  }
}
