'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertCircle, CheckCircle2, CreditCard, RefreshCw } from 'lucide-react'
import { formatRupiah, formatTanggalPendek } from '@/lib/format'

interface RoomTypeTariffItem {
  id: string
  roomTypeId: string
  tarifDasar: number
  tarifLebih2Tamu: number
  berlakuSejak: string
  roomType: {
    id: string
    nama: string
    kapasitas: number
  }
}

export default function TarifPage() {
  const [tariffs, setTariffs] = useState<RoomTypeTariffItem[]>([])
  const [fetchedAtMs, setFetchedAtMs] = useState(0)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  const fetchTariffData = useCallback(async (showLoading = true) => {
    if (showLoading) {
      setLoading(true)
      setErrorMsg('')
    }
    try {
      const res = await fetch('/api/tarif')
      const data = await res.json()
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal memuat daftar tarif')
        return
      }
      setTariffs(data.roomTypeTariffs || [])
      setFetchedAtMs(Date.now())
    } catch {
      setErrorMsg('Gagal terhubung ke server saat memuat daftar tarif')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    async function loadInitialTariffs() {
      await fetchTariffData(false)
    }
    void loadInitialTariffs()
  }, [fetchTariffData])

  const activeTariffIds = useMemo(() => {
    if (!fetchedAtMs) return new Set<string>()
    const latestByType = new Map<string, { id: string; effectiveMs: number }>()
    for (const item of tariffs) {
      const effectiveMs = new Date(item.berlakuSejak).getTime()
      if (Number.isNaN(effectiveMs) || effectiveMs > fetchedAtMs) continue
      const current = latestByType.get(item.roomTypeId)
      if (!current || effectiveMs > current.effectiveMs) {
        latestByType.set(item.roomTypeId, { id: item.id, effectiveMs })
      }
    }
    return new Set(Array.from(latestByType.values(), (v) => v.id))
  }, [tariffs, fetchedAtMs])

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Daftar Tarif Kamar</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Daftar baca-saja tarif standar berdasarkan tipe kamar dan jumlah tamu.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fetchTariffData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
            <CreditCard className="w-3.5 h-3.5" />
            {tariffs.length} Entri Tarif
          </span>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <h2 className="font-semibold text-slate-800">Tarif per Tipe Kamar</h2>
          <span className="text-xs text-slate-500">
            Perubahan tarif mengikuti tabel tarif resmi properti.
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold">Tipe Kamar</th>
                <th className="py-3 px-4 font-semibold text-right">Tarif &le; 2 Tamu / Malam</th>
                <th className="py-3 px-4 font-semibold text-right">Tarif &gt; 2 Tamu / Malam</th>
                <th className="py-3 px-4 font-semibold text-center">Kapasitas</th>
                <th className="py-3 px-4 font-semibold">Berlaku Sejak</th>
                <th className="py-3 px-4 font-semibold text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Memuat daftar tarif...
                  </td>
                </tr>
              ) : tariffs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Belum ada tarif kamar yang terdaftar.
                  </td>
                </tr>
              ) : (
                tariffs.map((tariff) => {
                  const isActive = activeTariffIds.has(tariff.id)
                  return (
                    <tr key={tariff.id} className="hover:bg-slate-50/70 transition">
                      <td className="py-3.5 px-4 font-semibold text-slate-900">
                        {tariff.roomType?.nama || '-'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-semibold text-slate-900">
                        {formatRupiah(tariff.tarifDasar)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-medium text-indigo-700">
                        {formatRupiah(tariff.tarifLebih2Tamu)}
                      </td>
                      <td className="py-3.5 px-4 text-center text-xs text-slate-600">
                        {tariff.roomType?.kapasitas ?? 2} tamu
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {formatTanggalPendek(tariff.berlakuSejak)}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {isActive ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            Berlaku
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                            Riwayat / Jadwal
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
