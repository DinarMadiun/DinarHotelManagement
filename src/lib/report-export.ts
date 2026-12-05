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

export function sanitizeCsvCellText(text: string): string {
  // Neutralize formula-injection triggers: =, +, -, @, tab (\t), CR (\r), or leading whitespace before formula chars
  if (/^[\t\r]/.test(text) || /^[\t\r\n ]*[=+\-@]/.test(text)) {
    return `'${text}`
  }
  return text
}

function csvCell(value: unknown): string {
  let text = value == null ? '' : String(value)
  if (typeof value === 'string') {
    text = sanitizeCsvCellText(text)
  }
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function createCsv(rows: readonly (readonly unknown[])[]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`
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

import { extractWibWallClock } from './wib-time'

const RESERVED_METHODS = new Set(['TUNAI', 'TRANSFER', 'REDDOORZ'])

function toWibDateString(raw: string): string {
  const trimmed = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
  if (/^\d{4}-\d{2}$/.test(trimmed)) return trimmed
  const parsed = new Date(trimmed)
  if (!Number.isNaN(parsed.getTime())) {
    return extractWibWallClock(parsed).dateStr
  }
  return trimmed
}

export function buildDailyReportCsv(input: unknown): string {
  const report = asRecord(input, 'Daily report')
  const tanggal = toWibDateString(requiredString(report.tanggal, 'Daily report date'))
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
      RESERVED_METHODS.has(method) ? total : Math.round(total + nominal),
    0
  )
  return createCsv([
    ['jenis', 'periode', 'metrik', 'nilai', 'satuan'],
    ['HARIAN', tanggal, 'Kamar tersedia', Math.round(summary.kamarTersedia), 'kamar'],
    ['HARIAN', tanggal, 'Kamar terjual', Math.round(summary.kamarTerjual), 'kamar'],
    ['HARIAN', tanggal, 'Okupansi', summary.okupansi, 'persen'],
    ['HARIAN', tanggal, 'Penerimaan tunai', summary.uangMasukByMethod.TUNAI ?? 0, 'IDR'],
    ['HARIAN', tanggal, 'Penerimaan transfer', summary.uangMasukByMethod.TRANSFER ?? 0, 'IDR'],
    ['HARIAN', tanggal, 'Penerimaan REDDOORZ', summary.uangMasukByMethod.REDDOORZ ?? 0, 'IDR'],
    ['HARIAN', tanggal, 'Penerimaan metode lain', otherReceipts, 'IDR'],
    ['HARIAN', tanggal, 'Total penerimaan', summary.uangMasuk, 'IDR'],
    ['HARIAN', tanggal, 'Pengeluaran', summary.uangKeluar, 'IDR'],
    ['HARIAN', tanggal, 'Laba kas', summary.labaKas, 'IDR'],
  ])
}

type PeriodSummary = {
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
  expenseByCategory: Array<{ category: string; total: number }>
}

export function buildMonthlyReportCsv(input: unknown): string {
  const source = asRecord(input, 'Monthly report')
  const bulan = toWibDateString(requiredString(source.bulan, 'Monthly report period'))
  const mtdSource = asRecord(source.mtd, 'MTD report')
  const ytdSource = asRecord(source.ytd, 'YTD report')
  function periodSummary(value: Record<string, unknown>): PeriodSummary {
    const methods = asRecord(value.uangMasukByMethod, 'Payment method totals')
    return {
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
    expenseByCategory: categoryRows(source.expenseByCategory, 'nama', 'Expense category'),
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
        RESERVED_METHODS.has(method) ? total : Math.round(total + nominal),
      0
    )
    rows.push(
      [periodName, report.bulan, 'Kamar tersedia', Math.round(summary.kamarTersedia), 'kamar'],
      [periodName, report.bulan, 'Kamar terjual', Math.round(summary.kamarTerjual), 'kamar'],
      [periodName, report.bulan, 'Okupansi', summary.okupansi, 'persen'],
      [periodName, report.bulan, 'Penerimaan tunai', Math.round(summary.uangMasukByMethod.TUNAI ?? 0), 'IDR'],
      [periodName, report.bulan, 'Penerimaan transfer', Math.round(summary.uangMasukByMethod.TRANSFER ?? 0), 'IDR'],
      [periodName, report.bulan, 'Penerimaan REDDOORZ', Math.round(summary.uangMasukByMethod.REDDOORZ ?? 0), 'IDR'],
      [periodName, report.bulan, 'Penerimaan metode lain', otherReceipts, 'IDR'],
      [periodName, report.bulan, 'Total penerimaan', Math.round(summary.uangMasuk), 'IDR'],
      [periodName, report.bulan, 'Pengeluaran', Math.round(summary.uangKeluar), 'IDR'],
      [periodName, report.bulan, 'Laba kas', Math.round(summary.labaKas), 'IDR']
    )
  }

  for (const expense of report.expenseByCategory) {
    rows.push(['PENGELUARAN', report.bulan, expense.category, expense.total, 'IDR'])
  }
  return createCsv(rows)
}
