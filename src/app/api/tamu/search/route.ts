import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import {
  ACTIVE_GUEST_WHERE,
  identitasMatches,
  safeDecryptIdentitas,
} from '@/lib/guest-identity'

const MAX_SEARCH_RESULTS = 10
const MAX_SEARCH_LENGTH = 100
/** Minimum digits in the query before the encrypted identity number is scanned. */
const MIN_IDENTITY_DIGITS = 4

const guestSearchSelect = {
  id: true,
  nama: true,
  telepon: true,
  nomorIdentitas: true,
  reservations: {
    where: { status: { in: ['CHECKED_IN', 'CHECKED_OUT'] } },
    orderBy: { tanggalCheckIn: 'desc' },
    take: 1,
    select: { tanggalCheckIn: true },
  },
} satisfies Prisma.GuestSelect

type GuestSearchRow = Prisma.GuestGetPayload<{ select: typeof guestSearchSelect }>

function maskPhone(phone: string | null): string | null {
  if (!phone) return null
  const digits = phone.replace(/\D/g, '')
  const lastThree = digits.slice(-3)
  return `${'•'.repeat(Math.max(0, digits.length - lastThree.length))}${lastThree}`
}

function formatLastStay(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const part = (type: 'year' | 'month' | 'day') =>
    parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function toSearchResult(guest: GuestSearchRow) {
  return {
    id: guest.id,
    nama: guest.nama,
    telepon: maskPhone(guest.telepon),
    lastStay: guest.reservations[0]
      ? formatLastStay(guest.reservations[0].tanggalCheckIn)
      : null,
  }
}

export async function GET(request: NextRequest) {
  const auth = await authorizeApi('reservasi.write')
  if (auth.error) return auth.error

  try {
    const params = new URL(request.url).searchParams
    const query = params.get('q')?.trim() ?? ''
    if (query.length < 3) {
      return NextResponse.json({ error: 'Masukkan minimal 3 karakter untuk mencari tamu lama.' }, { status: 400 })
    }
    if (query.length > MAX_SEARCH_LENGTH) {
      return NextResponse.json({ error: 'Kata pencarian maksimal 100 karakter.' }, { status: 400 })
    }

    const [nameOrPhoneGuests, duplicate] = await Promise.all([
      prisma.guest.findMany({
        where: {
          tamuLangganan: true,
          ...ACTIVE_GUEST_WHERE,
          OR: [
            { nama: { contains: query, mode: 'insensitive' } },
            { telepon: { contains: query } },
          ],
        },
        select: guestSearchSelect,
        orderBy: { updatedAt: 'desc' },
        take: MAX_SEARCH_RESULTS,
      }),
      findDuplicateHint(params),
    ])

    const guests = await appendIdentityMatches(query, nameOrPhoneGuests)

    return NextResponse.json({
      guests: guests.map((guest) => toSearchResult(guest)),
      duplicate: duplicate ? toSearchResult(duplicate) : null,
    })
  } catch (error) {
    return handleApiError(error, 'GET /api/tamu/search')
  }
}

async function appendIdentityMatches(
  query: string,
  current: GuestSearchRow[]
): Promise<GuestSearchRow[]> {
  // Identity numbers are encrypted with a random IV, so match them after decrypting.
  // Only scan when the query looks like an identity number fragment.
  const digits = query.replace(/\D/g, '')
  if (current.length >= MAX_SEARCH_RESULTS || digits.length < MIN_IDENTITY_DIGITS) {
    return current
  }

  const seen = new Set(current.map((guest) => guest.id))
  const candidates = await prisma.guest.findMany({
    where: {
      tamuLangganan: true,
      ...ACTIVE_GUEST_WHERE,
      nomorIdentitas: { not: null },
      id: { notIn: [...seen] },
    },
    select: guestSearchSelect,
    orderBy: { updatedAt: 'desc' },
  })

  const matches = candidates.filter((guest) =>
    identitasMatches(safeDecryptIdentitas(guest.nomorIdentitas), query)
  )
  return [...current, ...matches].slice(0, MAX_SEARCH_RESULTS)
}

async function findDuplicateHint(params: URLSearchParams) {
  const name = params.get('nama')?.trim()
  const phone = params.get('telepon')?.trim()
  if (!name || !phone) return null

  return prisma.guest.findFirst({
    where: {
      tamuLangganan: true,
      ...ACTIVE_GUEST_WHERE,
      nama: { equals: name, mode: 'insensitive' },
      telepon: phone,
    },
    select: guestSearchSelect,
  })
}
