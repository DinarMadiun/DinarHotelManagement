export interface CashBasisPayment {
  metode: string
  nominal: number
  isVoid: boolean
}

export interface CashBasisExpense {
  nominal: number
  statusApproval: string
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
