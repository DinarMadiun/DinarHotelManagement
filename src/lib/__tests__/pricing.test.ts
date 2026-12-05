import { describe, expect, it } from 'vitest'
import {
  calculateLateCheckOutFee,
  calculateRoomTypeTariff,
  computeReservationTotals,
} from '../reservasi-folio'

describe('M3 Din.Ar pricing', () => {
  it('uses the base rate for up to two guests and the replacement tariff above two', () => {
    const shared = {
      tarifDasar: 125000.4,
      tarifLebih2Tamu: 175000.6,
      jumlahDewasa: 2,
      jumlahAnak: 1,
      childrenCountTowardOver2: true,
    }

    expect(
      calculateRoomTypeTariff({ ...shared, over2RateMode: 'REPLACEMENT' })
    ).toBe(175001)
    expect(
      calculateRoomTypeTariff({
        ...shared,
        over2RateMode: 'SURCHARGE',
      })
    ).toBe(300001)
    expect(
      calculateRoomTypeTariff({
        ...shared,
        childrenCountTowardOver2: false,
        over2RateMode: 'REPLACEMENT',
      })
    ).toBe(125000)
  })

  it('rounds a reservation total and percentage discount to whole Rupiah with no tax or service charge', () => {
    const result = computeReservationTotals(
      {
        tarifPerMalam: 100000.6,
        jumlahMalam: 2,
        diskonPct: 12.5,
      },
      {
        pajakDaerahPct: 10,
        serviceChargePct: 10,
        modeHarga: 'EXCLUSIVE',
      }
    )

    expect(result).toEqual({
      baseTotal: 200002,
      totalDiskon: 25000,
      taxResult: {
        subtotal: 175002,
        serviceCharge: 0,
        pajak: 0,
        total: 175002,
      },
    })
  })

  it('rounds the one-time 10% late check-out fee to whole Rupiah', () => {
    expect(calculateLateCheckOutFee(100005)).toBe(10001)
    expect(calculateLateCheckOutFee(80000)).toBe(8000)
  })
})
