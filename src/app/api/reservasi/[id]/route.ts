import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'
import { requireSameOrigin } from '@/lib/csrf'
import { projectReservationResponse } from '@/lib/financial-fields'
import {
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import { hitungJumlahMalam } from '@/lib/format'
import { validateGuestAddress } from '@/lib/guest-validation'
import { assignVisitBukuTamuNumberInTransaction } from '@/lib/sequence-number'
import {
  HttpError,
  calculateLateCheckOutFee,
  calculateRoomTypeTariff,
  computeReservationTotals,
  findRoomConflict,
  getActiveTaxConfig,
  maskGuestIdentity,
  recalculateFolio,
} from '@/lib/reservasi-folio'
import { ensurePrismaReservationKunjungan } from '@/lib/visit-folio'
import { isAllowedPaymentMethod } from '@/lib/cash-basis'
import { isAfterNoonWib } from '@/lib/wib-time'
import { hasTariffOverride } from '@/lib/reservation-input'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authorizeApi('reservasi.read')
  if (auth.error) return auth.error

  try {
    const unlocked = await isFinancialUnlocked(
      auth.user,
      _request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    const { id } = await params
    const reservation = await prisma.reservation.findUnique({
      where: { id },
      include: {
        guest: true,
        room: { include: { roomType: true } },
        ratePlan: true,
        folio: {
          include: {
            charges: { orderBy: { createdAt: 'asc' } },
            payments: { orderBy: { createdAt: 'asc' } },
          },
        },
      },
    })

    if (!reservation) {
      return NextResponse.json({ error: 'Reservasi tidak ditemukan' }, { status: 404 })
    }

    return NextResponse.json(projectReservationResponse({
      reservation: {
        ...reservation,
        guest: maskGuestIdentity(reservation.guest),
      },
    }, unlocked))
  } catch (err) {
    return handleApiError(err, 'GET /api/reservasi/[id]')
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  const auth = await authorizeApi('reservasi.write')
  if (auth.error) return auth.error

  try {
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    const { id } = await params
    const body = await request.json()
    if (hasTariffOverride(body)) {
      return NextResponse.json({ error: 'Override tarif per malam tidak diperbolehkan' }, { status: 400 })
    }
    const { action } = body
    if (
      action === 'CHECK_OUT' &&
      body.lateCheckOutDecision === 'WAIVE' &&
      !unlocked
    ) {
      return NextResponse.json({ error: FINANCIAL_LOCKED_MESSAGE }, { status: 403 })
    }

    if (!action) {
      return NextResponse.json({ error: 'Parameter action wajib diisi' }, { status: 400 })
    }
    if (action === 'WAIVE_LATE_CHECKOUT') {
      return NextResponse.json(
        { error: 'Pembebasan biaya late check-out dilakukan saat proses check-out.' },
        { status: 400 }
      )
    }

    const existing = await prisma.reservation.findUnique({
      where: { id },
      include: {
        guest: true,
        room: true,
        folio: true,
      },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Reservasi tidak ditemukan' }, { status: 404 })
    }

    const dataBefore = {
      status: existing.status,
      roomId: existing.roomId,
      tanggalCheckOut: existing.tanggalCheckOut,
      jumlahMalam: existing.jumlahMalam,
      totalKeseluruhan: existing.totalKeseluruhan,
    }

    let keterangan = ''

    const updated = await prisma.$transaction(async (tx) => {
      switch (action) {
        case 'CHECK_IN': {
          if (!['CONFIRMED', 'TENTATIVE'].includes(existing.status)) {
            throw new HttpError(
              `Reservasi dengan status ${existing.status} tidak dapat check-in`,
              400
            )
          }

          const candidateAddress =
            body.guestAlamat !== undefined ? body.guestAlamat : existing.guest?.alamat
          const addressCheck = validateGuestAddress(candidateAddress, { required: true })
          if (!addressCheck.valid) {
            throw new HttpError(addressCheck.error, 400)
          }

          if (body.guestAlamat !== undefined && addressCheck.value !== existing.guest?.alamat) {
            await tx.guest.update({
              where: { id: existing.guestId },
              data: { alamat: addressCheck.value },
            })
          }

          const targetRoomId: string | undefined = body.roomId || existing.roomId || undefined
          if (!targetRoomId) {
            throw new HttpError('Kamar wajib dipilih untuk proses check-in', 400)
          }

          const room = await tx.room.findUnique({
            where: { id: targetRoomId },
            include: { roomType: true },
          })
          if (!room || !room.aktif) {
            throw new HttpError('Kamar tidak ditemukan atau tidak aktif', 404)
          }
          if (room.status === 'OUT_OF_ORDER') {
            throw new HttpError('Kamar sedang Out of Order', 400)
          }
          if (room.status === 'TERISI') {
            throw new HttpError('Kamar sedang terisi oleh tamu lain', 409)
          }

          const conflict = await findRoomConflict(
            tx,
            targetRoomId,
            existing.tanggalCheckIn,
            existing.tanggalCheckOut,
            existing.id
          )
          if (conflict) {
            throw new HttpError(
              `Kamar memiliki reservasi bentrok (${conflict.kodeBooking})`,
              409
            )
          }

          const property = await tx.property.findFirst({
            select: {
              over2RateMode: true,
              childrenCountTowardOver2: true,
              bukuTamuResetPeriod: true,
              bukuTamuStartingNumber: true,
            },
          })
          const tariff = await tx.roomTypeTariff.findFirst({
            where: {
              roomTypeId: room.roomTypeId,
              berlakuSejak: { lte: existing.tanggalCheckIn },
            },
            orderBy: { berlakuSejak: 'desc' },
          })
          if (!tariff) {
            throw new HttpError(`Tarif untuk kamar ${room.nomor} belum tersedia`, 400)
          }
          const tarifPerMalam = calculateRoomTypeTariff({
            tarifDasar: tariff.tarifDasar,
            tarifLebih2Tamu: tariff.tarifLebih2Tamu,
            jumlahDewasa: existing.jumlahDewasa,
            jumlahAnak: existing.jumlahAnak,
            over2RateMode:
              property?.over2RateMode === 'SURCHARGE' ? 'SURCHARGE' : 'REPLACEMENT',
            childrenCountTowardOver2: property?.childrenCountTowardOver2 ?? true,
          })
          const taxConfig = await getActiveTaxConfig(tx)
          const { taxResult } = computeReservationTotals(
            {
              tarifPerMalam,
              jumlahMalam: existing.jumlahMalam,
              diskonPct: existing.diskonPct,
              diskonNominal: existing.diskonNominal,
              extraBed: existing.extraBed,
              biayaExtraBed: existing.biayaExtraBed,
              biayaTambahan: existing.biayaTambahan,
            },
            taxConfig
          )

          const kunjungan = await ensurePrismaReservationKunjungan(
            tx,
            existing.id,
            auth.user.id
          )
          const visitNumber = await tx.kunjungan.findUnique({
            where: { id: kunjungan.id },
            select: { nomorBukuTamu: true },
          })
          const checkedInAt = new Date()
          if (visitNumber?.nomorBukuTamu === null || visitNumber?.nomorBukuTamu === undefined) {
            await assignVisitBukuTamuNumberInTransaction(tx, {
              kunjunganId: kunjungan.id,
              checkInAt: checkedInAt,
              resetPeriod:
                property?.bukuTamuResetPeriod === 'MONTHLY' ||
                property?.bukuTamuResetPeriod === 'NEVER'
                  ? property.bukuTamuResetPeriod
                  : 'YEARLY',
              startingNumber: property?.bukuTamuStartingNumber ?? 1,
            })
          }

          await tx.room.update({
            where: { id: targetRoomId },
            data: { status: 'TERISI' },
          })

          keterangan = `Check-in reservasi ${existing.kodeBooking} ke kamar ${room.nomor}`
          return tx.reservation.update({
            where: { id },
            data: {
              roomId: targetRoomId,
              status: 'CHECKED_IN',
              actualCheckIn: checkedInAt,
              tarifPerMalam,
              totalTarif: Math.round(taxResult.subtotal),
              totalPajak: Math.round(taxResult.pajak),
              totalServiceCharge: Math.round(taxResult.serviceCharge),
              totalKeseluruhan: Math.round(taxResult.total),
            },
            include: {
              guest: true,
              room: { include: { roomType: true } },
              ratePlan: true,
              folio: true,
            },
          })
        }

        case 'CHECK_OUT': {
          if (existing.status !== 'CHECKED_IN') {
            throw new HttpError('Hanya tamu berstatus CHECKED_IN yang dapat check-out', 400)
          }

          const checkoutAt = new Date()
          const lateCheckOutDecision = body.lateCheckOutDecision
          let checkoutFolioId = existing.folio?.id
          let lateCheckOutWaiver: {
            fee: number
            reason: string
          } | null = null

          if (isAfterNoonWib(checkoutAt)) {
            if (lateCheckOutDecision !== 'CHARGE' && lateCheckOutDecision !== 'WAIVE') {
              throw new HttpError(
                'Setelah pukul 12:00 WIB, pilih CHARGE atau WAIVE untuk biaya late check-out.',
                400,
                'LATE_CHECKOUT_DECISION_REQUIRED'
              )
            }

            const fee = calculateLateCheckOutFee(existing.tarifPerMalam)
            if (!checkoutFolioId) {
              const folio = await tx.folio.create({
                data: { reservationId: existing.id, status: 'OPEN' },
              })
              checkoutFolioId = folio.id
            }

            const priorFee = await tx.folioCharge.findFirst({
              where: {
                folioId: checkoutFolioId,
                kategori: 'LATE_CHECKOUT',
                isVoid: false,
              },
              select: { id: true },
            })
            if (lateCheckOutDecision === 'WAIVE') {
              if (priorFee) {
                throw new HttpError(
                  'Biaya late check-out sudah dicatat; lakukan void melalui folio bila perlu.',
                  400
                )
              }
              if (!unlocked) throw new HttpError(FINANCIAL_LOCKED_MESSAGE, 403)
              const reason = typeof body.alasan === 'string' ? body.alasan.trim() : ''
              if (!reason) {
                throw new HttpError('Alasan pembebasan biaya late check-out wajib diisi', 400)
              }
              lateCheckOutWaiver = { fee, reason }
              await tx.auditLog.create({
                data: {
                  userId: auth.user.id,
                  aksi: 'WAIVE',
                  entitas: 'Reservation',
                  entitasId: id,
                  dataAfter: JSON.stringify({
                    lateCheckOutWaivedFee: fee,
                    lateCheckOutWaivedReason: reason,
                    lateCheckOutWaivedAt: checkoutAt.toISOString(),
                  }),
                  keterangan: `Membebaskan biaya late check-out reservasi ${existing.kodeBooking}: ${reason}`,
                },
              })
            } else if (!priorFee) {
              const metode =
                typeof body.paymentMetode === 'string' ? body.paymentMetode.trim() : ''
              if (!metode) {
                throw new HttpError('Metode pembayaran biaya late check-out wajib diisi', 400)
              }
              if (!isAllowedPaymentMethod(metode)) {
                throw new HttpError(
                  'Metode pembayaran baru harus Tunai, Transfer, atau RedDoorz',
                  400
                )
              }
              const feeCharge = await tx.folioCharge.create({
                data: {
                  folioId: checkoutFolioId,
                  tanggal: checkoutAt,
                  kategori: 'LATE_CHECKOUT',
                  deskripsi: `Biaya late check-out reservasi ${existing.kodeBooking}`,
                  nominal: fee,
                  pajak: 0,
                  serviceCharge: 0,
                  total: fee,
                  createdById: auth.user.id,
                },
              })
              await tx.payment.create({
                data: {
                  folioId: checkoutFolioId,
                  tanggal: checkoutAt,
                  metode,
                  nominal: fee,
                  keterangan: `Pembayaran biaya late check-out ${existing.kodeBooking}`,
                  createdById: auth.user.id,
                },
              })
              await tx.auditLog.create({
                data: {
                  userId: auth.user.id,
                  aksi: 'CREATE',
                  entitas: 'FolioCharge',
                  entitasId: feeCharge.id,
                  dataAfter: JSON.stringify({ nominal: fee, total: fee, kategori: 'LATE_CHECKOUT' }),
                  keterangan: `Mencatat biaya late check-out reservasi ${existing.kodeBooking}`,
                },
              })
            }
          }

          if (existing.roomId) {
            await tx.room.update({
              where: { id: existing.roomId },
              data: { status: 'TERSEDIA' },
            })
          }

          if (checkoutFolioId) {
            const refreshedFolio = await recalculateFolio(tx, checkoutFolioId)
            if (refreshedFolio.balance <= 0) {
              await tx.folio.update({
                where: { id: checkoutFolioId },
                data: { status: 'CLOSED' },
              })
            }
          }

          keterangan = `Check-out reservasi ${existing.kodeBooking}`
          return tx.reservation.update({
            where: { id },
            data: {
              status: 'CHECKED_OUT',
              actualCheckOut: checkoutAt,
              ...(lateCheckOutWaiver
                ? {
                    lateCheckOutWaivedFee: lateCheckOutWaiver.fee,
                    lateCheckOutWaivedReason: lateCheckOutWaiver.reason,
                    lateCheckOutWaivedAt: checkoutAt,
                    lateCheckOutWaivedById: auth.user.id,
                  }
                : {}),
            },
            include: {
              guest: true,
              room: { include: { roomType: true } },
              ratePlan: true,
              folio: true,
            },
          })
        }

        case 'MOVE_ROOM': {
          if (!['CONFIRMED', 'CHECKED_IN'].includes(existing.status)) {
            throw new HttpError(
              `Reservasi dengan status ${existing.status} tidak dapat pindah kamar`,
              400
            )
          }

          const newRoomId: string | undefined = body.newRoomId
          if (!newRoomId) {
            throw new HttpError('Kamar tujuan (newRoomId) wajib diisi', 400)
          }
          if (newRoomId === existing.roomId) {
            throw new HttpError('Kamar tujuan sama dengan kamar saat ini', 400)
          }

          const newRoom = await tx.room.findUnique({ where: { id: newRoomId } })
          if (!newRoom || !newRoom.aktif) {
            throw new HttpError('Kamar tujuan tidak ditemukan atau tidak aktif', 404)
          }
          if (newRoom.status === 'OUT_OF_ORDER') {
            throw new HttpError('Kamar tujuan sedang Out of Order', 400)
          }
          if (existing.status === 'CHECKED_IN' && newRoom.status === 'TERISI') {
            throw new HttpError('Kamar tujuan sedang terisi', 409)
          }

          const conflict = await findRoomConflict(
            tx,
            newRoomId,
            existing.tanggalCheckIn,
            existing.tanggalCheckOut,
            existing.id
          )
          if (conflict) {
            throw new HttpError(
              `Kamar tujuan memiliki reservasi bentrok (${conflict.kodeBooking})`,
              409
            )
          }

          if (existing.roomId) {
            await tx.room.update({
              where: { id: existing.roomId },
              data: { status: 'TERSEDIA' },
            })
          }

          if (existing.status === 'CHECKED_IN') {
            await tx.room.update({
              where: { id: newRoomId },
              data: { status: 'TERISI' },
            })
          }

          keterangan = `Pindah kamar reservasi ${existing.kodeBooking} ke kamar ${newRoom.nomor}`
          return tx.reservation.update({
            where: { id },
            data: { roomId: newRoomId },
            include: {
              guest: true,
              room: { include: { roomType: true } },
              ratePlan: true,
              folio: true,
            },
          })
        }

        case 'CANCEL': {
          if (['CHECKED_OUT', 'CANCELLED'].includes(existing.status)) {
            throw new HttpError(
              `Reservasi dengan status ${existing.status} tidak dapat dibatalkan`,
              400
            )
          }

          if (existing.roomId && existing.status === 'CHECKED_IN') {
            await tx.room.update({
              where: { id: existing.roomId },
              data: { status: 'TERSEDIA' },
            })
          }

          const alasanBatal = body.alasanBatal ? String(body.alasanBatal).trim() : null
          keterangan = `Membatalkan reservasi ${existing.kodeBooking}${alasanBatal ? `: ${alasanBatal}` : ''}`
          return tx.reservation.update({
            where: { id },
            data: {
              status: 'CANCELLED',
              alasanBatal,
            },
            include: {
              guest: true,
              room: { include: { roomType: true } },
              ratePlan: true,
              folio: true,
            },
          })
        }

        case 'NO_SHOW': {
          if (!['CONFIRMED', 'TENTATIVE'].includes(existing.status)) {
            throw new HttpError(
              `Reservasi dengan status ${existing.status} tidak dapat ditandai NO_SHOW`,
              400
            )
          }

          if (existing.roomId && existing.room?.status === 'TERISI') {
            await tx.room.update({
              where: { id: existing.roomId },
              data: { status: 'TERSEDIA' },
            })
          }

          keterangan = `Menandai reservasi ${existing.kodeBooking} sebagai NO_SHOW`
          return tx.reservation.update({
            where: { id },
            data: { status: 'NO_SHOW' },
            include: {
              guest: true,
              room: { include: { roomType: true } },
              ratePlan: true,
              folio: true,
            },
          })
        }

        case 'EXTEND': {
          if (!['TENTATIVE', 'CONFIRMED', 'CHECKED_IN'].includes(existing.status)) {
            throw new HttpError(
              `Reservasi dengan status ${existing.status} tidak dapat diperpanjang`,
              400
            )
          }

          if (!body.tanggalCheckOut) {
            throw new HttpError('Tanggal check-out baru wajib diisi', 400)
          }

          const newCo = new Date(body.tanggalCheckOut)
          if (Number.isNaN(newCo.getTime())) {
            throw new HttpError('Format tanggal check-out tidak valid', 400)
          }

          const jumlahMalam = hitungJumlahMalam(existing.tanggalCheckIn, newCo)
          if (jumlahMalam <= 0) {
            throw new HttpError('Tanggal check-out baru harus setelah tanggal check-in', 400)
          }

          if (existing.roomId) {
            const conflict = await findRoomConflict(
              tx,
              existing.roomId,
              existing.tanggalCheckIn,
              newCo,
              existing.id
            )
            if (conflict) {
              throw new HttpError(
                `Perpanjangan bentrok dengan reservasi ${conflict.kodeBooking}`,
                409
              )
            }
          }

          const taxConfig = await getActiveTaxConfig(tx)
          const { taxResult } = computeReservationTotals(
            {
              tarifPerMalam: existing.tarifPerMalam,
              jumlahMalam,
              diskonPct: existing.diskonPct,
              diskonNominal: existing.diskonNominal,
              extraBed: existing.extraBed,
              biayaExtraBed: existing.biayaExtraBed,
              biayaTambahan: existing.biayaTambahan,
            },
            taxConfig
          )

          keterangan = `Memperpanjang menginap ${existing.kodeBooking} menjadi ${jumlahMalam} malam`
          return tx.reservation.update({
            where: { id },
            data: {
              tanggalCheckOut: newCo,
              jumlahMalam,
              totalTarif: taxResult.subtotal,
              totalPajak: taxResult.pajak,
              totalServiceCharge: taxResult.serviceCharge,
              totalKeseluruhan: taxResult.total,
            },
            include: {
              guest: true,
              room: { include: { roomType: true } },
              ratePlan: true,
              folio: true,
            },
          })
        }

        default:
          throw new HttpError(`Action tidak dikenal: ${action}`, 400)
      }
    })

    await createAuditLog({
      userId: auth.user.id,
      aksi: 'UPDATE',
      entitas: 'Reservation',
      entitasId: id,
      dataBefore,
      dataAfter: {
        status: updated.status,
        roomId: updated.roomId,
        tanggalCheckOut: updated.tanggalCheckOut,
        jumlahMalam: updated.jumlahMalam,
        totalKeseluruhan: updated.totalKeseluruhan,
      },
      keterangan,
    })

    return NextResponse.json(projectReservationResponse({
      reservation: {
        ...updated,
        guest: maskGuestIdentity(updated.guest),
      },
    }, unlocked))
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json(
        { error: err.message, ...(err.code ? { code: err.code } : {}) },
        { status: err.status }
      )
    }
    return handleApiError(err, 'PUT /api/reservasi/[id]')
  }
}
