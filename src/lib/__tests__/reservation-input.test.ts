import { describe, expect, it } from 'vitest'
import { hasTariffOverride, validateNominalDiscount } from '../reservation-input'

describe('reservation input safety', () => {
  it('detects an override value including zero so POST and PUT can reject it', () => {
    expect(hasTariffOverride({ tarifPerMalam: 0 })).toBe(true)
    expect(hasTariffOverride({ tarifPerMalam: 80000 })).toBe(true)
    expect(hasTariffOverride({ tarifPerMalam: null })).toBe(false)
    expect(hasTariffOverride({})).toBe(false)
  })

  it('requires a whole non-negative Rupiah amount and a 3–100 character reason when positive', () => {
    expect(validateNominalDiscount(32000, 'Promo')).toEqual({
      valid: true,
      amount: 32000,
      reason: 'Promo',
    })
    expect(validateNominalDiscount(0, '')).toEqual({ valid: true, amount: 0, reason: '' })
    expect(validateNominalDiscount(-1, 'Promo').valid).toBe(false)
    expect(validateNominalDiscount(1.5, 'Promo').valid).toBe(false)
    expect(validateNominalDiscount(1, '').valid).toBe(false)
    expect(validateNominalDiscount(1, 'ok').valid).toBe(false)
    expect(validateNominalDiscount(1, 'x'.repeat(101)).valid).toBe(false)
  })
})
