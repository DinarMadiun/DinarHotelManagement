import { getWibBusinessDate } from './wib-time'

export const SETORAN_RUMUS_MODES = [
  'TUNAI_MIN_TUNAI_EXPENSE',
  'TUNAI_MIN_CASH_AND_PETTY_EXPENSE',
  'TUNAI_GROSS',
] as const

export type SetoranRumusMode = (typeof SETORAN_RUMUS_MODES)[number]

export const ALLOWED_PAYMENT_METHODS = ['TUNAI', 'TRANSFER', 'REDDOORZ'] as const
export type AllowedPaymentMethod = (typeof ALLOWED_PAYMENT_METHODS)[number]

export const PAYMENT_METHOD_LABELS: Record<AllowedPaymentMethod, string> = {
  TUNAI: 'Tunai',
  TRANSFER: 'Transfer',
  REDDOORZ: 'RedDoorz',
}

export const PAYMENT_METHOD_OPTIONS: ReadonlyArray<{
  value: AllowedPaymentMethod
  label: string
}> = ALLOWED_PAYMENT_METHODS.map((value) => ({
  value,
  label: PAYMENT_METHOD_LABELS[value],
}))

export function isAllowedPaymentMethod(value: string): value is AllowedPaymentMethod {
  return (ALLOWED_PAYMENT_METHODS as readonly string[]).includes(value)
}

export function formatPaymentMethodLabel(method: string): string {
  const trimmed = method.trim()
  if (isAllowedPaymentMethod(trimmed)) {
    return PAYMENT_METHOD_LABELS[trimmed]
  }
  return trimmed.replace(/_/g, ' ')
}

export interface CashBasisPayment {
  metode: string
  nominal: number
  isVoid: boolean
}

export interface CashBasisExpense {
  nominal: number
  statusApproval: string
  metodeBayar?: string
}

export interface DatedCashBasisPayment extends CashBasisPayment {
  tanggal: Date
}

export interface DatedCashBasisExpense extends CashBasisExpense {
  tanggal: Date
}

export interface CashBasisSummary {
  uangMasukByMethod: Record<string, number>
  uangMasuk: number
  uangKeluar: number
  labaKas: number
}

function wholeRupiah(value: number, label: string): number {
  const rounded = safeWholeRupiah(value, label)
  if (rounded < 0) {
    throw new TypeError(`${label} must be a non-negative safe Rupiah amount.`)
  }
  return rounded
}

function safeWholeRupiah(value: number, label: string): number {
  const rounded = Math.round(value)
  if (!Number.isSafeInteger(rounded)) {
    throw new TypeError(`${label} must be a safe whole-Rupiah amount.`)
  }
  return rounded
}

export function calculateCashBasisSummary(
  payments: readonly CashBasisPayment[],
  expenses: readonly CashBasisExpense[]
): CashBasisSummary {
  const methodTotals = new Map<string, number>()
  let uangMasuk = 0

  for (const payment of payments) {
    if (payment.isVoid || payment.metode === 'DIBAYAR_OTA') continue
    const nominal = wholeRupiah(payment.nominal, 'Payment nominal')
    const method = payment.metode.trim() || 'LAINNYA'
    methodTotals.set(
      method,
      safeWholeRupiah((methodTotals.get(method) ?? 0) + nominal, 'Payment total')
    )
    uangMasuk = safeWholeRupiah(uangMasuk + nominal, 'Payment total')
  }

  let uangKeluar = 0
  for (const expense of expenses) {
    if (expense.statusApproval !== 'APPROVED') continue
    uangKeluar = safeWholeRupiah(
      uangKeluar + wholeRupiah(expense.nominal, 'Expense nominal'),
      'Expense total'
    )
  }

  return {
    uangMasukByMethod: Object.fromEntries(methodTotals),
    uangMasuk,
    uangKeluar,
    labaKas: safeWholeRupiah(uangMasuk - uangKeluar, 'Cash-basis profit'),
  }
}

export function bucketCashBasisByWibDay(
  payments: readonly DatedCashBasisPayment[],
  expenses: readonly DatedCashBasisExpense[],
  cutOffHariBisnis = '00:00'
): Record<string, CashBasisSummary> {
  const byDay = new Map<
    string,
    { payments: DatedCashBasisPayment[]; expenses: DatedCashBasisExpense[] }
  >()

  const getBucket = (dayKey: string) => {
    let entry = byDay.get(dayKey)
    if (!entry) {
      entry = { payments: [], expenses: [] }
      byDay.set(dayKey, entry)
    }
    return entry
  }

  for (const payment of payments) {
    const dayKey = getWibBusinessDate(payment.tanggal, cutOffHariBisnis)
    getBucket(dayKey).payments.push(payment)
  }

  for (const expense of expenses) {
    const dayKey = getWibBusinessDate(expense.tanggal, cutOffHariBisnis)
    getBucket(dayKey).expenses.push(expense)
  }

  const result: Record<string, CashBasisSummary> = {}
  for (const dayKey of Array.from(byDay.keys()).sort()) {
    const entry = byDay.get(dayKey)!
    result[dayKey] = calculateCashBasisSummary(entry.payments, entry.expenses)
  }
  return result
}

export function calculateExpectedCash(
  openingBalance: number,
  tunaiReceipts: number,
  tunaiExpenses: number
): number {
  return safeWholeRupiah(
    wholeRupiah(openingBalance, 'Opening cash') +
      wholeRupiah(tunaiReceipts, 'Cash receipts') -
      wholeRupiah(tunaiExpenses, 'Cash expenses'),
    'Expected cash'
  )
}

export function calculateExpectedCashForMode(params: {
  mode: string
  openingBalance: number
  tunaiReceipts: number
  tunaiExpenses: number
  pettyCashExpenses?: number
}): number {
  const opening = wholeRupiah(params.openingBalance, 'Opening cash')
  const tunaiIn = wholeRupiah(params.tunaiReceipts, 'Cash receipts')
  const tunaiOut = wholeRupiah(params.tunaiExpenses, 'Cash expenses')
  const pettyOut = wholeRupiah(params.pettyCashExpenses ?? 0, 'Petty cash expenses')

  switch (params.mode) {
    case 'TUNAI_MIN_TUNAI_EXPENSE':
      return safeWholeRupiah(opening + tunaiIn - tunaiOut, 'Expected cash')
    case 'TUNAI_MIN_CASH_AND_PETTY_EXPENSE':
      return safeWholeRupiah(opening + tunaiIn - tunaiOut - pettyOut, 'Expected cash')
    case 'TUNAI_GROSS':
      return safeWholeRupiah(opening + tunaiIn, 'Expected cash')
    default:
      throw new Error(`Unsupported setoran formula: ${params.mode}`)
  }
}

export function calculateCashVariance(
  actualCash: number,
  expectedCash: number
): number {
  return safeWholeRupiah(
    wholeRupiah(actualCash, 'Physical cash') -
      safeWholeRupiah(expectedCash, 'Expected cash'),
    'Cash variance'
  )
}
