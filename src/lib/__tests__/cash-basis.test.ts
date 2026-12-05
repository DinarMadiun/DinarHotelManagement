import { describe, expect, it } from 'vitest'
import {
  calculateCashBasisSummary,
  calculateCashVariance,
  calculateExpectedCash,
} from '../cash-basis'
import { projectDayCloseResponse } from '../financial-fields'

describe('cash-basis reporting and day-close variance', () => {
  it('rounds non-void receipts and approved expenses by method before calculating cash profit', () => {
    expect(
      calculateCashBasisSummary(
        [
          { metode: 'TUNAI', nominal: 120.4, isVoid: false },
          { metode: 'TRANSFER', nominal: 350.6, isVoid: false },
          { metode: 'TUNAI', nominal: 50, isVoid: true },
          { metode: 'DIBAYAR_OTA', nominal: 900, isVoid: false },
        ],
        [
          { nominal: 20.6, statusApproval: 'APPROVED' },
          { nominal: 100, statusApproval: 'PENDING' },
        ]
      )
    ).toEqual({
      uangMasukByMethod: { TUNAI: 120, TRANSFER: 351 },
      uangMasuk: 471,
      uangKeluar: 21,
      labaKas: 450,
    })
  })

  it('calculates expected cash and physical variance with whole-Rupiah boundaries', () => {
    const expected = calculateExpectedCash(500.4, 120.4, 20.6)
    expect(expected).toBe(599)
    expect(calculateCashVariance(600.4, expected)).toBe(1)
  })

  it('strips cash-settlement amounts while locked and exposes them when unlocked', () => {
    const response = {
      tanggal: '2026-12-04',
      preview: {
        tanggal: '2026-12-04',
        status: 'CLOSED',
        kamarTersedia: 5,
        kamarTerjual: 2,
        uangMasukByMethod: { TUNAI: 600 },
        kasDiharapkan: 599,
        kasAktual: 600,
        selisihKas: 1,
        catatanSetoran: 'Setoran loket',
        dailyClose: { id: 'close-1', status: 'CLOSED' },
      },
    }

    expect(projectDayCloseResponse(response, false)).toEqual({
      tanggal: '2026-12-04',
      preview: {
        tanggal: '2026-12-04',
        status: 'CLOSED',
        kamarTersedia: 5,
        kamarTerjual: 2,
        uangMasukByMethod: { TUNAI: 600 },
        dailyClose: { id: 'close-1', status: 'CLOSED' },
      },
    })
    expect(projectDayCloseResponse(response, true)).toEqual(response)
  })
})
