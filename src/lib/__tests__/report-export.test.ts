import { describe, expect, it } from 'vitest'
import {
  buildDailyReportCsv,
  buildMonthlyReportCsv,
  createCsv,
  financialExportGate,
} from '../report-export'
import { FINANCIAL_LOCKED_MESSAGE } from '../financial-unlock'

describe('financial CSV export', () => {
  it('returns a generic 403 without report bytes when locked', async () => {
    const response = financialExportGate(false, true)
    expect(response?.status).toBe(403)
    expect(response?.headers.get('content-disposition')).toBeNull()
    await expect(response?.json()).resolves.toEqual({
      error: FINANCIAL_LOCKED_MESSAGE,
    })
  })

  it('requires report permission after unlock', async () => {
    const response = financialExportGate(true, false)
    expect(response?.status).toBe(403)
    await expect(response?.json()).resolves.toEqual({ error: 'Akses ditolak.' })
  })

  it('exports daily cash receipts, expenses, profit and occupancy as CSV', () => {
    const csv = buildDailyReportCsv({
      tanggal: '2026-12-04',
      dailyFlash: {
        kamarTersedia: 10,
        kamarTerjual: 4,
        okupansi: 40,
        uangMasuk: 1000,
        uangMasukByMethod: { TUNAI: 600, TRANSFER: 400 },
        uangKeluar: 200,
        labaKas: 800,
      },
    })
    expect(csv).toContain('Penerimaan tunai;600;IDR')
    expect(csv).toContain('Penerimaan transfer;400;IDR')
    expect(csv).toContain('Laba kas;800;IDR')
    expect(csv).toContain('Okupansi;40;persen')
  })

  it('exports monthly occupancy and cash-basis summaries without formula injection', () => {
    const csv = buildMonthlyReportCsv({
      bulan: '2026-12',
      mtd: {
        totalPendapatan: 1000,
        totalBiaya: 300,
        labaKas: 700,
        uangMasuk: 1000,
        uangMasukByMethod: { TUNAI: 600, TRANSFER: 400 },
        uangKeluar: 300,
        kamarTersedia: 100,
        kamarTerjual: 40,
        okupansi: 40,
      },
      ytd: {
        totalPendapatan: 5000,
        totalBiaya: 1200,
        labaKas: 3800,
        uangMasuk: 5000,
        uangMasukByMethod: { TUNAI: 3000, TRANSFER: 2000 },
        uangKeluar: 1200,
        kamarTersedia: 1200,
        kamarTerjual: 400,
        okupansi: 33.3,
      },
      usaliMonthly: { totalPendapatan: 1000, totalBiaya: 300 },
      expenseByCategory: [{ nama: ' =HYPERLINK("https://example.invalid")', total: 300 }],
      revenueByCategory: [{ kategori: 'KAMAR', nominal: 1000 }],
    })
    expect(csv).toContain('MTD;2026-12;Penerimaan tunai;600;IDR')
    expect(csv).toContain('YTD;2026-12;Okupansi;33.3;persen')
    expect(csv).toContain(`"' =HYPERLINK(""https://example.invalid"")"`)
  })

  it('uses semicolon delimiters and quotes fields with delimiters, quotes, or newlines', () => {
    const csv = createCsv([
      ['kategori', 'catatan', 'nominal'],
      ['Supplies; laundry', 'Baris "premium"\nbaru', 123_456],
    ])

    expect(csv).toBe(
      '\uFEFFkategori;catatan;nominal\r\n"Supplies; laundry";"Baris ""premium""\nbaru";123456\r\n'
    )
  })
})
