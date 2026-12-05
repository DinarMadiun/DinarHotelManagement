// UNCONFIRMED: ask the owner
export const DISCOUNT_FREE_LIMIT_PERCENT = 20

export const DISCOUNT_FINANCIAL_KEY_MESSAGE =
  'Potongan di atas 20% perlu Kunci Keuangan'

export function isDiscountAboveFreeLimit(amount: number, subtotal: number): boolean {
  if (
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    !Number.isSafeInteger(subtotal) ||
    subtotal < 0
  ) {
    throw new TypeError('Discount and subtotal must be non-negative whole Rupiah amounts.')
  }
  if (subtotal === 0) return amount > 0
  const limit = Math.floor(
    (Math.floor(subtotal / 100) * DISCOUNT_FREE_LIMIT_PERCENT +
      Math.floor((subtotal % 100) * DISCOUNT_FREE_LIMIT_PERCENT / 100))
  )
  return amount > limit
}
