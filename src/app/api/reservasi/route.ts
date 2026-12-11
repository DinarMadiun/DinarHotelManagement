import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { createAuditLogInTransaction } from '@/lib/audit'
import { requireSameOrigin } from '@/lib/csrf'
import { encryptText } from '@/lib/crypto'
import {
  projectReservationResponse,
  projectRoomResponse,
} from '@/lib/financial-fields'
import {
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import { hitungJumlahMalam, parseDateOnlyWib } from '@/lib/format'
import { validateGuestAddress } from '@/lib/guest-validation'
import { calculateTaxAndService } from '@/lib/calculations'
import {
  assignVisitBukuTamuNumberInTransaction,
} from '@/lib/sequence-number'
import {
  HttpError,
  computeReservationTotals,
  findRoomConflict,
  generateReferenceCode,
  getActiveTaxConfig,
  maskGuestIdentity,
  recalculateFolio,
} from '@/lib/reservasi-folio'
import { calculateReservationRoomPrices, discountForStayNight } from '@/lib/reservation-pricing'
import {
  DISCOUNT_FINANCIAL_KEY_MESSAGE,
  isDiscountAboveFreeLimit,
} from '@/lib/policy'
import {
  hasTariffOverride,
  validateNominalDiscount,
} from '@/lib/reservation-input'

function parseReservationDate(value: unknown): Date {
  if (typeof value !== 'string') return new Date(Number.NaN)
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return parseDateOnlyWib(value) ?? new Date(Number.NaN)
  }
  return new Date(value)
}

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

      const checkInDate = parseReservationDate(checkInParam)
      const checkOutDate = parseReservationDate(checkOutParam)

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
      guestData,
      roomId,
      roomIds,
      tanggalCheckIn,
      tanggalCheckOut,
      jumlahDewasa = 1,
      jumlahAnak = 0,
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

    if (hasTariffOverride(body)) {
      return NextResponse.json({ error: 'Override tarif per malam tidak diperbolehkan' }, { status: 400 })
    }

    const selectedGuestId = typeof guestId === 'string' ? guestId.trim() : ''
    const inlineGuest =
      typeof guestData === 'object' && guestData !== null && !Array.isArray(guestData)
        ? (guestData as Record<string, unknown>)
        : null
    if (Boolean(selectedGuestId) === Boolean(inlineGuest)) {
      return NextResponse.json(
        { error: 'Pilih tamu lama atau isi data tamu baru.' },
        { status: 400 }
      )
    }

    if (!tanggalCheckIn || !tanggalCheckOut) {
      return NextResponse.json(
        { error: 'Tanggal check-in dan check-out wajib diisi' },
        { status: 400 }
      )
    }

    let newGuestInput: {
      nama: string
      alamat: string
      telepon: string | null
      kewarganegaraan: string
      jenisIdentitas: string | null
      encryptedIdentitas: string | null
      tamuLangganan: boolean
    } | null = null
    if (inlineGuest) {
      const nama = typeof inlineGuest.nama === 'string' ? inlineGuest.nama.trim() : ''
      if (!nama) {
        return NextResponse.json({ error: 'Nama tamu wajib diisi' }, { status: 400 })
      }
      if (
        (inlineGuest.telepon !== undefined && inlineGuest.telepon !== null && typeof inlineGuest.telepon !== 'string') ||
        (inlineGuest.kewarganegaraan !== undefined && typeof inlineGuest.kewarganegaraan !== 'string') ||
        (inlineGuest.jenisIdentitas !== undefined && inlineGuest.jenisIdentitas !== null && typeof inlineGuest.jenisIdentitas !== 'string') ||
        (inlineGuest.nomorIdentitas !== undefined && inlineGuest.nomorIdentitas !== null && typeof inlineGuest.nomorIdentitas !== 'string')
      ) {
        return NextResponse.json({ error: 'Data tamu tidak valid' }, { status: 400 })
      }
      const addressCheck = validateGuestAddress(inlineGuest.alamat, { required: true })
      if (!addressCheck.valid) {
        return NextResponse.json({ error: addressCheck.error }, { status: 400 })
      }

      const identityNumber =
        typeof inlineGuest.nomorIdentitas === 'string' ? inlineGuest.nomorIdentitas.trim() : ''
      newGuestInput = {
        nama,
        alamat: addressCheck.value ?? '',
        telepon: typeof inlineGuest.telepon === 'string' ? inlineGuest.telepon.trim() || null : null,
        kewarganegaraan:
          typeof inlineGuest.kewarganegaraan === 'string' && inlineGuest.kewarganegaraan.trim()
            ? inlineGuest.kewarganegaraan.trim()
            : 'Indonesia',
        jenisIdentitas:
          typeof inlineGuest.jenisIdentitas === 'string' ? inlineGuest.jenisIdentitas.trim() || null : null,
        encryptedIdentitas: identityNumber ? encryptText(identityNumber) : null,
        tamuLangganan: inlineGuest.tamuLangganan === true,
      }
    }

    const ci = parseReservationDate(tanggalCheckIn)
    const co = parseReservationDate(tanggalCheckOut)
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
    if (selectedRoomIds.length === 0) {
      return NextResponse.json(
        { error: 'Pilih setidaknya satu kamar untuk menghitung tarif reservasi' },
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

    const pctDiscount = diskonPct === undefined || diskonPct === '' ? 0 : Number(diskonPct)
    if (!Number.isFinite(pctDiscount) || pctDiscount < 0 || pctDiscount > 100) {
      return NextResponse.json({ error: 'Persentase diskon tidak valid; gunakan nominal Rupiah' }, { status: 400 })
    }
    if (pctDiscount > 0) {
      return NextResponse.json({ error: 'Diskon persen tidak didukung; gunakan nominal Rupiah' }, { status: 400 })
    }
    const discountValidation = validateNominalDiscount(diskonNominal, alasanDiskon)
    if (!discountValidation.valid) {
      return NextResponse.json({ error: discountValidation.message }, { status: 400 })
    }
    const nomDiscount = discountValidation.amount
    const discountReason = discountValidation.reason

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
      let guest: Awaited<ReturnType<typeof tx.guest.create>>
      if (newGuestInput) {
        guest = await tx.guest.create({
          data: {
            nama: newGuestInput.nama,
            alamat: newGuestInput.alamat,
            telepon: newGuestInput.telepon,
            kewarganegaraan: newGuestInput.kewarganegaraan,
            jenisIdentitas: newGuestInput.jenisIdentitas,
            nomorIdentitas: newGuestInput.encryptedIdentitas,
            tamuLangganan: newGuestInput.tamuLangganan,
          },
        })
        await createAuditLogInTransaction(tx, {
          userId: auth.user.id,
          aksi: 'CREATE',
          entitas: 'Guest',
          entitasId: guest.id,
          dataAfter: {
            nama: guest.nama,
            telepon: guest.telepon,
            kewarganegaraan: guest.kewarganegaraan,
            alamat: guest.alamat,
            tamuLangganan: guest.tamuLangganan,
          },
          keterangan: `Mencatat tamu kunjungan: ${guest.nama}`,
        })
      } else {
        const existingGuest = await tx.guest.findUnique({ where: { id: selectedGuestId } })
        // Soft-deleted guests are removed from Data Tamu and cannot start a new stay.
        if (!existingGuest || existingGuest.deletedAt) {
          throw new HttpError('Data tamu tidak ditemukan', 404)
        }

        const candidateAddress = guestAlamat !== undefined ? guestAlamat : existingGuest.alamat
        const addressCheck = validateGuestAddress(candidateAddress, { required: true })
        if (!addressCheck.valid) throw new HttpError(addressCheck.error, 400)
        guest = existingGuest
        if (addressCheck.value !== existingGuest.alamat) {
          guest = await tx.guest.update({
            where: { id: selectedGuestId },
            data: { alamat: addressCheck.value },
          })
          await createAuditLogInTransaction(tx, {
            userId: auth.user.id,
            aksi: 'UPDATE',
            entitas: 'Guest',
            entitasId: guest.id,
            dataBefore: { alamat: existingGuest.alamat },
            dataAfter: { alamat: guest.alamat },
            keterangan: `Memperbarui alamat tamu: ${guest.nama}`,
          })
        }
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
          guestId: guest.id,
          createdById: auth.user.id,
        },
      })
      const actualCheckIn = walkIn ? new Date() : null
      const bukuTamu = await assignVisitBukuTamuNumberInTransaction(tx, {
        kunjunganId: visit.id,
        checkInAt: actualCheckIn ?? ci,
        resetPeriod:
          property?.bukuTamuResetPeriod === 'MONTHLY' ||
          property?.bukuTamuResetPeriod === 'NEVER'
            ? property.bukuTamuResetPeriod
            : 'YEARLY',
        startingNumber: property?.bukuTamuStartingNumber ?? 1,
      })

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

      const tariffs = await tx.roomTypeTariff.findMany({
        where: {
          roomTypeId: { in: rooms.map((room) => room.roomTypeId) },
          berlakuSejak: { lte: ci },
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
          nights: jumlahMalam,
          adults,
          children,
          discount: nomDiscount,
          over2RateMode: property?.over2RateMode === 'SURCHARGE' ? 'SURCHARGE' : 'REPLACEMENT',
          childrenCountTowardOver2: property?.childrenCountTowardOver2 ?? true,
        })
      } catch (error) {
        if (error instanceof Error) throw new HttpError(error.message, 400)
        throw error
      }
      if (isDiscountAboveFreeLimit(pricing.discount, pricing.subtotal) && !unlocked) {
        throw new HttpError(DISCOUNT_FINANCIAL_KEY_MESSAGE, 403)
      }

      const taxConfig = await getActiveTaxConfig(tx)
      const created: Array<{
        reservation: Awaited<ReturnType<typeof tx.reservation.create>>
        folio: Awaited<ReturnType<typeof tx.folio.create>>
        baseTotal: number
        totalDiskon: number
        subtotal: number
      }> = []

      for (const [index, assignedRoom] of rooms.entries()) {
        const roomPrice = pricing.rooms[index]

        const { baseTotal, totalDiskon, taxResult } = computeReservationTotals(
          {
            tarifPerMalam: roomPrice.ratePerNight,
            jumlahMalam,
            diskonNominal: roomPrice.discount || null,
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
            guestId: guest.id,
            roomId: assignedRoom.id,
            ratePlanId: null,
            tanggalCheckIn: ci,
            tanggalCheckOut: co,
            jumlahMalam,
            jumlahDewasa: adults,
            jumlahAnak: children,
            tarifPerMalam: roomPrice.ratePerNight,
            totalTarif: Math.round(taxResult.subtotal),
            totalPajak: Math.round(taxResult.pajak),
            totalServiceCharge: Math.round(taxResult.serviceCharge),
            totalKeseluruhan: Math.round(taxResult.total),
            sumberBooking,
            namaOta: namaOta || null,
            komisiOtaPct: commissionPct || null,
            status: finalStatus,
            diskonPct: null,
            diskonNominal: roomPrice.discount || null,
            alasanDiskon: roomPrice.discount > 0 ? discountReason : null,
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

        if (walkIn) {
          await tx.room.update({
            where: { id: assignedRoom.id },
            data: { status: 'TERISI' },
          })
          const perNightBase = Math.max(
            0,
            roomPrice.ratePerNight - discountForStayNight(roomPrice.discount, jumlahMalam, 0)
          )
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

        await createAuditLogInTransaction(tx, {
          userId: auth.user.id,
          aksi: 'CREATE',
          entitas: 'Reservation',
          entitasId: reservation.id,
          dataAfter: {
            kodeBooking: reservation.kodeBooking,
            guestId: reservation.guestId,
            roomId: reservation.roomId,
            kunjunganId: visit.id,
            status: reservation.status,
            totalKeseluruhan: Math.round(reservation.totalKeseluruhan),
            walkIn: Boolean(walkIn),
          },
          keterangan: `Membuat reservasi ${reservation.kodeBooking}${walkIn ? ' (Walk-In Check-In)' : ''}`,
        })
        if (totalDiskon > 0) {
          await createAuditLogInTransaction(tx, {
            userId: auth.user.id,
            aksi: 'CREATE',
            entitas: 'ReservationDiscount',
            entitasId: reservation.id,
            dataAfter: {
              reservationId: reservation.id,
              amount: totalDiskon,
              reason: discountReason,
              userId: auth.user.id,
            },
            keterangan: `Potongan harga reservasi ${reservation.kodeBooking}: Rp ${totalDiskon}`,
          })
        }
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

      return {
        visit: {
          ...visit,
          nomorBukuTamu: bukuTamu.nomorBukuTamu,
          bukuTamuPeriode: bukuTamu.bukuTamuPeriode,
        },
        created,
        guest,
      }
    })

    const first = result.created[0]
    const reservations = result.created.map((item) => ({
      ...item.reservation,
      guest: maskGuestIdentity(result.guest),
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
