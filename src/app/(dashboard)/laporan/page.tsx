'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { BarChart3, Printer, TrendingUp, Wallet, BedDouble } from 'lucide-react'
import { formatRupiah, formatPersen } from '@/lib/format'
import { useFinancialKey } from '@/components/FinancialKeyContext'

interface DailyFlash {
  tanggal: string
  kamarTersedia: number
  kamarTerjual: number
  okupansi: number
  adr: number
  revpar: number
  pendapatanKamar: number
  pendapatanLain: number
  totalPendapatan: number
  totalPajak: number
  totalServiceCharge: number
  biayaOperasional: number
  biayaAlokasi: number
  komisiOta: number
  totalBiaya: number
  labaOperasional?: number
  labaKas?: number
  uangMasuk: number
  uangKeluar: number
  posisiKas: number
  uangMasukByMethod?: Record<string, number>
  isClosed?: boolean
}

interface PeriodSummary {
  totalPendapatan: number
  totalBiaya: number
  labaOperasional?: number
  labaKas?: number
  uangMasuk: number
  uangMasukByMethod: Record<string, number>
  uangKeluar: number
  kamarTersedia: number
  kamarTerjual: number
  okupansi: number
}

interface LaporanResponse {
  tanggal: string
  bulan: string
  canViewProfit: boolean
  dailyFlash: DailyFlash
  yesterdayFlash: DailyFlash
  mtd: PeriodSummary
  ytd: PeriodSummary
  usaliMonthly: {
    bulan: string
    totalPendapatan: number
    biayaDepartemen: number
    biayaTakTerdistribusi: number
    biayaTetap: number
    totalBiaya: number
    gop?: number
    labaBersihOperasional?: number
    departemen: Record<string, { pendapatan: number; biaya: number; labaDepartemen?: number }>
  }
  expenseByCategory: { categoryId: string; nama: string; departemen: string; realisasi: number; alokasi: number; total: number }[]
  revenueByCategory: { kategori: string; nominal: number; pajak: number; serviceCharge: number; total: number }[]
}

export default function LaporanPage() {
  const { unlocked: financialUnlocked, loading: keyLoading } = useFinancialKey()
  const [tanggal, setTanggal] = useState('')
  const [bulan, setBulan] = useState('')
  const [data, setData] = useState<LaporanResponse | null>(null)
  const [loading, setLoading] = useState(true)

  async function loadReport(tgl: string, bln: string, showLoading = true) {
    if (showLoading) setLoading(true)
    const res = await fetch(`/api/laporan?tanggal=${tgl}&bulan=${bln}`)
    if (res.ok) {
      setData(await res.json())
    }
    setLoading(false)
  }

  useEffect(() => {
    async function loadCurrentReport() {
      if (!tanggal || !bulan) {
        const res = await fetch('/api/laporan')
        if (res.ok) {
          const report: LaporanResponse = await res.json()
          setData(report)
          setTanggal(report.tanggal)
          setBulan(report.bulan || report.tanggal.slice(0, 7))
        }
        setLoading(false)
        return
      }
      await loadReport(tanggal, bulan, false)
    }
    void loadCurrentReport()
  }, [tanggal, bulan])

  if (loading || keyLoading || !data) {
    return <div className="p-6 text-slate-500">Memuat Daily Flash Report...</div>
  }

  if (!financialUnlocked) {
    const receipts = data.dailyFlash.uangMasukByMethod ?? {}
    return (
      <div className="space-y-6">
        <header>
          <h1 className="text-2xl font-bold text-slate-900">Ringkasan Operasional Hari Ini</h1>
          <p className="mt-1 text-sm text-slate-500">
            Data keuangan terperinci tidak tersedia saat Kunci Keuangan terkunci.
          </p>
        </header>
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-medium text-slate-500">Kamar tersedia</h2>
            <p className="mt-1 text-2xl font-bold">{data.dailyFlash.kamarTersedia}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-medium text-slate-500">Kamar terjual</h2>
            <p className="mt-1 text-2xl font-bold">{data.dailyFlash.kamarTerjual}</p>
          </div>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-800">Penerimaan Hari Ini per Metode</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {Object.entries(receipts).map(([method, amount]) => (
              <li key={method} className="flex justify-between gap-4 py-2 text-sm">
                <span>{method.replace(/_/g, ' ')}</span>
                <span className="font-semibold">{formatRupiah(amount)}</span>
              </li>
            ))}
            {Object.keys(receipts).length === 0 && (
              <li className="py-2 text-sm text-slate-500">Belum ada penerimaan tercatat.</li>
            )}
          </ul>
        </section>
      </div>
    )
  }

  const f = data.dailyFlash
  const y = data.yesterdayFlash
  const deltaUangMasuk = Math.round(f.uangMasuk - y.uangMasuk)

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-indigo-600" />
            <span>Daily Flash &amp; Laba Kas Harian</span>
          </h1>
          <p className="text-sm text-slate-500">
            Ringkasan okupansi, uang masuk (Tunai, Transfer, RedDoorz), pengeluaran &amp; laba kas berbasis WIB
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <input
            type="date"
            value={tanggal}
            onChange={(e) => {
              setLoading(true)
              setTanggal(e.target.value)
            }}
            className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
          />
          <input
            type="month"
            value={bulan}
            onChange={(e) => {
              setLoading(true)
              setBulan(e.target.value)
            }}
            className="px-3 py-2 border border-slate-300 rounded-lg text-xs bg-white"
          />
          <Link
            href={`/api/exports/daily?tanggal=${encodeURIComponent(data.tanggal)}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium hover:bg-slate-50"
          >
            Ekspor Harian
          </Link>
          <Link
            href={`/api/exports/monthly?bulan=${encodeURIComponent(data.bulan)}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium hover:bg-slate-50"
          >
            Ekspor Bulanan
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 text-white rounded-lg text-xs font-medium cursor-pointer"
          >
            <Printer className="w-4 h-4" /> Cetak PDF
          </button>
        </div>
      </div>

      {/* Hero KPI Cards (Mobile-friendly for Owner) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Okupansi Hari Ini</span>
            <BedDouble className="w-4 h-4 text-indigo-500" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{formatPersen(f.okupansi)}</p>
          <p className="text-xs text-slate-500 mt-1">
            {f.kamarTerjual} / {f.kamarTersedia} kamar
          </p>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Uang Masuk Hari Ini</span>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1">{formatRupiah(Math.round(f.uangMasuk))}</p>
          <p className={`text-xs mt-1 ${deltaUangMasuk >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
            {deltaUangMasuk >= 0 ? '+' : ''}{formatRupiah(deltaUangMasuk)} vs kemarin
          </p>
        </div>

        {data.canViewProfit && (
          <>
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Pengeluaran Hari Ini</span>
                <Wallet className="w-4 h-4 text-red-500" />
              </div>
              <p className="text-2xl font-bold text-red-600 mt-1">{formatRupiah(Math.round(f.uangKeluar))}</p>
              <p className="text-xs text-slate-500 mt-1">
                Tunai {formatRupiah(Math.round(f.uangMasukByMethod?.TUNAI ?? 0))} · Transfer{' '}
                {formatRupiah(Math.round(f.uangMasukByMethod?.TRANSFER ?? 0))}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                RedDoorz {formatRupiah(Math.round(f.uangMasukByMethod?.REDDOORZ ?? 0))}
              </p>
            </div>

            <div className="bg-gradient-to-br from-indigo-600 to-blue-700 text-white p-4 rounded-xl shadow-sm">
              <div className="flex items-center justify-between text-xs text-indigo-100">
                <span>Laba Kas Harian</span>
                <Wallet className="w-4 h-4" />
              </div>
              <p className="text-2xl font-bold mt-1">{formatRupiah(Math.round(f.labaKas ?? 0))}</p>
              <p className="text-xs text-indigo-100 mt-1">
                Masuk {formatRupiah(Math.round(f.uangMasuk))} · Keluar {formatRupiah(Math.round(f.uangKeluar))}
              </p>
            </div>
          </>
        )}
      </div>

      {data.canViewProfit && (
        <section className="grid gap-4 md:grid-cols-2">
          {[
            { label: 'MTD', summary: data.mtd },
            { label: 'YTD', summary: data.ytd },
          ].map(({ label, summary }) => {
            const period = summary
            return (
              <article key={String(label)} className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-semibold text-slate-800">Arus Kas {String(label)}</h2>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <dt>Penerimaan tunai</dt>
                  <dd className="text-right">{formatRupiah(Math.round(period.uangMasukByMethod.TUNAI ?? 0))}</dd>
                  <dt>Penerimaan transfer</dt>
                  <dd className="text-right">{formatRupiah(Math.round(period.uangMasukByMethod.TRANSFER ?? 0))}</dd>
                  <dt>Penerimaan RedDoorz</dt>
                  <dd className="text-right">{formatRupiah(Math.round(period.uangMasukByMethod.REDDOORZ ?? 0))}</dd>
                  <dt>Total uang masuk</dt>
                  <dd className="text-right font-medium">{formatRupiah(Math.round(period.uangMasuk))}</dd>
                  <dt>Total pengeluaran</dt>
                  <dd className="text-right">{formatRupiah(Math.round(period.uangKeluar))}</dd>
                  <dt className="font-semibold">Laba kas</dt>
                  <dd className="text-right font-semibold">{formatRupiah(Math.round(period.labaKas ?? 0))}</dd>
                  <dt>Okupansi</dt>
                  <dd className="text-right">{formatPersen(period.okupansi)}</dd>
                </dl>
              </article>
            )
          })}
        </section>
      )}

      {/* Expense Breakdown */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <h3 className="font-semibold text-sm text-slate-800">Pengeluaran per Kategori (Bulan {data.bulan})</h3>
        <div className="space-y-2 text-xs">
          {data.expenseByCategory.length === 0 ? (
            <p className="text-slate-500">Belum ada pengeluaran tercatat.</p>
          ) : (
            data.expenseByCategory.map((e) => (
              <div key={e.categoryId} className="flex justify-between items-center py-1.5 border-b border-slate-100">
                <div>
                  <span className="font-medium">{e.nama}</span>
                  <span className="block text-[10px] text-slate-400">{e.departemen.replace(/_/g, ' ')}</span>
                </div>
                <span className="font-semibold text-red-600">{formatRupiah(Math.round(e.total))}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
