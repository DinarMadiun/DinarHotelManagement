export type NominalDiscountValidation =
  | { valid: true; amount: number; reason: string }
  | { valid: false; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function hasTariffOverride(body: unknown): boolean {
  if (!isRecord(body)) return false
  const value = body.tarifPerMalam
  return value !== undefined && value !== null && value !== ''
}

export function validateNominalDiscount(
  amountValue: unknown,
  reasonValue: unknown
): NominalDiscountValidation {
  const amount =
    amountValue === undefined || amountValue === null || amountValue === ''
      ? 0
      : typeof amountValue === 'number' || typeof amountValue === 'string'
        ? Number(amountValue)
        : Number.NaN
  if (!Number.isSafeInteger(amount) || amount < 0) {
    return { valid: false, message: 'Nominal potongan harus berupa bilangan Rupiah bulat >= 0' }
  }

  const reason = typeof reasonValue === 'string' ? reasonValue.trim() : ''
  if (amount > 0 && (reason.length < 3 || reason.length > 100)) {
    return {
      valid: false,
      message: 'Alasan potongan wajib diisi (3–100 karakter) jika nominal potongan di atas 0',
    }
  }
  return { valid: true, amount, reason }
}
