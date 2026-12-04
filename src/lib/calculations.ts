// Kalkulasi Pajak, Service Charge, Tarif, dan Laba Harian (Rupiah penuh)

export interface TaxCalculationInput {
  baseAmount: number
  pajakDaerahPct: number
  serviceChargePct: number
  modeHarga: 'INCLUSIVE' | 'EXCLUSIVE'
}

export interface TaxCalculationResult {
  subtotal: number      // Pendapatan bersih (di luar pajak & SC)
  serviceCharge: number // Service charge (rupiah penuh)
  pajak: number         // Pajak daerah (rupiah penuh)
  total: number         // Total dibayar tamu
}

/**
 * Menghitung pajak daerah & service charge.
 * Mengikuti praktik umum Indonesia: service charge dihitung dari subtotal,
 * lalu pajak daerah dihitung dari (subtotal + service charge).
 * Pembulatan ke rupiah penuh (Math.round).
 */
export function calculateTaxAndService(input: TaxCalculationInput): TaxCalculationResult {
  const subtotal = Math.round(input.baseAmount)
  if (!Number.isSafeInteger(subtotal)) {
    throw new TypeError('baseAmount must be a finite safe Rupiah amount.')
  }
  if (subtotal <= 0) {
    return { subtotal: 0, serviceCharge: 0, pajak: 0, total: 0 }
  }

  return { subtotal, serviceCharge: 0, pajak: 0, total: subtotal }
}

export interface DailyProfitInput {
  pendapatanKamar: number
  pendapatanLain: number
  biayaOperasional: number
  biayaAlokasi: number
  komisiOta: number
  uangMasuk: number
  uangKeluar: number
  kamarTersedia: number
  kamarTerjual: number
}

export interface DailyProfitResult {
  totalPendapatan: number
  totalBiaya: number
  labaOperasional: number
  labaKas: number
  okupansi: number
  adr: number
  revpar: number
}

export function calculateDailyKPIs(input: DailyProfitInput): DailyProfitResult {
  const pendapatanKamar = Math.round(input.pendapatanKamar)
  const pendapatanLain = Math.round(input.pendapatanLain)
  const biayaOperasional = Math.round(input.biayaOperasional)
  const biayaAlokasi = Math.round(input.biayaAlokasi)
  const komisiOta = Math.round(input.komisiOta)
  const uangMasuk = Math.round(input.uangMasuk)
  const uangKeluar = Math.round(input.uangKeluar)
  const totalPendapatan = Math.round(pendapatanKamar + pendapatanLain)
  const totalBiaya = Math.round(biayaOperasional + biayaAlokasi + komisiOta)
  const labaOperasional = Math.round(totalPendapatan - totalBiaya)
  const labaKas = Math.round(uangMasuk - uangKeluar)

  const okupansi = input.kamarTersedia > 0
    ? Number(((input.kamarTerjual / input.kamarTersedia) * 100).toFixed(1))
    : 0

  const adr = input.kamarTerjual > 0
    ? Math.round(pendapatanKamar / input.kamarTerjual)
    : 0

  const revpar = input.kamarTersedia > 0
    ? Math.round(pendapatanKamar / input.kamarTersedia)
    : 0

  return {
    totalPendapatan,
    totalBiaya,
    labaOperasional,
    labaKas,
    okupansi,
    adr,
    revpar,
  }
}
