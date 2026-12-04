import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'
import { requireSameOrigin } from '@/lib/csrf'
import {
  projectReservationResponse,
  projectRoomResponse,
} from '@/lib/financial-fields'
import {
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import { hitungJumlahMalam } from '@/lib/format'
import { validateGuestAddress } from '@/lib/guest-validation'
import { calculateTaxAndService } from '@/lib/calculations'
import {
  assignVisitBukuTamuNumberInTransaction,
} from '@/lib/sequence-number'
import {
  HttpError,
  calculateRoomTypeTariff,
  computeReservationTotals,
  findRoomConflict,
  generateReferenceCode,
  getActiveTaxConfig,
  maskGuestIdentity,
  recalculateFolio,
} from '@/lib/reservasi-folio'

export async function GET(request: NextRequest) {
  const auth = await authorizeApi('reservasi.read')
  if (auth.error) return auth.error

  try {
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    const { searchParams } = new URL(request.url)
    const checkAvailability = searchParams.get('checkAvailability')

    if (checkAvailability === '1' || checkAvailability === 'true') {
      const checkInParam = searchParams.get('checkIn')
      const checkOutParam = searchParams.get('checkOut')

      if (!checkInParam || !checkOutParam) {
        return NextResponse.json(
          { error: 'Parameter checkIn dan checkOut wajib diisi' },
          { status: 400 }
        )
      }

      const checkInDate = new Date(checkInParam)
      const checkOutDate = new Date(checkOutParam)

      if (
        Number.isNaN(checkInDate.getTime()) ||
        Number.isNaN(checkOutDate.getTime()) ||
        checkOutDate <= checkInDate
      ) {
        return NextResponse.json(
          { error: 'Rentang tanggal check-in dan check-out tidak valid' },
          { status: 400 }
        )
      }

      const rooms = await prisma.room.findMany({
        where: {
          aktif: true,
          status: { not: 'OUT_OF_ORDER' },
          reservations: {
            none: {
              status: { in: ['CONFIRMED', 'CHECKED_IN'] },
              tanggalCheckIn: { lt: checkOutDate },
              tanggalCheckOut: { gt: checkInDate },
            },
          },
        },
        include: { roomType: true },
        orderBy: { nomor: 'asc' },
      })

      return NextResponse.json(projectRoomResponse({ rooms }, unlocked))
    }

    const status = searchParams.get('status')
    const from = searchParams.get('from')
    const to = searchParams.get('to')

    const where: Record<string, unknown> = {}
    if (status) {
      where.status = status
    }

    if (from || to) {
      const dateFilter: Record<string, Date> = {}
      if (from) {
        const fromDate = new Date(from)
        if (Number.isNaN(fromDate.getTime())) {
          return NextResponse.json({ error: 'Format tanggal from tidak valid' }, { status: 400 })
        }
        dateFilter.gte = fromDate
      }
      if (to) {
        const toDate = to.length === 10 ? new Date(`${to}T23:59:59.999Z`) : new Date(to)
        if (Number.isNaN(toDate.getTime())) {
          return NextResponse.json({ error: 'Format tanggal to tidak valid' }, { status: 400 })
        }
        dateFilter.lte = toDate
      }
      where.tanggalCheckIn = dateFilter
    }

    const reservations = await prisma.reservation.findMany({
      where,
      include: {
        guest: true,
        room: { include: { roomType: true } },
        ratePlan: true,
        folio: true,
      },
      orderBy: { createdAt: 'desc' },
    })

    const sanitized = reservations.map((res) => ({
      ...res,
      guest: maskGuestIdentity(res.guest),
    }))

    return NextResponse.json(
      projectReservationResponse({ reservations: sanitized }, unlocked)
    )
  } catch (err) {
    return handleApiError(err, 'GET /api/reservasi')
  }
}

export async function POST(request: NextRequest) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  const auth = await authorizeApi('reservasi.write')
  if (auth.error) return auth.error

  try {
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    const body = await request.json()
    const {
      guestId,
      roomId,
      roomIds,
      ratePlanId,
      tanggalCheckIn,
      tanggalCheckOut,
      jumlahDewasa = 1,
      jumlahAnak = 0,
      tarifPerMalam: tarifOverrideInput,
      sumberBooking = 'WALK_IN',
      namaOta,
      komisiOtaPct,
      status: requestedStatus,
      diskonPct,
      diskonNominal,
      alasanDiskon,
      approvedBy,
      extraBed = false,
      biayaExtraBed,
      biayaTambahan = 0,
      catatan,
      walkIn = false,
      guestAlamat,
    } = body

    if (!guestId || !tanggalCheckIn || !tanggalCheckOut) {
      return NextResponse.json(
        { error: 'guestId, tanggalCheckIn, dan tanggalCheckOut wajib diisi' },
        { status: 400 }
      )
    }

    const ci = new Date(tanggalCheckIn)
    const co = new Date(tanggalCheckOut)
    if (Number.isNaN(ci.getTime()) || Number.isNaN(co.getTime())) {
      return NextResponse.json(
        { error: 'Format tanggal check-in atau check-out tidak valid' },
        { status: 400 }
      )
    }

    const jumlahMalam = hitungJumlahMalam(ci, co)
    if (jumlahMalam <= 0) {
      return NextResponse.json(
        { error: 'Tanggal check-out harus setelah tanggal check-in' },
        { status: 400 }
      )
    }

    const guest = await prisma.guest.findUnique({ where: { id: guestId } })
    if (!guest) {
      return NextResponse.json({ error: 'Data tamu tidak ditemukan' }, { status: 404 })
    }

    const candidateAddress = guestAlamat !== undefined ? guestAlamat : guest.alamat
    const addressCheck = validateGuestAddress(candidateAddress, { required: Boolean(walkIn) })
    if (!addressCheck.valid) {
      return NextResponse.json({ error: addressCheck.error }, { status: 400 })
    }

    const selectedRoomIds = Array.from(
      new Set(
        [
          ...(Array.isArray(roomIds) ? roomIds : []),
          ...(typeof roomId === 'string' && roomId ? [roomId] : []),
        ]
          .filter((value): value is string => typeof value === 'string')
          .map((value) => value.trim())
          .filter(Boolean)
      )
    )
    if (walkIn && selectedRoomIds.length === 0) {
      return NextResponse.json(
        { error: 'Kamar wajib dipilih untuk reservasi walk-in' },
        { status: 400 }
      )
    }
    const adults = Number(jumlahDewasa)
    const children = Number(jumlahAnak)
    if (!Number.isSafeInteger(adults) || adults < 1 || !Number.isSafeInteger(children) || children < 0) {
      return NextResponse.json(
        { error: 'Jumlah tamu harus berupa bilangan bulat yang valid' },
        { status: 400 }
      )
    }

    const hasOverride =
      tarifOverrideInput !== undefined &&
      tarifOverrideInput !== null &&
      tarifOverrideInput !== ''
    const tarifOverride = hasOverride ? Number(tarifOverrideInput) : undefined
    if (hasOverride && (!Number.isFinite(tarifOverride) || tarifOverride! < 0)) {
      return NextResponse.json({ error: 'Tarif override tidak valid' }, { status: 400 })
    }

    const pctDiscount = diskonPct === undefined || diskonPct === '' ? 0 : Number(diskonPct)
    const rawNomDiscount =
      diskonNominal === undefined || diskonNominal === '' ? 0 : Number(diskonNominal)
    const nomDiscount = Math.round(rawNomDiscount)
    if (!Number.isFinite(pctDiscount) || pctDiscount < 0 || pctDiscount > 100) {
      return NextResponse.json({ error: 'Persentase diskon harus antara 0 dan 100' }, { status: 400 })
    }
    if (!Number.isFinite(rawNomDiscount) || rawNomDiscount < 0) {
      return NextResponse.json({ error: 'Nominal diskon tidak valid' }, { status: 400 })
    }
    if ((pctDiscount > 0 || nomDiscount > 0) && (!alasanDiskon || !String(alasanDiskon).trim())) {
      return NextResponse.json(
        { error: 'Alasan diskon wajib diisi jika memberikan diskon' },
        { status: 400 }
      )
    }

    const commissionPct = komisiOtaPct === undefined || komisiOtaPct === '' ? 0 : Number(komisiOtaPct)
    if (!Number.isFinite(commissionPct) || commissionPct < 0 || commissionPct > 100) {
      return NextResponse.json({ error: 'Persentase komisi OTA harus antara 0 dan 100' }, { status: 400 })
    }
    const numericExtraBed = biayaExtraBed === undefined || biayaExtraBed === '' ? null : Number(biayaExtraBed)
    const numericExtra = biayaTambahan === undefined || biayaTambahan === '' ? 0 : Number(biayaTambahan)
    if (
      (numericExtraBed !== null && (!Number.isFinite(numericExtraBed) || numericExtraBed < 0)) ||
      !Number.isFinite(numericExtra) ||
      numericExtra < 0
    ) {
      return NextResponse.json({ error: 'Biaya tambahan tidak valid' }, { status: 400 })
    }
    const finalStatus = walkIn
      ? 'CHECKED_IN'
      : requestedStatus === 'TENTATIVE'
        ? 'TENTATIVE'
        : 'CONFIRMED'

    const result = await prisma.$transaction(async (tx) => {
      if (
        guestAlamat !== undefined &&
        addressCheck.value !== guest.alamat &&
        (walkIn || addressCheck.value !== null)
      ) {
        await tx.guest.update({
          where: { id: guestId },
          data: { alamat: addressCheck.value },
        })
      }

      const property = await tx.property.findFirst({
        select: {
          over2RateMode: true,
          childrenCountTowardOver2: true,
          bukuTamuResetPeriod: true,
          bukuTamuStartingNumber: true,
        },
      })
      const visit = await tx.kunjungan.create({
        data: {
          guestId,
          createdById: auth.user.id,
        },
      })
      const actualCheckIn = walkIn ? new Date() : null
      if (actualCheckIn) {
        await assignVisitBukuTamuNumberInTransaction(tx, {
          kunjunganId: visit.id,
          checkInAt: actualCheckIn,
          resetPeriod:
            property?.bukuTamuResetPeriod === 'MONTHLY' ||
            property?.bukuTamuResetPeriod === 'NEVER'
              ? property.bukuTamuResetPeriod
              : 'YEARLY',
          startingNumber: property?.bukuTamuStartingNumber ?? 1,
        })
      }

      const rooms = selectedRoomIds.length
        ? await tx.room.findMany({
            where: { id: { in: selectedRoomIds } },
            include: { roomType: true },
          })
        : []
      if (rooms.length !== selectedRoomIds.length) {
        throw new HttpError('Satu atau lebih kamar tidak ditemukan', 404)
      }
      rooms.sort((a, b) => a.nomor.localeCompare(b.nomor, 'id-ID', { numeric: true }))

      for (const room of rooms) {
        if (!room.aktif) throw new HttpError(`Kamar ${room.nomor} tidak aktif`, 404)
        if (room.status === 'OUT_OF_ORDER') {
          throw new HttpError(`Kamar ${room.nomor} sedang Out of Order`, 400)
        }
        if (walkIn && room.status === 'TERISI') {
          throw new HttpError(`Kamar ${room.nomor} sedang terisi`, 409)
        }
        const conflict = await findRoomConflict(tx, room.id, ci, co)
        if (conflict) {
          throw new HttpError(
            `Kamar ${room.nomor} sudah memiliki reservasi bentrok (${conflict.kodeBooking})`,
            409
          )
        }
      }

      const requestedRatePlan = ratePlanId
        ? await tx.ratePlan.findUnique({ where: { id: ratePlanId } })
        : null
      if (ratePlanId && !requestedRatePlan) {
        throw new HttpError('Rate plan tidak ditemukan', 404)
      }

      const taxConfig = await getActiveTaxConfig(tx)
      const bookingRooms = rooms.length
        ? rooms
        : [null]
      const nominalDiscountShares = bookingRooms.map((_, index) => {
        const each = Math.floor(nomDiscount / bookingRooms.length)
        return each + (index === 0 ? nomDiscount - each * bookingRooms.length : 0)
      })
      const created: Array<{
        reservation: Awaited<ReturnType<typeof tx.reservation.create>>
        folio: Awaited<ReturnType<typeof tx.folio.create>>
        baseTotal: number
        totalDiskon: number
        subtotal: number
      }> = []

      for (const [index, assignedRoom] of bookingRooms.entries()) {
        let roomTariff = null
        let selectedRatePlan =
          requestedRatePlan?.roomTypeId === assignedRoom?.roomTypeId
            ? requestedRatePlan
            : null
        if (assignedRoom) {
          roomTariff = await tx.roomTypeTariff.findFirst({
            where: {
              roomTypeId: assignedRoom.roomTypeId,
              berlakuSejak: { lte: ci },
            },
            orderBy: { berlakuSejak: 'desc' },
          })
          if (!selectedRatePlan) {
            selectedRatePlan =
              (await tx.ratePlan.findFirst({
                where: {
                  roomTypeId: assignedRoom.roomTypeId,
                  aktif: true,
                  sumber: 'UMUM',
                },
                orderBy: { tarifDasar: 'asc' },
              })) ??
              (await tx.ratePlan.findFirst({
                where: { roomTypeId: assignedRoom.roomTypeId, aktif: true },
                orderBy: { tarifDasar: 'asc' },
              }))
          }
        }
        const tariffRate = roomTariff
          ? calculateRoomTypeTariff({
              tarifDasar: roomTariff.tarifDasar,
              tarifLebih2Tamu: roomTariff.tarifLebih2Tamu,
              jumlahDewasa: adults,
              jumlahAnak: children,
              over2RateMode:
                property?.over2RateMode === 'SURCHARGE' ? 'SURCHARGE' : 'REPLACEMENT',
              childrenCountTowardOver2: property?.childrenCountTowardOver2 ?? true,
            })
          : undefined
        const tarifPerMalam = Math.round(
          tariffRate ?? tarifOverride ?? selectedRatePlan?.tarifDasar ?? Number.NaN
        )
        if (!Number.isFinite(tarifPerMalam) || tarifPerMalam < 0) {
          throw new HttpError(
            assignedRoom
              ? `Tarif untuk kamar ${assignedRoom.nomor} belum tersedia`
              : 'Tarif per malam atau rate plan wajib diisi dengan benar',
            400
          )
        }

        const { baseTotal, totalDiskon, taxResult } = computeReservationTotals(
          {
            tarifPerMalam,
            jumlahMalam,
            diskonPct: pctDiscount || null,
            diskonNominal: nominalDiscountShares[index] || null,
            extraBed: Boolean(extraBed),
            biayaExtraBed: numericExtraBed,
            biayaTambahan: numericExtra,
          },
          taxConfig
        )
        const reservation = await tx.reservation.create({
          data: {
            kodeBooking: generateReferenceCode('RES'),
            kunjunganId: visit.id,
            guestId,
            roomId: assignedRoom?.id ?? null,
            ratePlanId: selectedRatePlan?.id ?? null,
            tanggalCheckIn: ci,
            tanggalCheckOut: co,
            jumlahMalam,
            jumlahDewasa: adults,
            jumlahAnak: children,
            tarifPerMalam,
            totalTarif: Math.round(taxResult.subtotal),
            totalPajak: Math.round(taxResult.pajak),
            totalServiceCharge: Math.round(taxResult.serviceCharge),
            totalKeseluruhan: Math.round(taxResult.total),
            sumberBooking,
            namaOta: namaOta || null,
            komisiOtaPct: commissionPct || null,
            status: finalStatus,
            diskonPct: pctDiscount || null,
            diskonNominal: nominalDiscountShares[index] || null,
            alasanDiskon: alasanDiskon ? String(alasanDiskon).trim() : null,
            approvedBy: approvedBy || null,
            extraBed: Boolean(extraBed),
            biayaExtraBed: numericExtraBed === null ? null : Math.round(numericExtraBed),
            earlyCheckIn: false,
            lateCheckOut: false,
            biayaTambahan: Math.round(numericExtra),
            catatan: catatan || null,
            actualCheckIn,
            createdById: auth.user.id,
          },
          include: {
            guest: true,
            room: { include: { roomType: true } },
            ratePlan: true,
          },
        })

        let folio = await tx.folio.create({
          data: {
            nomorFolio: generateReferenceCode('FOL'),
            reservationId: reservation.id,
            status: 'OPEN',
          },
        })

        if (walkIn && assignedRoom) {
          await tx.room.update({
            where: { id: assignedRoom.id },
            data: { status: 'TERISI' },
          })
          const perNightBase = Math.round(Math.max(0, baseTotal - totalDiskon) / jumlahMalam)
          const firstNight = calculateTaxAndService({
            baseAmount: perNightBase,
            pajakDaerahPct: 0,
            serviceChargePct: 0,
            modeHarga: 'EXCLUSIVE',
          })
          await tx.folioCharge.create({
            data: {
              folioId: folio.id,
              tanggal: new Date(),
              kategori: 'KAMAR',
              deskripsi: `Biaya Kamar Malam 1 - Kamar ${assignedRoom.nomor}`,
              nominal: firstNight.subtotal,
              pajak: 0,
              serviceCharge: 0,
              total: firstNight.total,
              createdById: auth.user.id,
            },
          })
          folio = await recalculateFolio(tx, folio.id)
        }
        created.push({
          reservation,
          folio,
          baseTotal,
          totalDiskon,
          subtotal: taxResult.subtotal,
        })
      }

      const otaPct = commissionPct
      if (typeof sumberBooking === 'string' && sumberBooking.startsWith('OTA_') && otaPct > 0) {
        const komisiCategory = await tx.expenseCategory.findUnique({
          where: { id: 'ec-komisi-ota' },
        })
        if (komisiCategory) {
          const komisiNominal = Math.round(
            created.reduce((sum, item) => sum + Math.round(item.subtotal * (otaPct / 100)), 0)
          )
          if (komisiNominal > 0) {
            await tx.expense.create({
              data: {
                tanggal: new Date(),
                categoryId: komisiCategory.id,
                departemen: komisiCategory.departemen,
                nominal: Math.round(komisiNominal),
                metodeBayar: 'TRANSFER',
                vendor: namaOta || sumberBooking,
                catatan: `Komisi OTA ${otaPct}% untuk kunjungan ${visit.id}`,
                jenisBeban: 'OPERASIONAL',
                statusApproval: 'APPROVED',
                createdById: auth.user.id,
              },
            })
          }
        }
      }

      return { visit, created }
    })

    await Promise.all(
      result.created.map((item) =>
        createAuditLog({
          userId: auth.user.id,
          aksi: 'CREATE',
          entitas: 'Reservation',
          entitasId: item.reservation.id,
          dataAfter: {
            kodeBooking: item.reservation.kodeBooking,
            guestId: item.reservation.guestId,
            roomId: item.reservation.roomId,
            kunjunganId: result.visit.id,
            status: item.reservation.status,
            totalKeseluruhan: Math.round(item.reservation.totalKeseluruhan),
            walkIn: Boolean(walkIn),
          },
          keterangan: `Membuat reservasi ${item.reservation.kodeBooking}${walkIn ? ' (Walk-In Check-In)' : ''}`,
        })
      )
    )

    const first = result.created[0]
    const reservations = result.created.map((item) => ({
      ...item.reservation,
      guest: maskGuestIdentity(guest),
      folio: item.folio,
    }))
    return NextResponse.json(
      projectReservationResponse({
        kunjungan: result.visit,
        reservation: reservations[0],
        reservations,
        folio: first.folio,
        folios: result.created.map((item) => item.folio),
      }, unlocked),
      { status: 201 }
    )
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    return handleApiError(err, 'POST /api/reservasi')
  }
}
