'use client'

import { useEffect, useState } from 'react'
import {
  AlertCircle,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  History,
  Percent,
  Save,
  Wallet,
} from 'lucide-react'
import { formatPersen, formatTanggalPendek } from '@/lib/format'
import { useFinancialKey } from '@/components/FinancialKeyContext'
import {
  BUKU_TAMU_RESET_PERIOD_OPTIONS,
  SETORAN_RUMUS_MODE_OPTIONS,
} from '@/lib/property-settings'
import { formatBukuTamuDisplay } from '@/lib/sequence-number'

interface PropertyData {
  id: string
  nama: string
  alamat: string | null
  kota: string | null
  provinsi: string | null
  zonaWaktu: string
  jamCheckIn: string
  jamCheckOut: string
  cutOffHariBisnis: string
  mataUang: string
  telepon: string | null
  email: string | null
  rekeningTransfer?: string | null
  namaPenandatangan?: string | null
  lateCheckOutPct: number
  setoranRumusMode?: string
  kasAwalSetoran?: number
  bukuTamuPrefix?: string
  bukuTamuZeroPad?: number
  bukuTamuResetPeriod?: string
  bukuTamuStartingNumber?: number
}

interface TaxConfigData {
  id: string
  pajakDaerahPct: number
  serviceChargePct: number
  modeHarga: 'EXCLUSIVE' | 'INCLUSIVE' | string
  berlakuSejak: string
  aktif: boolean
}

interface PropertyFormState {
  nama: string
  alamat: string
  kota: string
  provinsi: string
  zonaWaktu: string
  jamCheckIn: string
  jamCheckOut: string
  cutOffHariBisnis: string
  telepon: string
  email: string
  rekeningTransfer: string
  namaPenandatangan: string
  lateCheckOutPct: string
  setoranRumusMode: string
  kasAwalSetoran: string
  bukuTamuPrefix: string
  bukuTamuZeroPad: string
  bukuTamuResetPeriod: string
  bukuTamuStartingNumber: string
}

interface TaxFormState {
  pajakDaerahPct: string
  serviceChargePct: string
  modeHarga: 'EXCLUSIVE' | 'INCLUSIVE'
}

const ZONA_WAKTU_OPTIONS = [
  { value: 'Asia/Jakarta', label: 'WIB — Asia/Jakarta (UTC+7)' },
  { value: 'Asia/Makassar', label: 'WITA — Asia/Makassar (UTC+8)' },
  { value: 'Asia/Jayapura', label: 'WIT — Asia/Jayapura (UTC+9)' },
]

function formatWaktu(dateStr: string): string {
  const d = new Date(dateStr)
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d)
}

export default function PropertiPage() {
  const { unlocked: financialUnlocked, loading: keyLoading } = useFinancialKey()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [lateCheckOutPct, setLateCheckOutPct] = useState<number | null>(null)

  const [propertyForm, setPropertyForm] = useState<PropertyFormState>({
    nama: '',
    alamat: '',
    kota: '',
    provinsi: '',
    zonaWaktu: 'Asia/Jakarta',
    jamCheckIn: '14:00',
    jamCheckOut: '12:00',
    cutOffHariBisnis: '00:00',
    telepon: '',
    email: '',
    rekeningTransfer: '',
    namaPenandatangan: '',
    lateCheckOutPct: '10',
    setoranRumusMode: 'TUNAI_MIN_TUNAI_EXPENSE',
    kasAwalSetoran: '0',
    bukuTamuPrefix: '',
    bukuTamuZeroPad: '0',
    bukuTamuResetPeriod: 'YEARLY',
    bukuTamuStartingNumber: '1',
  })

  const [taxForm, setTaxForm] = useState<TaxFormState>({
    pajakDaerahPct: '0',
    serviceChargePct: '0',
    modeHarga: 'EXCLUSIVE',
  })

  const [taxHistory, setTaxHistory] = useState<TaxConfigData[]>([])

  const [savingProperty, setSavingProperty] = useState(false)
  const [propertyMessage, setPropertyMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const [savingTax, setSavingTax] = useState(false)
  const [taxMessage, setTaxMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  useEffect(() => {
    let active = true

    async function fetchProperti() {
      try {
        const res = await fetch('/api/properti')
        const data = await res.json()

        if (!res.ok) {
          if (active) setLoadError(data.error || 'Gagal memuat data properti.')
          return
        }

        if (!active) return

        const prop: PropertyData | null = data.property
        if (prop) {
          if (typeof prop.lateCheckOutPct === 'number') {
            setLateCheckOutPct(prop.lateCheckOutPct)
          }
          setPropertyForm({
            nama: prop.nama ?? '',
            alamat: prop.alamat ?? '',
            kota: prop.kota ?? '',
            provinsi: prop.provinsi ?? '',
            zonaWaktu: prop.zonaWaktu || 'Asia/Jakarta',
            jamCheckIn: prop.jamCheckIn || '14:00',
            jamCheckOut: prop.jamCheckOut || '12:00',
            cutOffHariBisnis: prop.cutOffHariBisnis || '00:00',
            telepon: prop.telepon ?? '',
            email: prop.email ?? '',
            rekeningTransfer: prop.rekeningTransfer ?? '',
            namaPenandatangan: prop.namaPenandatangan ?? '',
            lateCheckOutPct:
              typeof prop.lateCheckOutPct === 'number'
                ? String(prop.lateCheckOutPct)
                : '10',
            setoranRumusMode:
              prop.setoranRumusMode || 'TUNAI_MIN_TUNAI_EXPENSE',
            kasAwalSetoran:
              typeof prop.kasAwalSetoran === 'number'
                ? String(Math.round(prop.kasAwalSetoran))
                : '0',
            bukuTamuPrefix: prop.bukuTamuPrefix ?? '',
            bukuTamuZeroPad:
              typeof prop.bukuTamuZeroPad === 'number'
                ? String(prop.bukuTamuZeroPad)
                : '0',
            bukuTamuResetPeriod: prop.bukuTamuResetPeriod || 'YEARLY',
            bukuTamuStartingNumber:
              typeof prop.bukuTamuStartingNumber === 'number'
                ? String(prop.bukuTamuStartingNumber)
                : '1',
          })
        }

        const tax: TaxConfigData | null = data.taxConfig
        if (tax) {
          setTaxForm({
            pajakDaerahPct: '0',
            serviceChargePct: '0',
            modeHarga: tax.modeHarga === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE',
          })
        }

        setTaxHistory(Array.isArray(data.taxHistory) ? data.taxHistory : [])
      } catch {
        if (active) setLoadError('Gagal terhubung ke server.')
      } finally {
        if (active) setLoading(false)
      }
    }

    fetchProperti()
    return () => {
      active = false
    }
  }, [financialUnlocked])

  async function handleSaveProperty(e: React.FormEvent) {
    e.preventDefault()
    setPropertyMessage(null)
    setSavingProperty(true)

    try {
      const res = await fetch('/api/properti', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nama: propertyForm.nama,
          alamat: propertyForm.alamat,
          kota: propertyForm.kota,
          provinsi: propertyForm.provinsi,
          zonaWaktu: propertyForm.zonaWaktu,
          jamCheckIn: propertyForm.jamCheckIn,
          jamCheckOut: propertyForm.jamCheckOut,
          cutOffHariBisnis: propertyForm.cutOffHariBisnis,
          telepon: propertyForm.telepon,
          email: propertyForm.email,
          rekeningTransfer: propertyForm.rekeningTransfer,
          namaPenandatangan: propertyForm.namaPenandatangan,
          lateCheckOutPct: Number(propertyForm.lateCheckOutPct),
          setoranRumusMode: propertyForm.setoranRumusMode,
          kasAwalSetoran: Number(propertyForm.kasAwalSetoran),
          bukuTamuPrefix: propertyForm.bukuTamuPrefix,
          bukuTamuZeroPad: Number(propertyForm.bukuTamuZeroPad),
          bukuTamuResetPeriod: propertyForm.bukuTamuResetPeriod,
          bukuTamuStartingNumber: Number(propertyForm.bukuTamuStartingNumber),
        }),
      })
      const data = await res.json()

      if (!res.ok) {
        setPropertyMessage({
          type: 'error',
          text: data.error || 'Gagal menyimpan profil properti.',
        })
        return
      }

      if (data.property) {
        const p: PropertyData = data.property
        if (typeof p.lateCheckOutPct === 'number') {
          setLateCheckOutPct(p.lateCheckOutPct)
        }
        setPropertyForm({
          nama: p.nama ?? '',
          alamat: p.alamat ?? '',
          kota: p.kota ?? '',
          provinsi: p.provinsi ?? '',
          zonaWaktu: p.zonaWaktu || 'Asia/Jakarta',
          jamCheckIn: p.jamCheckIn || '14:00',
          jamCheckOut: p.jamCheckOut || '12:00',
          cutOffHariBisnis: p.cutOffHariBisnis || '00:00',
          telepon: p.telepon ?? '',
          email: p.email ?? '',
          rekeningTransfer: p.rekeningTransfer ?? '',
          namaPenandatangan: p.namaPenandatangan ?? '',
          lateCheckOutPct:
            typeof p.lateCheckOutPct === 'number' ? String(p.lateCheckOutPct) : '10',
          setoranRumusMode: p.setoranRumusMode || 'TUNAI_MIN_TUNAI_EXPENSE',
          kasAwalSetoran:
            typeof p.kasAwalSetoran === 'number'
              ? String(Math.round(p.kasAwalSetoran))
              : '0',
          bukuTamuPrefix: p.bukuTamuPrefix ?? '',
          bukuTamuZeroPad:
            typeof p.bukuTamuZeroPad === 'number' ? String(p.bukuTamuZeroPad) : '0',
          bukuTamuResetPeriod: p.bukuTamuResetPeriod || 'YEARLY',
          bukuTamuStartingNumber:
            typeof p.bukuTamuStartingNumber === 'number'
              ? String(p.bukuTamuStartingNumber)
              : '1',
        })
      }

      setPropertyMessage({
        type: 'success',
        text: 'Profil properti berhasil diperbarui.',
      })
    } catch {
      setPropertyMessage({
        type: 'error',
        text: 'Terjadi kesalahan jaringan saat menyimpan properti.',
      })
    } finally {
      setSavingProperty(false)
    }
  }

  async function handleSaveTax(e: React.FormEvent) {
    e.preventDefault()
    setTaxMessage(null)
    setSavingTax(true)

    try {
      const res = await fetch('/api/properti', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          taxConfig: {
            pajakDaerahPct: 0,
            serviceChargePct: 0,
            modeHarga: taxForm.modeHarga,
          },
        }),
      })
      const data = await res.json()

      if (!res.ok) {
        setTaxMessage({
          type: 'error',
          text: data.error || 'Gagal menyimpan pengaturan pajak.',
        })
        return
      }

      if (data.taxConfig) {
        setTaxForm({
          pajakDaerahPct: '0',
          serviceChargePct: '0',
          modeHarga:
            data.taxConfig.modeHarga === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE',
        })
      }
      if (Array.isArray(data.taxHistory)) {
        setTaxHistory(data.taxHistory)
      }

      setTaxMessage({
        type: 'success',
        text: 'Pengaturan pajak & service charge berhasil diperbarui.',
      })
    } catch {
      setTaxMessage({
        type: 'error',
        text: 'Terjadi kesalahan jaringan saat menyimpan pengaturan pajak.',
      })
    } finally {
      setSavingTax(false)
    }
  }

  if (loading || keyLoading) {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="h-8 w-64 bg-slate-200 rounded animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-96 bg-white rounded-xl border border-slate-200 animate-pulse" />
          <div className="h-96 bg-white rounded-xl border border-slate-200 animate-pulse" />
        </div>
      </div>
    )
  }

  if (!financialUnlocked) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <header>
          <h1 className="text-2xl font-bold text-slate-900">Profil Properti</h1>
          <p className="mt-1 text-sm text-slate-500">
            Informasi operasional properti.
          </p>
        </header>
        {loadError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {loadError}
          </p>
        )}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900">Informasi Properti</h2>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-500">Nama</dt>
              <dd className="font-medium">{propertyForm.nama || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Alamat</dt>
              <dd className="font-medium">{propertyForm.alamat || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Telepon</dt>
              <dd className="font-medium">{propertyForm.telepon || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Jam Check-in</dt>
              <dd className="font-medium">{propertyForm.jamCheckIn || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Jam Check-out</dt>
              <dd className="font-medium">{propertyForm.jamCheckOut || '-'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Persentase Late Check-out</dt>
              <dd className="font-medium">
                {lateCheckOutPct === null ? '-' : `${lateCheckOutPct}%`}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    )
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-indigo-600" />
            <span>Setup Properti &amp; Pajak</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Kelola profil hotel dan jam operasional. Pajak dan service charge ditetapkan 0%.
          </p>
        </div>
      </div>

      {loadError && (
        <div className="flex items-center gap-2 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form Profil Properti */}
        <section className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2 bg-slate-50/70">
            <Building2 className="w-4 h-4 text-indigo-600" />
            <h2 className="font-semibold text-slate-900">Profil Properti</h2>
          </div>

          <form onSubmit={handleSaveProperty} className="p-5 space-y-4">
            {propertyMessage && (
              <div
                className={`flex items-center gap-2 p-3 rounded-lg text-sm border ${
                  propertyMessage.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {propertyMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{propertyMessage.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Nama Properti / Hotel <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={propertyForm.nama}
                  onChange={(e) =>
                    setPropertyForm((prev) => ({ ...prev, nama: e.target.value }))
                  }
                  placeholder="Contoh: Hotel Din.Ar"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Alamat Lengkap
                </label>
                <textarea
                  rows={2}
                  value={propertyForm.alamat}
                  onChange={(e) =>
                    setPropertyForm((prev) => ({ ...prev, alamat: e.target.value }))
                  }
                  placeholder="Jalan, nomor, kelurahan/kecamatan"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Kota / Kabupaten
                </label>
                <input
                  type="text"
                  value={propertyForm.kota}
                  onChange={(e) =>
                    setPropertyForm((prev) => ({ ...prev, kota: e.target.value }))
                  }
                  placeholder="Contoh: Jakarta"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Provinsi
                </label>
                <input
                  type="text"
                  value={propertyForm.provinsi}
                  onChange={(e) =>
                    setPropertyForm((prev) => ({ ...prev, provinsi: e.target.value }))
                  }
                  placeholder="Contoh: DKI Jakarta"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Telepon
                </label>
                <input
                  type="text"
                  value={propertyForm.telepon}
                  onChange={(e) =>
                    setPropertyForm((prev) => ({ ...prev, telepon: e.target.value }))
                  }
                  placeholder="Contoh: 021-5550123"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Email Properti
                </label>
                <input
                  type="email"
                  value={propertyForm.email}
                  onChange={(e) =>
                    setPropertyForm((prev) => ({ ...prev, email: e.target.value }))
                  }
                  placeholder="reservasi@hotel.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Nama Penandatangan Kuitansi
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={propertyForm.namaPenandatangan}
                  onChange={(e) =>
                    setPropertyForm((prev) => ({
                      ...prev,
                      namaPenandatangan: e.target.value,
                    }))
                  }
                  placeholder="Contoh: Ibu Rina (Manajer Operasional)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Jika diisi, nama ini dicetak di bagian tanda tangan kuitansi kunjungan tamu.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-3">
                <Clock className="w-3.5 h-3.5" />
                <span>Operasional &amp; Zona Waktu</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="sm:col-span-2 lg:col-span-1">
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Zona Waktu
                  </label>
                  <select
                    value={propertyForm.zonaWaktu}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        zonaWaktu: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {ZONA_WAKTU_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Jam Check-In
                  </label>
                  <input
                    type="time"
                    value={propertyForm.jamCheckIn}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        jamCheckIn: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Jam Check-Out
                  </label>
                  <input
                    type="time"
                    value={propertyForm.jamCheckOut}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        jamCheckOut: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Cut-Off Hari Bisnis
                  </label>
                  <input
                    type="time"
                    value={propertyForm.cutOffHariBisnis}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        cutOffHariBisnis: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Late Check-Out (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={propertyForm.lateCheckOutPct}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        lateCheckOutPct: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-3">
                <Wallet className="w-3.5 h-3.5" />
                <span>Setoran &amp; Rekening Transfer</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Rekening Transfer Hotel
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={propertyForm.rekeningTransfer}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        rekeningTransfer: e.target.value,
                      }))
                    }
                    placeholder="Contoh: BCA 1234567890 a.n. Hotel Din.Ar"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Rumus Setoran Kas
                  </label>
                  <select
                    value={propertyForm.setoranRumusMode}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        setoranRumusMode: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {SETORAN_RUMUS_MODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Kas Awal Setoran (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={propertyForm.kasAwalSetoran}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        kasAwalSetoran: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mb-3">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Format Penomoran Buku Tamu</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Prefix Buku Tamu
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={propertyForm.bukuTamuPrefix}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        bukuTamuPrefix: e.target.value,
                      }))
                    }
                    placeholder="Contoh: BT-"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Zero Padding (0–12)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="12"
                    step="1"
                    value={propertyForm.bukuTamuZeroPad}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        bukuTamuZeroPad: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Periode Reset
                  </label>
                  <select
                    value={propertyForm.bukuTamuResetPeriod}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        bukuTamuResetPeriod: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {BUKU_TAMU_RESET_PERIOD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    Nomor Awal
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={propertyForm.bukuTamuStartingNumber}
                    onChange={(e) =>
                      setPropertyForm((prev) => ({
                        ...prev,
                        bukuTamuStartingNumber: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Hanya berlaku saat counter periode pertama kali dibuat.
                  </p>
                </div>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Pratinjau nomor:{' '}
                <span className="font-mono font-semibold text-slate-800">
                  {formatBukuTamuDisplay(
                    Math.max(1, Math.trunc(Number(propertyForm.bukuTamuStartingNumber) || 1)),
                    {
                      prefix: propertyForm.bukuTamuPrefix,
                      zeroPad: Math.min(
                        12,
                        Math.max(0, Math.trunc(Number(propertyForm.bukuTamuZeroPad) || 0))
                      ),
                    }
                  )}
                </span>
              </p>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={savingProperty}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-sm font-medium rounded-lg transition cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{savingProperty ? 'Menyimpan...' : 'Simpan Profil Properti'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* Form Pengaturan Pajak & Service Charge */}
        <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden h-fit">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2 bg-slate-50/70">
            <Percent className="w-4 h-4 text-indigo-600" />
            <h2 className="font-semibold text-slate-900">Pajak &amp; Service Charge</h2>
          </div>

          <form onSubmit={handleSaveTax} className="p-5 space-y-4">
            {taxMessage && (
              <div
                className={`flex items-center gap-2 p-3 rounded-lg text-sm border ${
                  taxMessage.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {taxMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{taxMessage.text}</span>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Pajak Daerah / PB1 (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                required
                readOnly
                value={taxForm.pajakDaerahPct}
                className="w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Service Charge (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                required
                readOnly
                value={taxForm.serviceChargePct}
                className="w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              Pajak daerah dan service charge ditetapkan 0% sesuai kebijakan harga Hotel Din.Ar.
            </p>

            <button
              type="submit"
              disabled={savingTax}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white text-sm font-medium rounded-lg transition cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{savingTax ? 'Menyimpan...' : 'Simpan Pengaturan Pajak'}</span>
            </button>
          </form>
        </section>
      </div>

      {/* Table Riwayat Perubahan Pajak */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-600" />
            <h2 className="font-semibold text-slate-900">Riwayat Perubahan Pajak</h2>
          </div>
          <span className="text-xs text-slate-500">{taxHistory.length} entri</span>
        </div>

        {taxHistory.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Belum ada riwayat perubahan konfigurasi pajak.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-semibold">Berlaku Sejak</th>
                  <th className="px-5 py-3 font-semibold">Pajak Daerah</th>
                  <th className="px-5 py-3 font-semibold">Service Charge</th>
                  <th className="px-5 py-3 font-semibold">Mode Harga</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {taxHistory.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 text-slate-800 whitespace-nowrap">
                      <span className="font-medium">
                        {formatTanggalPendek(item.berlakuSejak)}
                      </span>{' '}
                      <span className="text-xs text-slate-500">
                        {formatWaktu(item.berlakuSejak)}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-slate-800 font-medium">
                      {formatPersen(item.pajakDaerahPct)}
                    </td>
                    <td className="px-5 py-3 text-slate-800 font-medium">
                      {formatPersen(item.serviceChargePct)}
                    </td>
                    <td className="px-5 py-3">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          item.modeHarga === 'INCLUSIVE'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {item.modeHarga === 'INCLUSIVE'
                          ? 'INCLUSIVE'
                          : 'EXCLUSIVE'}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      {item.aktif ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                          Riwayat
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
