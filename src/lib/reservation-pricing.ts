import { allocateWholeRupiahProportionally } from './room-price-allocation'

export interface RoomTypeTariffInput {
  tarifDasar: number
  tarifLebih2Tamu: number
  jumlahDewasa: number
  jumlahAnak: number
  over2RateMode: 'REPLACEMENT' | 'SURCHARGE'
  childrenCountTowardOver2: boolean
}

export interface ReservationPricingRoomInput {
  id: string
  nomor: string
  roomTypeId: string
  roomTypeNama: string
  tariff: Pick<RoomTypeTariffInput, 'tarifDasar' | 'tarifLebih2Tamu'> | null
}

export interface ReservationPricingRoom {
  roomId: string
  roomNumber: string
  roomTypeId: string
  roomTypeName: string
  ratePerNight: number
  nights: number
  subtotal: number
  discount: number
  total: number
}

export interface ReservationPricing {
  nights: number
  subtotal: number
  discount: number
  total: number
  rooms: ReservationPricingRoom[]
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

export function calculateReservationRoomPrices(input: {
  rooms: ReservationPricingRoomInput[]
  nights: number
  adults: number
  children: number
  discount: number
  over2RateMode: 'REPLACEMENT' | 'SURCHARGE'
  childrenCountTowardOver2: boolean
}): ReservationPricing {
  if (input.rooms.length === 0) {
    throw new Error('Pilih setidaknya satu kamar untuk menghitung tarif reservasi.')
  }
  if (!Number.isSafeInteger(input.nights) || input.nights < 1) {
    throw new Error('Jumlah malam harus berupa bilangan bulat positif.')
  }
  if (!Number.isSafeInteger(input.discount) || input.discount < 0) {
    throw new Error('Nominal potongan harus berupa bilangan bulat Rupiah yang valid.')
  }

  const roomPrices = [...input.rooms]
    .sort((a, b) => a.nomor.localeCompare(b.nomor, 'id-ID', { numeric: true }))
    .map((room) => {
      if (!room.tariff) {
        throw new Error(`Tarif kamar ${room.nomor} (${room.roomTypeNama}) belum tersedia.`)
      }
      const ratePerNight = calculateRoomTypeTariff({
        ...room.tariff,
        jumlahDewasa: input.adults,
        jumlahAnak: input.children,
        over2RateMode: input.over2RateMode,
        childrenCountTowardOver2: input.childrenCountTowardOver2,
      })
      const subtotal = ratePerNight * input.nights
      if (!Number.isSafeInteger(subtotal)) {
        throw new RangeError(`Subtotal kamar ${room.nomor} melewati batas nilai yang didukung.`)
      }
      return {
        roomId: room.id,
        roomNumber: room.nomor,
        roomTypeId: room.roomTypeId,
        roomTypeName: room.roomTypeNama,
        ratePerNight,
        nights: input.nights,
        subtotal,
      }
    })

  const subtotal = roomPrices.reduce((sum, room) => sum + room.subtotal, 0)
  if (!Number.isSafeInteger(subtotal)) {
    throw new RangeError('Total reservasi melewati batas nilai Rupiah yang didukung.')
  }
  if (input.discount > subtotal) {
    throw new Error('Potongan harga tidak boleh melebihi subtotal reservasi.')
  }

  const allocations = allocateWholeRupiahProportionally(
    input.discount,
    roomPrices.map((room) => ({
      id: room.roomId,
      roomNumber: room.roomNumber,
      amount: room.subtotal,
    }))
  )
  const discountByRoom = new Map(
    allocations.map((allocation) => [allocation.id, allocation.allocatedAmount])
  )
  const rooms = roomPrices.map((room) => {
    const discount = discountByRoom.get(room.roomId) ?? 0
    return { ...room, discount, total: room.subtotal - discount }
  })

  return {
    nights: input.nights,
    subtotal,
    discount: input.discount,
    total: subtotal - input.discount,
    rooms,
  }
}

export function discountForStayNight(
  totalDiscount: number,
  nights: number,
  nightIndex: number
): number {
  if (
    !Number.isSafeInteger(totalDiscount) ||
    totalDiscount < 0 ||
    !Number.isSafeInteger(nights) ||
    nights < 1 ||
    !Number.isSafeInteger(nightIndex) ||
    nightIndex < 0 ||
    nightIndex >= nights
  ) {
    throw new TypeError('Discount and night index must be valid whole-number values.')
  }

  const baseDiscount = Math.floor(totalDiscount / nights)
  const remainder = totalDiscount % nights
  return baseDiscount + (nightIndex < remainder ? 1 : 0)
}
