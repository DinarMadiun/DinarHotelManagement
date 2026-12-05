// Format utilities untuk Indonesia

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount)
}

export function formatTanggal(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d)
}

export function formatTanggalPendek(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d)
}

export function formatTanggalWaktuWib(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d)
}

export function parseDateOnlyWib(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > new Date(Date.UTC(year, month, 0)).getUTCDate()
  ) {
    return null
  }
  return new Date(`${value}T00:00:00+07:00`)
}

export function formatRentangTanggalWib(
  checkIn: string,
  checkOut: string,
  nights: number
): string {
  if (!parseDateOnlyWib(checkIn) || !parseDateOnlyWib(checkOut) || nights < 0) return ''

  const format = (value: string) => {
    const date = parseDateOnlyWib(value)
    if (!date) return ''
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(date)
  }
  const checkInLabel = format(checkIn)
  const checkOutLabel = format(checkOut)
  if (!checkInLabel || !checkOutLabel) return ''
  return `${checkInLabel} → ${checkOutLabel} (${nights} malam)`
}

export function formatPersen(value: number): string {
  return `${value.toFixed(1)}%`
}

export function formatAngka(value: number): string {
  return new Intl.NumberFormat('id-ID').format(value)
}

export function hitungJumlahMalam(checkIn: Date, checkOut: Date): number {
  const diff = checkOut.getTime() - checkIn.getTime()
  return Math.ceil(diff / (1000 * 60 * 60 * 24))
}

export function maskIdentitas(nomor: string): string {
  if (!nomor || nomor.length < 4) return '****'
  return '****' + nomor.slice(-4)
}

const TERBILANG_DIGITS = [
  'nol',
  'satu',
  'dua',
  'tiga',
  'empat',
  'lima',
  'enam',
  'tujuh',
  'delapan',
  'sembilan',
  'sepuluh',
  'sebelas',
]

function terbilangInteger(value: number): string {
  if (value < 12) return TERBILANG_DIGITS[value]
  if (value < 20) return `${terbilangInteger(value - 10)} belas`
  if (value < 100) {
    return `${terbilangInteger(Math.floor(value / 10))} puluh${
      value % 10 ? ` ${terbilangInteger(value % 10)}` : ''
    }`
  }
  if (value < 200) return `seratus${value > 100 ? ` ${terbilangInteger(value - 100)}` : ''}`
  if (value < 1000) {
    return `${terbilangInteger(Math.floor(value / 100))} ratus${
      value % 100 ? ` ${terbilangInteger(value % 100)}` : ''
    }`
  }
  if (value < 2000) return `seribu${value > 1000 ? ` ${terbilangInteger(value - 1000)}` : ''}`

  const scales = [
    { value: 1_000_000_000_000_000, label: 'kuadriliun' },
    { value: 1_000_000_000_000, label: 'triliun' },
    { value: 1_000_000_000, label: 'miliar' },
    { value: 1_000_000, label: 'juta' },
    { value: 1_000, label: 'ribu' },
  ]
  const scale = scales.find((item) => value >= item.value)
  if (!scale) throw new RangeError('Rupiah amount is outside the supported range.')
  const wholeScale = Math.floor(value / scale.value)
  const remainder = value % scale.value
  const scaleWords =
    scale.label === 'ribu' && wholeScale === 1
      ? 'seribu'
      : `${terbilangInteger(wholeScale)} ${scale.label}`
  return `${scaleWords}${remainder ? ` ${terbilangInteger(remainder)}` : ''}`
}

export function terbilangRupiah(amount: number): string {
  const rounded = Math.round(amount)
  if (!Number.isFinite(rounded) || !Number.isSafeInteger(rounded)) {
    throw new TypeError('Rupiah amount must be a finite safe integer.')
  }
  const words =
    rounded < 0
      ? `minus ${terbilangInteger(Math.abs(rounded))}`
      : terbilangInteger(rounded)
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} rupiah`
}
