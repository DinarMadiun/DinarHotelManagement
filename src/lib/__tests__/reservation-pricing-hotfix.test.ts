import { describe, expect, it } from 'vitest'
import {
  calculateReservationRoomPrices,
  discountForStayNight,
} from '../reservation-pricing'
import { isDiscountAboveFreeLimit } from '../policy'
import { formatRentangTanggalWib } from '../format'

const TARIFFS = {
  Ekonomi: { tarifDasar: 80000, tarifLebih2Tamu: 110000 },
  Standar: { tarifDasar: 100000, tarifLebih2Tamu: 150000 },
  VIP: { tarifDasar: 180000, tarifLebih2Tamu: 220000 },
}

function room(
  nomor: string,
  roomTypeNama: keyof typeof TARIFFS,
  id = `room-${nomor}`
) {
  return {
    id,
    nomor,
    roomTypeId: roomTypeNama,
    roomTypeNama,
    tariff: TARIFFS[roomTypeNama],
  }
}

function price(
  rooms: ReturnType<typeof room>[],
  adults: number,
  children: number,
  nights: number,
  discount = 0
) {
  return calculateReservationRoomPrices({
    rooms,
    adults,
    children,
    nights,
    discount,
    over2RateMode: 'REPLACEMENT',
    childrenCountTowardOver2: true,
  })
}

describe('reservation pricing hotfix', () => {
  it('uses the production RoomTypeTariff values for guest count and nights', () => {
    expect(price([room('11', 'Ekonomi')], 2, 0, 2).total).toBe(160000)
    expect(price([room('11', 'Ekonomi')], 3, 0, 2).total).toBe(220000)
    expect(price([room('01', 'VIP')], 2, 0, 1).total).toBe(180000)
    expect(price([room('18', 'Standar')], 3, 0, 2).total).toBe(300000)
    expect(price([room('15', 'Ekonomi'), room('17', 'Ekonomi')], 2, 0, 1).total).toBe(160000)
  })

  it('fails with a clear error if any selected room has no tariff', () => {
    expect(() =>
      calculateReservationRoomPrices({
        rooms: [{ ...room('15', 'Ekonomi'), tariff: null }],
        adults: 2,
        children: 0,
        nights: 1,
        discount: 0,
        over2RateMode: 'REPLACEMENT',
        childrenCountTowardOver2: true,
      })
    ).toThrow('Tarif kamar 15 (Ekonomi) belum tersedia.')
  })

  it('allocates multi-room discounts proportionally with the payment anchor remainder', () => {
    const result = price(
      [room('17', 'Ekonomi'), room('15', 'Ekonomi')],
      2,
      0,
      1,
      32001
    )
    expect(result.rooms).toMatchObject([
      { roomNumber: '15', subtotal: 80000, discount: 16001, total: 63999 },
      { roomNumber: '17', subtotal: 80000, discount: 16000, total: 64000 },
    ])
    expect(result.total).toBe(127999)
  })

  it('applies each whole-Rupiah stay discount exactly once to nightly folio charges', () => {
    const result = price([room('15', 'Ekonomi')], 2, 0, 2, 32001)
    const nightCharges = [0, 1].map(
      (night) =>
        result.rooms[0].ratePerNight -
        discountForStayNight(result.rooms[0].discount, result.nights, night)
    )
    expect(nightCharges).toEqual([63999, 64000])
    expect(nightCharges.reduce((sum, amount) => sum + amount, 0)).toBe(result.total)
  })

  it('enforces the 20 percent key threshold and rejects discounts beyond subtotal', () => {
    expect(isDiscountAboveFreeLimit(32000, 160000)).toBe(false)
    expect(isDiscountAboveFreeLimit(32001, 160000)).toBe(true)
    expect(() => price([room('15', 'Ekonomi')], 2, 0, 2, 160001)).toThrow(
      'Potongan harga tidak boleh melebihi subtotal reservasi.'
    )
    expect(() => price([room('15', 'Ekonomi')], 2, 0, 2, -1)).toThrow(
      'Nominal potongan harus berupa bilangan bulat Rupiah yang valid.'
    )
    expect(() => price([room('15', 'Ekonomi')], 2, 0, 2, 1.5)).toThrow(
      'Nominal potongan harus berupa bilangan bulat Rupiah yang valid.'
    )
  })

  it('formats the stay range in Indonesian and WIB', () => {
    expect(formatRentangTanggalWib('2026-12-05', '2026-12-07', 2)).toBe(
      'Sabtu, 5 Des 2026 → Senin, 7 Des 2026 (2 malam)'
    )
  })
})
