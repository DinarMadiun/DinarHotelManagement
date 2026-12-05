import { NextRequest, NextResponse } from 'next/server'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { FINANCIAL_UNLOCK_COOKIE, isFinancialUnlocked } from '@/lib/financial-unlock'
import { hitungJumlahMalam, parseDateOnlyWib } from '@/lib/format'
import { isDiscountAboveFreeLimit } from '@/lib/policy'
import { calculateReservationRoomPrices } from '@/lib/reservation-pricing'
import { prisma } from '@/lib/prisma'

export async function GET(request: NextRequest) {
  const auth = await authorizeApi('reservasi.write')
  if (auth.error) return auth.error

  try {
    const url = new URL(request.url)
    const roomIds = Array.from(new Set(url.searchParams.getAll('roomId').map((id) => id.trim()).filter(Boolean)))
    const checkInValue = url.searchParams.get('checkIn') ?? ''
    const checkOutValue = url.searchParams.get('checkOut') ?? ''
    const checkIn = parseDateOnlyWib(checkInValue)
    const checkOut = parseDateOnlyWib(checkOutValue)
    const adults = Number(url.searchParams.get('adults') ?? '1')
    const children = Number(url.searchParams.get('children') ?? '0')
    const discount = Number(url.searchParams.get('discount') ?? '0')

    if (!checkIn || !checkOut) {
      return NextResponse.json({ error: 'Tanggal menginap tidak valid' }, { status: 400 })
    }
    const nights = hitungJumlahMalam(checkIn, checkOut)
    if (nights < 1) {
      return NextResponse.json({ error: 'Tanggal check-out harus setelah tanggal check-in' }, { status: 400 })
    }
    if (!Number.isSafeInteger(adults) || adults < 1 || !Number.isSafeInteger(children) || children < 0) {
      return NextResponse.json({ error: 'Jumlah tamu tidak valid' }, { status: 400 })
    }
    if (!Number.isSafeInteger(discount) || discount < 0) {
      return NextResponse.json({ error: 'Nominal potongan harus berupa bilangan Rupiah bulat >= 0' }, { status: 400 })
    }
    if (roomIds.length === 0) {
      return NextResponse.json({ error: 'Pilih setidaknya satu kamar untuk melihat estimasi' }, { status: 400 })
    }

    const [property, rooms] = await Promise.all([
      prisma.property.findFirst({
        select: { over2RateMode: true, childrenCountTowardOver2: true },
      }),
      prisma.room.findMany({
        where: { id: { in: roomIds } },
        include: { roomType: { select: { nama: true } } },
      }),
    ])
    if (rooms.length !== roomIds.length) {
      return NextResponse.json({ error: 'Satu atau lebih kamar tidak ditemukan' }, { status: 404 })
    }
    rooms.sort((a, b) => a.nomor.localeCompare(b.nomor, 'id-ID', { numeric: true }))

    const tariffs = await prisma.roomTypeTariff.findMany({
      where: {
        roomTypeId: { in: rooms.map((room) => room.roomTypeId) },
        berlakuSejak: { lte: checkIn },
      },
      orderBy: { berlakuSejak: 'desc' },
    })
    const latestTariffByRoomType = new Map<string, (typeof tariffs)[number]>()
    for (const tariff of tariffs) {
      if (!latestTariffByRoomType.has(tariff.roomTypeId)) {
        latestTariffByRoomType.set(tariff.roomTypeId, tariff)
      }
    }

    let pricing
    try {
      pricing = calculateReservationRoomPrices({
        rooms: rooms.map((room) => ({
          id: room.id,
          nomor: room.nomor,
          roomTypeId: room.roomTypeId,
          roomTypeNama: room.roomType.nama,
          tariff: latestTariffByRoomType.get(room.roomTypeId) ?? null,
        })),
        nights,
        adults,
        children,
        discount,
        over2RateMode: property?.over2RateMode === 'SURCHARGE' ? 'SURCHARGE' : 'REPLACEMENT',
        childrenCountTowardOver2: property?.childrenCountTowardOver2 ?? true,
      })
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Tarif reservasi tidak dapat dihitung' },
        { status: 400 }
      )
    }

    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    return NextResponse.json({
      ...pricing,
      requiresFinancialKey: isDiscountAboveFreeLimit(pricing.discount, pricing.subtotal) && !unlocked,
    })
  } catch (error) {
    return handleApiError(error, 'GET /api/reservasi/preview')
  }
}
