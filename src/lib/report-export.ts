import { NextResponse } from 'next/server'
import { FINANCIAL_LOCKED_MESSAGE } from './financial-unlock'

export function financialExportGate(
  unlocked: boolean,
  permitted: boolean,
  lockedMessage = FINANCIAL_LOCKED_MESSAGE
): NextResponse | null {
  if (!unlocked) {
    return NextResponse.json({ error: lockedMessage }, { status: 403 })
  }
  if (!permitted) {
    return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 })
  }
  return null
}

function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value)
  if (typeof value === 'string' && /^[\t\r\n ]*[=+\-@]/.test(text)) {
    text = `'${text}`
  }
  return `"${text.replace(/"/g, '""')}"`
}

export function createCsv(rows: readonly (readonly unknown[])[]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object.`)
  }
  return value as Record<string, unknown>
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new TypeError(`${label} must be a string.`)
  return value
}

function requiredNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number.`)
  }
  return value
}

function amount(value: unknown, label: string): number {
  const rounded = Math.round(requiredNumber(value, label))
  if (!Number.isSafeInteger(rounded)) {
    throw new TypeError(`${label} exceeds the supported Rupiah range.`)
  }
  return rounded
}

type DailySummary = {
  kamarTersedia: number
  kamarTerjual: number
  okupansi: number
  uangMasuk: number
  uangMasukByMethod: Record<string, number>
  uangKeluar: number
  labaKas: number
}

export function buildDailyReportCsv(input: unknown): string {
  const report = asRecord(input, 'Daily report')
  const tanggal = requiredString(report.tanggal, 'Daily report date')
  const source = asRecord(report.dailyFlash, 'Daily report summary')
  const methods = asRecord(source.uangMasukByMethod, 'Payment method totals')
  const summary: DailySummary = {
    kamarTersedia: requiredNumber(source.kamarTersedia, 'Available rooms'),
    kamarTerjual: requiredNumber(source.kamarTerjual, 'Sold rooms'),
    okupansi: requiredNumber(source.okupansi, 'Occupancy'),
    uangMasuk: amount(source.uangMasuk, 'Payment total'),
    uangMasukByMethod: Object.fromEntries(
      Object.entries(methods).map(([method, value]) => [
        method,
        amount(value, `Payment total for ${method}`),
      ])
    ),
    uangKeluar: amount(source.uangKeluar, 'Expense total'),
    labaKas: amount(source.labaKas, 'Cash-basis profit'),
  }
  const otherReceipts = Object.entries(summary.uangMasukByMethod).reduce(
    (total, [method, nominal]) =>
      method === 'TUNAI' || method === 'TRANSFER'
        ? total
        : Math.round(total + nominal),
    0
  )
  return createCsv([
    ['jenis', 'periode', 'metrik', 'nilai', 'satuan'],
    ['HARIAN', tanggal, 'Kamar tersedia', summary.kamarTersedia, 'kamar'],
    ['HARIAN', tanggal, 'Kamar terjual', summary.kamarTerjual, 'kamar'],
    ['HARIAN', tanggal, 'Okupansi', summary.okupansi, 'persen'],
    ['HARIAN', tanggal, 'Penerimaan tunai', summary.uangMasukByMethod.TUNAI ?? 0, 'IDR'],
    ['HARIAN', tanggal, 'Penerimaan transfer', summary.uangMasukByMethod.TRANSFER ?? 0, 'IDR'],
    ['HARIAN', tanggal, 'Penerimaan metode lain', otherReceipts, 'IDR'],
    ['HARIAN', tanggal, 'Total penerimaan', summary.uangMasuk, 'IDR'],
    ['HARIAN', tanggal, 'Pengeluaran', summary.uangKeluar, 'IDR'],
    ['HARIAN', tanggal, 'Laba kas', summary.labaKas, 'IDR'],
    ['HARIAN', tanggal, 'Pajak', 0, 'IDR'],
  ])
}

type PeriodSummary = {
  totalPendapatan: number
  totalBiaya: number
  labaKas: number
  uangMasuk: number
  uangMasukByMethod: Record<string, number>
  uangKeluar: number
  kamarTersedia: number
  kamarTerjual: number
  okupansi: number
}

type MonthlyReport = {
  bulan: string
  mtd: PeriodSummary
  ytd: PeriodSummary
  usaliMonthly: { totalPendapatan: number; totalBiaya: number }
  expenseByCategory: Array<{ category: string; total: number }>
  revenueByCategory: Array<{ category: string; total: number }>
}

export function buildMonthlyReportCsv(input: unknown): string {
  const source = asRecord(input, 'Monthly report')
  const bulan = requiredString(source.bulan, 'Monthly report period')
  const mtdSource = asRecord(source.mtd, 'MTD report')
  const ytdSource = asRecord(source.ytd, 'YTD report')
  function periodSummary(value: Record<string, unknown>): PeriodSummary {
    const methods = asRecord(value.uangMasukByMethod, 'Payment method totals')
    return {
      totalPendapatan: amount(value.totalPendapatan, 'Revenue total'),
      totalBiaya: amount(value.totalBiaya, 'Accrual expense total'),
      labaKas: amount(value.labaKas, 'Cash-basis profit'),
      uangMasuk: amount(value.uangMasuk, 'Payment total'),
      uangMasukByMethod: Object.fromEntries(
        Object.entries(methods).map(([method, nominal]) => [
          method,
          amount(nominal, `Payment total for ${method}`),
        ])
      ),
      uangKeluar: amount(value.uangKeluar, 'Cash expense total'),
      kamarTersedia: requiredNumber(value.kamarTersedia, 'Available rooms'),
      kamarTerjual: requiredNumber(value.kamarTerjual, 'Sold rooms'),
      okupansi: requiredNumber(value.okupansi, 'Occupancy'),
    }
  }
  function categoryRows(value: unknown, categoryField: string, label: string) {
    if (!Array.isArray(value)) throw new TypeError(`${label} must be an array.`)
    return value.map((item) => {
      const row = asRecord(item, label)
      return {
        category: requiredString(row[categoryField], `${label} name`),
        total: amount(
          categoryField === 'nama' ? row.total : row.nominal,
          `${label} amount`
        ),
      }
    })
  }
  const report: MonthlyReport = {
    bulan,
    mtd: periodSummary(mtdSource),
    ytd: periodSummary(ytdSource),
    usaliMonthly: {
      totalPendapatan: amount(
        asRecord(source.usaliMonthly, 'Monthly statement').totalPendapatan,
        'Monthly statement revenue'
      ),
      totalBiaya: amount(
        asRecord(source.usaliMonthly, 'Monthly statement').totalBiaya,
        'Monthly statement expenses'
      ),
    },
    expenseByCategory: categoryRows(source.expenseByCategory, 'nama', 'Expense category'),
    revenueByCategory: categoryRows(source.revenueByCategory, 'kategori', 'Revenue category'),
  }
  const rows: unknown[][] = [
    ['jenis', 'periode', 'metrik', 'nilai', 'satuan'],
  ]

  for (const [periodName, summary] of [
    ['MTD', report.mtd],
    ['YTD', report.ytd],
  ] as const) {
    const otherReceipts = Object.entries(summary.uangMasukByMethod).reduce(
      (total, [method, nominal]) =>
        method === 'TUNAI' || method === 'TRANSFER'
          ? total
          : Math.round(total + nominal),
      0
    )
    rows.push(
      [periodName, report.bulan, 'Kamar tersedia', summary.kamarTersedia, 'kamar'],
      [periodName, report.bulan, 'Kamar terjual', summary.kamarTerjual, 'kamar'],
      [periodName, report.bulan, 'Okupansi', summary.okupansi, 'persen'],
      [periodName, report.bulan, 'Penerimaan tunai', Math.round(summary.uangMasukByMethod.TUNAI ?? 0), 'IDR'],
      [periodName, report.bulan, 'Penerimaan transfer', Math.round(summary.uangMasukByMethod.TRANSFER ?? 0), 'IDR'],
      [periodName, report.bulan, 'Penerimaan metode lain', otherReceipts, 'IDR'],
      [periodName, report.bulan, 'Total penerimaan', Math.round(summary.uangMasuk), 'IDR'],
      [periodName, report.bulan, 'Pengeluaran', Math.round(summary.uangKeluar), 'IDR'],
      [periodName, report.bulan, 'Laba kas', Math.round(summary.labaKas), 'IDR'],
      [periodName, report.bulan, 'Pajak', 0, 'IDR']
    )
  }

  rows.push(
    ['BULANAN', report.bulan, 'Pendapatan akrual', report.usaliMonthly.totalPendapatan, 'IDR'],
    ['BULANAN', report.bulan, 'Biaya akrual', report.usaliMonthly.totalBiaya, 'IDR']
  )

  for (const expense of report.expenseByCategory) {
    rows.push(['PENGELUARAN', report.bulan, expense.category, expense.total, 'IDR'])
  }
  for (const revenue of report.revenueByCategory) {
    rows.push(['PENDAPATAN', report.bulan, revenue.category, revenue.total, 'IDR'])
  }
  return createCsv(rows)
}
