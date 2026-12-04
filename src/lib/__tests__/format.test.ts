import { describe, expect, it } from 'vitest'
import { terbilangRupiah } from '../format'

describe('terbilangRupiah', () => {
  it.each([
    [0, 'Nol rupiah'],
    [1, 'Satu rupiah'],
    [11, 'Sebelas rupiah'],
    [21, 'Dua puluh satu rupiah'],
    [100, 'Seratus rupiah'],
    [1001, 'Seribu satu rupiah'],
    [1250500.4, 'Satu juta dua ratus lima puluh ribu lima ratus rupiah'],
    [-2500, 'Minus dua ribu lima ratus rupiah'],
  ])('converts %s to Indonesian Rupiah words', (amount, expected) => {
    expect(terbilangRupiah(amount)).toBe(expected)
  })

  it('rejects non-finite amounts', () => {
    expect(() => terbilangRupiah(Number.NaN)).toThrow(/finite safe integer/)
  })
})
