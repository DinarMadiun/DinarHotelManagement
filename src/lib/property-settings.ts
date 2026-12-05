import { SETORAN_RUMUS_MODES, type SetoranRumusMode } from './cash-basis'
import { type BukuTamuResetPeriod } from './sequence-number'
import { parseHhMmToMinutes } from './wib-time'

export const ALLOWED_BUKU_TAMU_RESET_PERIODS = ['YEARLY', 'MONTHLY', 'NEVER'] as const

export const SETORAN_RUMUS_MODE_OPTIONS: ReadonlyArray<{
  value: SetoranRumusMode
  label: string
}> = [
  {
    value: 'TUNAI_MIN_TUNAI_EXPENSE',
    label: 'Tunai Masuk - Pengeluaran Tunai',
  },
  {
    value: 'TUNAI_MIN_CASH_AND_PETTY_EXPENSE',
    label: 'Tunai Masuk - (Pengeluaran Tunai + Kas Kecil)',
  },
  {
    value: 'TUNAI_GROSS',
    label: 'Tunai Masuk Kotor (Tanpa Dikurangi Pengeluaran)',
  },
]

export const BUKU_TAMU_RESET_PERIOD_OPTIONS: ReadonlyArray<{
  value: BukuTamuResetPeriod
  label: string
}> = [
  { value: 'YEARLY', label: 'Tahunan (Reset setiap 1 Januari)' },
  { value: 'MONTHLY', label: 'Bulanan (Reset setiap awal bulan)' },
  { value: 'NEVER', label: 'Tidak Pernah Reset (Berlanjut)' },
]

export const ALLOWED_ZONA_WAKTU = [
  'Asia/Jakarta',
  'Asia/Makassar',
  'Asia/Jayapura',
] as const

export interface ValidatedPropertySettings {
  nama?: string
  alamat?: string | null
  kota?: string | null
  provinsi?: string | null
  zonaWaktu?: string
  jamCheckIn?: string
  jamCheckOut?: string
  cutOffHariBisnis?: string
  telepon?: string | null
  email?: string | null
  rekeningTransfer?: string | null
  namaPenandatangan?: string | null
  lateCheckOutPct?: number
  setoranRumusMode?: SetoranRumusMode
  kasAwalSetoran?: number
  bukuTamuPrefix?: string
  bukuTamuZeroPad?: number
  bukuTamuResetPeriod?: BukuTamuResetPeriod
  bukuTamuStartingNumber?: number
}

function parseOptionalNullableString(
  raw: unknown,
  fieldLabel: string,
  maxLength: number
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null) return { ok: true, value: null }
  if (typeof raw !== 'string') {
    return { ok: false, error: `${fieldLabel} harus berupa teks.` }
  }
  const trimmed = raw.trim()
  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `${fieldLabel} maksimal ${maxLength} karakter.`,
    }
  }
  return { ok: true, value: trimmed || null }
}

function parseRequiredHhMm(
  raw: unknown,
  fieldLabel: string
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: `${fieldLabel} wajib diisi dalam format HH:mm.` }
  }
  const trimmed = raw.trim()
  try {
    parseHhMmToMinutes(trimmed)
    return { ok: true, value: trimmed }
  } catch {
    return { ok: false, error: `${fieldLabel} harus berformat HH:mm (00:00-23:59).` }
  }
}

export function validatePropertySettingsPayload(
  body: Record<string, unknown>
):
  | { ok: true; data: ValidatedPropertySettings }
  | { ok: false; error: string } {
  const data: ValidatedPropertySettings = {}

  if (body.nama !== undefined) {
    if (typeof body.nama !== 'string' || !body.nama.trim()) {
      return { ok: false, error: 'Nama properti wajib diisi.' }
    }
    const trimmed = body.nama.trim()
    if (trimmed.length > 120) {
      return { ok: false, error: 'Nama properti maksimal 120 karakter.' }
    }
    data.nama = trimmed
  }

  for (const [key, label, maxLen] of [
    ['alamat', 'Alamat', 500],
    ['kota', 'Kota / Kabupaten', 100],
    ['provinsi', 'Provinsi', 100],
    ['telepon', 'Telepon', 50],
    ['email', 'Email properti', 120],
    ['rekeningTransfer', 'Rekening transfer', 500],
    ['namaPenandatangan', 'Nama penandatangan', 120],
  ] as const) {
    if (body[key] !== undefined) {
      const parsed = parseOptionalNullableString(body[key], label, maxLen)
      if (!parsed.ok) return parsed
      data[key] = parsed.value
    }
  }

  if (body.zonaWaktu !== undefined) {
    if (
      typeof body.zonaWaktu !== 'string' ||
      !(ALLOWED_ZONA_WAKTU as readonly string[]).includes(body.zonaWaktu.trim())
    ) {
      return { ok: false, error: 'Zona waktu tidak valid.' }
    }
    data.zonaWaktu = body.zonaWaktu.trim()
  }

  for (const [key, label] of [
    ['jamCheckIn', 'Jam check-in'],
    ['jamCheckOut', 'Jam check-out'],
    ['cutOffHariBisnis', 'Cut-off hari bisnis'],
  ] as const) {
    if (body[key] !== undefined) {
      const parsed = parseRequiredHhMm(body[key], label)
      if (!parsed.ok) return parsed
      data[key] = parsed.value
    }
  }

  if (body.lateCheckOutPct !== undefined) {
    const num = Number(body.lateCheckOutPct)
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      return {
        ok: false,
        error: 'Persentase late check-out harus antara 0 dan 100.',
      }
    }
    data.lateCheckOutPct = num
  }

  if (body.setoranRumusMode !== undefined) {
    if (
      typeof body.setoranRumusMode !== 'string' ||
      !(SETORAN_RUMUS_MODES as readonly string[]).includes(body.setoranRumusMode)
    ) {
      return { ok: false, error: 'Mode rumus setoran tidak valid.' }
    }
    data.setoranRumusMode = body.setoranRumusMode as SetoranRumusMode
  }

  if (body.kasAwalSetoran !== undefined) {
    if (typeof body.kasAwalSetoran === 'string' && !body.kasAwalSetoran.trim()) {
      return { ok: false, error: 'Kas awal setoran wajib berupa bilangan bulat >= 0.' }
    }
    const num = Number(body.kasAwalSetoran)
    if (!Number.isSafeInteger(num) || num < 0) {
      return {
        ok: false,
        error: 'Kas awal setoran harus berupa bilangan bulat non-negatif (>= 0).',
      }
    }
    data.kasAwalSetoran = num
  }

  if (body.bukuTamuPrefix !== undefined) {
    if (typeof body.bukuTamuPrefix !== 'string') {
      return { ok: false, error: 'Prefix Buku Tamu harus berupa teks.' }
    }
    if (/[\r\n]/.test(body.bukuTamuPrefix) || body.bukuTamuPrefix.length > 20) {
      return {
        ok: false,
        error: 'Prefix Buku Tamu maksimal 20 karakter tanpa baris baru.',
      }
    }
    data.bukuTamuPrefix = body.bukuTamuPrefix
  }

  if (body.bukuTamuZeroPad !== undefined) {
    if (typeof body.bukuTamuZeroPad === 'string' && !body.bukuTamuZeroPad.trim()) {
      return { ok: false, error: 'Zero padding Buku Tamu harus antara 0 sampai 12.' }
    }
    const num = Number(body.bukuTamuZeroPad)
    if (!Number.isSafeInteger(num) || num < 0 || num > 12) {
      return {
        ok: false,
        error: 'Zero padding Buku Tamu harus bilangan bulat antara 0 sampai 12.',
      }
    }
    data.bukuTamuZeroPad = num
  }

  if (body.bukuTamuResetPeriod !== undefined) {
    if (
      typeof body.bukuTamuResetPeriod !== 'string' ||
      !(ALLOWED_BUKU_TAMU_RESET_PERIODS as readonly string[]).includes(
        body.bukuTamuResetPeriod
      )
    ) {
      return {
        ok: false,
        error: 'Periode reset Buku Tamu harus YEARLY, MONTHLY, atau NEVER.',
      }
    }
    data.bukuTamuResetPeriod = body.bukuTamuResetPeriod as BukuTamuResetPeriod
  }

  if (body.bukuTamuStartingNumber !== undefined) {
    if (
      typeof body.bukuTamuStartingNumber === 'string' &&
      !body.bukuTamuStartingNumber.trim()
    ) {
      return { ok: false, error: 'Nomor awal Buku Tamu harus bilangan bulat >= 1.' }
    }
    const num = Number(body.bukuTamuStartingNumber)
    if (!Number.isSafeInteger(num) || num < 1) {
      return {
        ok: false,
        error: 'Nomor awal Buku Tamu harus bilangan bulat >= 1.',
      }
    }
    data.bukuTamuStartingNumber = num
  }

  return { ok: true, data }
}
