import { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { calculateTaxAndService, TaxCalculationResult } from './calculations'
import { decryptText } from './crypto'
import { maskIdentitas } from './format'

export type DbClient = Prisma.TransactionClient | typeof prisma

export class HttpError extends Error {
  status: number
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface ActiveTaxSettings {
  pajakDaerahPct: number
  serviceChargePct: number
  modeHarga: 'INCLUSIVE' | 'EXCLUSIVE'
}

/**
 * Mengambil konfigurasi pajak & service charge aktif terbaru.
 */
export async function getActiveTaxConfig(db: DbClient = prisma): Promise<ActiveTaxSettings> {
  const config = await db.taxConfig.findFirst({
    where: { aktif: true },
    orderBy: { berlakuSejak: 'desc' },
  })
  return {
    pajakDaerahPct: 0,
    serviceChargePct: 0,
    modeHarga: config?.modeHarga === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE',
  }
}

export interface RoomTypeTariffInput {
  tarifDasar: number
  tarifLebih2Tamu: number
  jumlahDewasa: number
  jumlahAnak: number
  over2RateMode: 'REPLACEMENT' | 'SURCHARGE'
  childrenCountTowardOver2: boolean
}

export function calculateRoomTypeTariff(input: RoomTypeTariffInput): number {
  const baseRate = Math.round(input.tarifDasar)
  const overTwoRate = Math.round(input.tarifLebih2Tamu)
  if (
    !Number.isSafeInteger(baseRate) ||
    !Number.isSafeInteger(overTwoRate) ||
    !Number.isSafeInteger(input.jumlahDewasa) ||
    !Number.isSafeInteger(input.jumlahAnak) ||
    input.jumlahDewasa < 0 ||
    input.jumlahAnak < 0
  ) {
    throw new TypeError('Tarif kamar and guest counts must be finite numbers.')
  }

  const guestCount =
    input.jumlahDewasa +
    (input.childrenCountTowardOver2 ? input.jumlahAnak : 0)
  if (guestCount <= 2) return Math.max(0, baseRate)
  return Math.max(
    0,
    Math.round(
      input.over2RateMode === 'SURCHARGE' ? baseRate + overTwoRate : overTwoRate
    )
  )
}

export function calculateLateCheckOutFee(roomBase: number): number {
  const roundedBase = Math.round(roomBase)
  if (!Number.isSafeInteger(roundedBase) || roundedBase < 0) {
    throw new TypeError('roomBase must be a non-negative safe Rupiah amount.')
  }
  return Math.round((roundedBase * 10) / 100)
}

/**
 * Menyamarkan nomor identitas tamu agar data sensitif tidak terekspos di API.
 */
export function maskGuestIdentity<T extends { nomorIdentitas?: string | null }>(
  guest: T | null | undefined
): T | null | undefined {
  if (!guest) return guest
  if (!guest.nomorIdentitas) return { ...guest, nomorIdentitas: null }
  const plain = decryptText(guest.nomorIdentitas)
  return {
    ...guest,
    nomorIdentitas: maskIdentitas(plain),
  }
}

/**
 * Mengecek apakah kamar tersedia pada rentang tanggal [checkIn, checkOut)
 * (tidak ada reservasi CONFIRMED/CHECKED_IN yang bertumpukan).
 */
export async function findRoomConflict(
  db: DbClient,
  roomId: string,
  checkIn: Date,
  checkOut: Date,
  excludeReservationId?: string
) {
  return db.reservation.findFirst({
    where: {
      roomId,
      ...(excludeReservationId ? { id: { not: excludeReservationId } } : {}),
      status: { in: ['CONFIRMED', 'CHECKED_IN'] },
      tanggalCheckIn: { lt: checkOut },
      tanggalCheckOut: { gt: checkIn },
    },
    select: { id: true, kodeBooking: true, status: true },
  })
}

export interface ReservationPriceInput {
  tarifPerMalam: number
  jumlahMalam: number
  diskonPct?: number | null
  diskonNominal?: number | null
  extraBed?: boolean
  biayaExtraBed?: number | null
  biayaTambahan?: number | null
}

export interface ReservationPriceBreakdown {
  baseTotal: number
  totalDiskon: number
  taxResult: TaxCalculationResult
}

/**
 * Menghitung total tarif kamar, diskon, biaya tambahan, pajak, dan service charge.
 */
export function computeReservationTotals(
  input: ReservationPriceInput,
  taxConfig: ActiveTaxSettings
): ReservationPriceBreakdown {
  const tarifPerMalam = Math.round(input.tarifPerMalam)
  if (
    !Number.isSafeInteger(tarifPerMalam) ||
    tarifPerMalam < 0 ||
    !Number.isSafeInteger(input.jumlahMalam) ||
    input.jumlahMalam < 1
  ) {
    throw new TypeError('Tariff and stay length must be valid whole-number values.')
  }
  const baseTotal = Math.round(tarifPerMalam * input.jumlahMalam)
  if (!Number.isSafeInteger(baseTotal)) {
    throw new RangeError('Reservation base total exceeds the supported Rupiah range.')
  }
  const diskonPct = input.diskonPct == null ? 0 : Number(input.diskonPct)
  const diskonNominal =
    input.diskonNominal == null ? 0 : Math.round(Number(input.diskonNominal))
  if (
    !Number.isFinite(diskonPct) ||
    diskonPct < 0 ||
    diskonPct > 100 ||
    !Number.isSafeInteger(diskonNominal) ||
    diskonNominal < 0
  ) {
    throw new TypeError('Reservation discount values are invalid.')
  }

  const potonganPct = diskonPct > 0 ? Math.round(baseTotal * (diskonPct / 100)) : 0
  const totalDiskon = Math.round(potonganPct + diskonNominal)

  const suppliedExtraBedFee =
    input.biayaExtraBed == null ? 0 : Math.round(Number(input.biayaExtraBed))
  const otherExtraFee =
    input.biayaTambahan == null ? 0 : Math.round(Number(input.biayaTambahan))
  if (
    !Number.isSafeInteger(suppliedExtraBedFee) ||
    suppliedExtraBedFee < 0 ||
    !Number.isSafeInteger(otherExtraFee) ||
    otherExtraFee < 0
  ) {
    throw new TypeError('Additional charges must be non-negative whole Rupiah amounts.')
  }
  const extraBedFee = input.extraBed ? suppliedExtraBedFee : 0

  const taxableBase = Math.round(
    Math.max(0, baseTotal - totalDiskon + extraBedFee + otherExtraFee)
  )
  if (!Number.isSafeInteger(taxableBase)) {
    throw new RangeError('Reservation total exceeds the supported Rupiah range.')
  }
  const taxResult = calculateTaxAndService({
    baseAmount: taxableBase,
    pajakDaerahPct: taxConfig.pajakDaerahPct,
    serviceChargePct: taxConfig.serviceChargePct,
    modeHarga: taxConfig.modeHarga,
  })

  return { baseTotal, totalDiskon, taxResult }
}

/**
 * Menghitung ulang totalCharge, totalPayment, dan balance pada Folio
 * berdasarkan item charge dan payment yang tidak di-void.
 */
export async function recalculateFolio(db: DbClient, folioId: string) {
  const [chargeAgg, paymentAgg] = await Promise.all([
    db.folioCharge.aggregate({
      where: { folioId, isVoid: false },
      _sum: { total: true },
    }),
    db.payment.aggregate({
      where: { folioId, isVoid: false },
      _sum: { nominal: true },
    }),
  ])

  const totalCharge = Math.round(chargeAgg._sum.total ?? 0)
  const totalPayment = Math.round(paymentAgg._sum.nominal ?? 0)
  const balance = totalCharge - totalPayment

  return db.folio.update({
    where: { id: folioId },
    data: { totalCharge, totalPayment, balance },
  })
}

/**
 * Membuat kode unik dengan prefix (mis. RES-..., FOL-...).
 */
export function generateReferenceCode(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase()
  const rand = Math.random().toString(36).substring(2, 5).toUpperCase()
  return `${prefix}-${ts}${rand}`
}
