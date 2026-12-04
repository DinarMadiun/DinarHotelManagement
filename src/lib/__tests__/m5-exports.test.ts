import fs from 'node:fs'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockPrisma,
  mockAuthorizeApi,
  mockIsFinancialUnlocked,
  mockCreateAuditLog,
} = vi.hoisted(() => ({
  mockPrisma: {
    property: { findFirst: vi.fn() },
    room: { count: vi.fn() },
    reservation: { findMany: vi.fn() },
    folioCharge: { findMany: vi.fn() },
    expense: { findMany: vi.fn() },
    recurringExpense: { findMany: vi.fn() },
    payment: { findMany: vi.fn() },
    dailyClose: { findFirst: vi.fn(), findUnique: vi.fn() },
  },
  mockAuthorizeApi: vi.fn(),
  mockIsFinancialUnlocked: vi.fn(),
  mockCreateAuditLog: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }))
vi.mock('@/lib/api-utils', () => ({
  authorizeApi: mockAuthorizeApi,
  handleApiError: (err: unknown) => {
    throw err
  },
}))
vi.mock('@/lib/financial-unlock', () => ({
  FINANCIAL_LOCKED_MESSAGE: 'Kunci Keuangan diperlukan.',
  FINANCIAL_UNLOCK_COOKIE: 'hotel_fin_unlock',
  isFinancialUnlocked: mockIsFinancialUnlocked,
}))
vi.mock('@/lib/audit', () => ({ createAuditLog: mockCreateAuditLog }))

import { GET as getDailyExport } from '../../app/api/exports/daily/route'
import { GET as getMonthlyExport } from '../../app/api/exports/monthly/route'
import {
  buildDailyReportCsv,
  buildMonthlyReportCsv,
  createCsv,
  sanitizeCsvCellText,
} from '../report-export'

describe('M5 CSV export security, format, audit logging, and xlsx gate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAuthorizeApi.mockResolvedValue({
      user: { id: 'user-1', role: 'STAFF', aktif: true },
      error: null,
    })
    mockIsFinancialUnlocked.mockResolvedValue(true)
    mockPrisma.property.findFirst.mockResolvedValue({
      totalKamarAktif: 21,
      tarifDasarDefault: 150_000,
      cutOffHariBisnis: '00:00',
    })
    mockPrisma.room.count.mockResolvedValue(21)
    mockPrisma.reservation.findMany.mockResolvedValue([])
    mockPrisma.folioCharge.findMany.mockResolvedValue([])
    mockPrisma.recurringExpense.findMany.mockResolvedValue([])
    mockPrisma.dailyClose.findFirst.mockResolvedValue(null)
    mockPrisma.dailyClose.findUnique.mockResolvedValue(null)
    mockPrisma.payment.findMany.mockResolvedValue([
      { metode: 'TUNAI', nominal: 80_000, isVoid: false },
      { metode: 'TRANSFER', nominal: 160_000, isVoid: false },
      { metode: 'REDDOORZ', nominal: 80_000, isVoid: false },
    ])
    mockPrisma.expense.findMany.mockResolvedValue([
      {
        categoryId: 'ec-1',
        jenisBeban: 'OPERASIONAL',
        nominal: 50_000,
        statusApproval: 'APPROVED',
        category: {
          id: 'ec-1',
          nama: '=SUM(A1:A2)',
          departemen: 'KAMAR',
          kodeUsali: 'KMR-01',
        },
      },
    ])
  })

  it('sanitizes all formula-injection prefixes (=, +, -, @, tab, CR) on CSV cells', () => {
    const vectors = [
      '=1+1',
      '+cmd|" /C calc"!A0',
      '-2+3',
      '@SUM(1,2)',
      '\t123',
      '\rcmd',
      '  =HYPERLINK("http://evil")',
    ]
    for (const payload of vectors) {
      expect(sanitizeCsvCellText(payload)).toBe(`'${payload}`)
    }

    const csv = createCsv([
      ['kategori', 'nilai'],
      ['=1+1', 100_000],
      ['+cmd', 200_000],
      ['-2+3', -50_000],
      ['@SUM(A1)', 0],
      ['\tTAB', 1],
      ['\rCR', 2],
    ])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"\'=1+1","100000"')
    expect(csv).toContain('"\'+cmd","200000"')
    expect(csv).toContain('"\'-2+3","-50000"')
    expect(csv).toContain('"\'@SUM(A1)","0"')
    expect(csv).toContain('"\'\tTAB","1"')
    expect(csv).toContain('"\'\rCR","2"')
  })

  it('formats daily and monthly CSV with UTF-8 BOM, plain Rupiah, WIB dates, REDDOORZ breakdown, and zero guest PII', () => {
    const dailyCsv = buildDailyReportCsv({
      tanggal: '2026-10-27T21:00:00.000Z', // 28/10 04:00 WIB
      dailyFlash: {
        kamarTersedia: 21,
        kamarTerjual: 3,
        okupansi: 14.29,
        uangMasuk: 320_000.4,
        uangMasukByMethod: {
          TUNAI: 80_000.2,
          TRANSFER: 160_000,
          REDDOORZ: 80_000.2,
        },
        uangKeluar: 50_000,
        labaKas: 270_000.2,
      },
      guestLeak: {
        nama: 'Budi Santoso',
        nik: '3374012345670001',
        telepon: '08123456789',
      },
    })

    expect(dailyCsv.startsWith('\uFEFF')).toBe(true)
    expect(dailyCsv).toContain('"HARIAN","2026-10-28","Penerimaan tunai","80000","IDR"')
    expect(dailyCsv).toContain('"HARIAN","2026-10-28","Penerimaan transfer","160000","IDR"')
    expect(dailyCsv).toContain('"HARIAN","2026-10-28","Penerimaan REDDOORZ","80000","IDR"')
    expect(dailyCsv).toContain('"HARIAN","2026-10-28","Total penerimaan","320000","IDR"')
    expect(dailyCsv).toContain('"HARIAN","2026-10-28","Pengeluaran","50000","IDR"')
    expect(dailyCsv).toContain('"HARIAN","2026-10-28","Laba kas","270000","IDR"')
    expect(dailyCsv).not.toContain('Rp')
    expect(dailyCsv).not.toContain('Budi')
    expect(dailyCsv).not.toContain('3374012345670001')
    expect(dailyCsv).not.toContain('08123456789')

    const monthlyCsv = buildMonthlyReportCsv({
      bulan: '2026-10',
      mtd: {
        kamarTersedia: 651,
        kamarTerjual: 100,
        okupansi: 15.36,
        uangMasuk: 320_000,
        uangMasukByMethod: { TUNAI: 80_000, TRANSFER: 160_000, REDDOORZ: 80_000 },
        uangKeluar: 50_000,
        labaKas: 270_000,
      },
      ytd: {
        kamarTersedia: 6000,
        kamarTerjual: 900,
        okupansi: 15,
        uangMasuk: 500_000,
        uangMasukByMethod: { TUNAI: 200_000, TRANSFER: 200_000, REDDOORZ: 100_000 },
        uangKeluar: 50_000,
        labaKas: 450_000,
      },
      expenseByCategory: [{ nama: '+Listrik', total: 50_000 }],
    })

    expect(monthlyCsv).toContain('"MTD","2026-10","Penerimaan REDDOORZ","80000","IDR"')
    expect(monthlyCsv).toContain('"PENGELUARAN","2026-10","\'+Listrik","50000","IDR"')
    expect(monthlyCsv).not.toContain('Pendapatan akrual')
    expect(monthlyCsv).not.toContain('Biaya akrual')
    expect(monthlyCsv).not.toContain('ADR')
    expect(monthlyCsv).not.toContain('RevPAR')
  })

  it('requires financial unlock key (403 when locked) and writes AuditLog EXPORT on daily & monthly exports', async () => {
    mockIsFinancialUnlocked.mockResolvedValue(false)
    const lockedRes = await getDailyExport(
      new NextRequest('http://localhost/api/exports/daily?tanggal=2026-10-28')
    )
    expect(lockedRes.status).toBe(403)
    expect(mockCreateAuditLog).not.toHaveBeenCalled()

    mockIsFinancialUnlocked.mockResolvedValue(true)
    const dailyRes = await getDailyExport(
      new NextRequest('http://localhost/api/exports/daily?tanggal=2026-10-28')
    )
    expect(dailyRes.status).toBe(200)
    expect(dailyRes.headers.get('Content-Type')).toBe('text/csv; charset=utf-8')
    const dailyBytes = Buffer.from(await dailyRes.arrayBuffer())
    expect(Array.from(dailyBytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    const dailyBody = dailyBytes.toString('utf8')
    expect(dailyBody.startsWith('\uFEFF')).toBe(true)
    expect(dailyBody).toContain('"HARIAN","2026-10-28","Penerimaan REDDOORZ","80000","IDR"')
    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        aksi: 'EXPORT',
        entitas: 'ReportExport',
        dataAfter: { jenis: 'DAILY' },
      })
    )

    mockCreateAuditLog.mockClear()
    const monthlyRes = await getMonthlyExport(
      new NextRequest('http://localhost/api/exports/monthly?tanggal=2026-10-28&bulan=2026-10')
    )
    expect(monthlyRes.status).toBe(200)
    const monthlyBytes = Buffer.from(await monthlyRes.arrayBuffer())
    expect(Array.from(monthlyBytes.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf])
    const monthlyBody = monthlyBytes.toString('utf8')
    expect(monthlyBody.startsWith('\uFEFF')).toBe(true)
    expect(monthlyBody).toContain('"\'=SUM(A1:A2)"')
    expect(mockCreateAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        aksi: 'EXPORT',
        entitas: 'ReportExport',
        dataAfter: { jenis: 'MONTHLY' },
      })
    )
  })

  it('keeps xlsx decision gate closed with zero xlsx/excel packages installed', () => {
    const pkgPath = path.resolve(process.cwd(), 'package.json')
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies }
    const forbidden = Object.keys(allDeps).filter((name) =>
      /xlsx|exceljs|sheetjs|jszip|node-xlsx/i.test(name)
    )
    expect(forbidden).toEqual([])
  })
})
