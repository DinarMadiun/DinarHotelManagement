import { describe, expect, it } from 'vitest'
import {
  projectBlindDailyClose,
  projectDayCloseResponse,
  projectDailyCloseResponse,
  projectExpenseAcknowledgement,
  projectExpenseCategoryOptions,
  projectExpenseResponse,
  projectFolioResponse,
  projectGuestResponse,
  projectPropertyResponse,
  projectReportResponse,
  projectReservationResponse,
  projectRoomResponse,
  projectVisitReceipt,
} from '../financial-fields'

describe('property and day-close projections', () => {
  it('returns only the exact operational property allowlist while locked', () => {
    const output = projectPropertyResponse(
      {
        property: {
          nama: 'Hotel',
          alamat: 'Alamat',
          telepon: '021',
          jamCheckIn: '14:00',
          jamCheckOut: '12:00',
          lateCheckOutPct: 10,
          rekeningTransfer: 'secret bank text',
          mataUang: 'IDR',
          kasAwalSetoran: 500,
        },
        taxConfig: { pajakDaerahPct: 10 },
        taxHistory: [{ id: 'tax-history' }],
      },
      false
    )

    expect(output).toEqual({
      property: {
        nama: 'Hotel',
        alamat: 'Alamat',
        telepon: '021',
        jamCheckIn: '14:00',
        jamCheckOut: '12:00',
        lateCheckOutPct: 10,
      },
    })
  })

  it('returns the exact blind close shape and removes all GET history when locked', () => {
    expect(projectBlindDailyClose({ id: 'close-1' })).toEqual({
      id: 'close-1',
      status: 'CLOSED',
    })
    expect(
      projectDailyCloseResponse(
        { id: 'close-1', status: 'CLOSED', kasDiharapkan: 100, selisihKas: 25 },
        false
      )
    ).toEqual({ id: 'close-1', status: 'CLOSED' })

    expect(
      projectDayCloseResponse(
        {
          tanggal: '2026-12-04',
          history: [{ id: 'prior-close', labaKas: 100 }],
          preview: {
            tanggal: '2026-12-04',
            status: 'CLOSED',
            kamarTersedia: 3,
            kamarTerjual: 2,
            uangMasukByMethod: { TUNAI: 500 },
            uangMasuk: 500,
            kasDiharapkan: 400,
            selisihKas: 100,
            dailyClose: { id: 'close-1', status: 'CLOSED', kasDiharapkan: 400 },
          },
          pendingCheckOuts: [{ id: 'reservation-1' }],
        },
        false
      )
    ).toEqual({
      tanggal: '2026-12-04',
      preview: {
        tanggal: '2026-12-04',
        status: 'CLOSED',
        kamarTersedia: 3,
        kamarTerjual: 2,
        uangMasukByMethod: { TUNAI: 500 },
        dailyClose: { id: 'close-1', status: 'CLOSED' },
      },
    })
  })
})

describe('mixed operational and financial projections', () => {
  it('keeps only today room counts and receipts by method in a locked report', () => {
    expect(
      projectReportResponse(
        {
          tanggal: '2026-12-04',
          canViewProfit: false,
          dailyFlash: {
            tanggal: '2026-12-04',
            kamarTersedia: 5,
            kamarTerjual: 2,
            uangMasukByMethod: { TRANSFER: 200 },
            uangMasuk: 200,
            labaKas: 100,
          },
          yesterdayFlash: { labaKas: 50 },
          expenseByCategory: [{ nominal: 20 }],
        },
        false
      )
    ).toEqual({
      tanggal: '2026-12-04',
      dailyFlash: {
        tanggal: '2026-12-04',
        kamarTersedia: 5,
        kamarTerjual: 2,
        uangMasukByMethod: { TRANSFER: 200 },
      },
    })
  })

  it('retains individual folio/reservation amounts but strips waiver, void, and identity fields while locked', () => {
    const data = {
      id: 'stay-1',
      totalCharge: 900,
      totalPayment: 300,
      balance: 600,
      lateCheckOutWaivedFee: 50,
      lateCheckOutWaivedReason: 'private reason',
      alasanVoid: 'private void reason',
      guest: { nama: 'Guest', nomorIdentitas: 'ciphertext' },
      charges: [{ deskripsi: 'Late checkout fee', nominal: 100 }],
    }
    const expected = {
      id: 'stay-1',
      totalCharge: 900,
      totalPayment: 300,
      balance: 600,
      guest: { nama: 'Guest' },
      charges: [{ deskripsi: 'Late checkout fee', nominal: 100 }],
    }

    expect(projectFolioResponse(data, false)).toEqual(expected)
    expect(projectReservationResponse(data, false)).toEqual(expected)
  })

  it('removes rate data from rooms and financial stay details from guests, keeping the guest identity number', () => {
    expect(
      projectRoomResponse(
        {
          rooms: [{ nomor: '101', status: 'TERSEDIA', roomType: { nama: 'Deluxe', tarifDasar: 500 } }],
          roomTypes: [{ nama: 'Deluxe', ratePlans: [{ tarifDasar: 500 }] }],
          summary: { kamarTersedia: 1 },
        },
        false
      )
    ).toEqual({
      rooms: [{ nomor: '101', status: 'TERSEDIA', roomType: { nama: 'Deluxe' } }],
      roomTypes: [{ nama: 'Deluxe' }],
      summary: { kamarTersedia: 1 },
    })

    const guest = {
      nama: 'Guest',
      kewarganegaraan: 'WNA',
      nomorIdentitas: '3519012345678901',
      reservations: [{ tanggalCheckIn: '2026-12-04', totalKeseluruhan: 500, folio: { balance: 100 } }],
    }
    expect(projectGuestResponse(guest, false)).toEqual({
      nama: 'Guest',
      kewarganegaraan: 'WNA',
      nomorIdentitas: '3519012345678901',
      reservations: [{ tanggalCheckIn: '2026-12-04' }],
    })
    expect(projectGuestResponse(guest, true)).toEqual(guest)
  })

  it('lets locked expense entry select a category by name and returns only an opaque acknowledgement', () => {
    expect(projectExpenseResponse({ expenses: [{ nominal: 200 }], pettyCashSaldo: 100 }, false))
      .toBeNull()
    const category = { id: 'opaque-category-id', nama: 'Perlengkapan', nominal: 500000 }
    const categories = projectExpenseCategoryOptions([category])
    expect(categories).toEqual([{ id: 'opaque-category-id', nama: 'Perlengkapan' }])
    const selectedCategory = categories.find(({ nama }) => nama === 'Perlengkapan')
    expect(selectedCategory?.id).toBe('opaque-category-id')
    const expense = {
      id: 'opaque-id',
      status: 'RECORDED',
      category: 'Perlengkapan',
      nominal: 500000,
      expenses: [{ nominal: 500000 }],
      total: 500000,
    }
    expect(
      projectExpenseAcknowledgement(expense)
    ).toEqual({ id: 'opaque-id', status: 'RECORDED' })
  })
})

describe('visit receipt projection', () => {
  it('uses safe property and guest fields and retains charged late-fee lines only', () => {
    expect(
      projectVisitReceipt({
        property: {
          nama: 'Hotel',
          alamat: 'Address',
          telepon: '021',
          jamCheckIn: '14:00',
          jamCheckOut: '12:00',
          lateCheckOutPct: 10,
          rekeningTransfer: 'bank text',
          taxConfig: { pajakDaerahPct: 10 },
        },
        guest: {
          id: 'guest-1',
          nama: 'Guest',
          kewarganegaraan: 'WNA',
          nomorIdentitas: 'ciphertext',
        },
        kunjungan: { id: 'visit-1', nomorBukuTamu: 7, adminNote: 'hidden' },
        reservations: [
          {
            id: 'reservation-1',
            kodeBooking: 'booking',
            status: 'CHECKED_OUT',
            diskonNominal: 32000,
            alasanDiskon: 'Promo internal',
            lateCheckOutWaivedReason: 'hidden waiver',
            room: { nomor: '101', roomType: { nama: 'Deluxe', tarifDasar: 500 } },
            folio: {
              balance: 0,
              totalCharge: 300,
              charges: [{ deskripsi: 'Late checkout fee', nominal: 100, total: 100 }],
              payments: [{ metode: 'TUNAI', nominal: 300, nomorReferensi: 'hidden' }],
            },
          },
        ],
      })
    ).toEqual({
      property: {
        nama: 'Hotel',
        alamat: 'Address',
        telepon: '021',
        jamCheckIn: '14:00',
        jamCheckOut: '12:00',
        lateCheckOutPct: 10,
      },
      guest: { id: 'guest-1', nama: 'Guest', kewarganegaraan: 'WNA' },
      kunjungan: { id: 'visit-1', nomorBukuTamu: 7 },
      reservations: [
        {
          id: 'reservation-1',
          kodeBooking: 'booking',
          status: 'CHECKED_OUT',
          diskonNominal: 32000,
          room: { nomor: '101', roomType: { nama: 'Deluxe' } },
          folio: {
            balance: 0,
            totalCharge: 300,
            charges: [{ deskripsi: 'Late checkout fee', nominal: 100, total: 100 }],
            payments: [{ metode: 'TUNAI', nominal: 300 }],
          },
        },
      ],
    })
  })
})
