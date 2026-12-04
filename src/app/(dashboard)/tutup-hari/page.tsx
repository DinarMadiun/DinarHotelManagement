'use client'

import { useCallback, useEffect, useState } from 'react'
import { Moon, Lock, Unlock, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { formatRupiah, formatTanggalPendek, formatPersen } from '@/lib/format'
import { useFinancialKey } from '@/components/FinancialKeyContext'

interface PreviewData {
  tanggal: string
  status: 'OPEN' | 'CLOSED'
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
  labaOperasional: number
  labaKas: number
  uangMasuk: number
  uangKeluar: number
  posisiKas: number
  uangMasukByMethod?: Record<string, number>
  kasDiharapkan?: number | null
  kasAktual?: number | null
  selisihKas?: number | null
  catatanSetoran?: string | null
}

interface PendingCheckout {
  id: string
  kodeBooking: string
  guest: { nama: string }
  room: { nomor: string } | null
  folio: { balance: number } | null
}

interface HistoryItem {
  id: string
  tanggalBisnis: string
  status: string
  calcVersion?: string
  okupansi: number
  pendapatanKamar: number
  pendapatanLain: number
  totalBiaya: number
  labaOperasional: number
  uangMasuk: number
  uangKeluar: number
  labaKas: number
  closedBy: { nama: string } | null
}

export default function TutupHariPage() {
  const { unlocked: financialUnlocked } = useFinancialKey()
  const [tanggal, setTanggal] = useState('')
  const [preview, setPreview] = useState<PreviewData | null>(null)
  const [pendingCheckOuts, setPendingCheckOuts] = useState<PendingCheckout[]>([])
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [lockedAcknowledgement, setLockedAcknowledgement] = useState<{
    id: string
    status: 'CLOSED'
  } | null>(null)
  const [kasAktual, setKasAktual] = useState('')
  const [catatanSetoran, setCatatanSetoran] = useState('')

  const loadData = useCallback(async (tgl: string, showLoading = true) => {
    if (showLoading) setLoading(true)
    const res = await fetch(
      tgl ? `/api/tutup-hari?tanggal=${encodeURIComponent(tgl)}` : '/api/tutup-hari'
    )
    if (res.ok) {
      const data = await res.json()
      if (!tgl && typeof data.tanggal === 'string') {
        setTanggal(data.tanggal)
      }
      if (!financialUnlocked && typeof data.tanggal === 'string') {
        setTanggal(data.tanggal)
      }
      setPreview(data.preview)
      setPendingCheckOuts(data.pendingCheckOuts || [])
      setHistory(data.history || [])
      if (financialUnlocked) {
        setKasAktual(
          data.preview.kasAktual == null ? '' : String(data.preview.kasAktual)
        )
        setCatatanSetoran(data.preview.catatanSetoran ?? '')
      } else {
        setKasAktual('')
        setCatatanSetoran('')
      }
    }
    setLoading(false)
  }, [financialUnlocked])

  useEffect(() => {
    async function loadCurrentDay() {
      await loadData(tanggal, false)
    }
    void loadCurrentDay()
  }, [loadData, tanggal])

  async function handleCloseDay() {
    setProcessing(true)
    setMsg(null)
    const res = await fetch('/api/tutup-hari', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tanggal,
        postRoomCharges: true,
        kasAktual,
        catatanSetoran,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setMsg({ type: 'err', text: data.error || 'Gagal menutup hari bisnis' })
    } else if (!financialUnlocked) {
      setLockedAcknowledgement({ id: data.id, status: data.status })
      setPreview((current) =>
        current ? { ...current, status: data.status } : current
      )
    } else {
      setLockedAcknowledgement(null)
      setMsg({ type: 'ok', text: `Hari bisnis ${tanggal} berhasil ditutup & dikunci.` })
      await loadData(tanggal)
    }
    setProcessing(false)
  }

  async function handleSaveSetoran() {
    setProcessing(true)
    setMsg(null)
    const res = await fetch('/api/tutup-hari', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'ADJUST_SETORAN',
        tanggal,
        kasAktual,
        catatanSetoran,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setMsg({ type: 'err', text: data.error || 'Gagal memperbarui setoran kas.' })
    } else {
      setMsg({ type: 'ok', text: 'Setoran kas dan selisih berhasil diperbarui.' })
      await loadData(tanggal)
    }
    setProcessing(false)
  }

  async function handleReviewVariance() {
    setProcessing(true)
    setMsg(null)
    const res = await fetch('/api/tutup-hari', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'REVIEW_VARIANCE', tanggal }),
    })
    const data = await res.json()
    if (!res.ok) {
      setMsg({ type: 'err', text: data.error || 'Gagal mencatat tinjauan selisih kas.' })
    } else {
      setMsg({ type: 'ok', text: 'Tinjauan selisih kas berhasil dicatat.' })
    }
    setProcessing(false)
  }

  async function handleReopenDay() {
    const alasan = window.prompt('Masukkan alasan membuka kembali hari bisnis ini:')
    if (!alasan) return
    setProcessing(true)
    setMsg(null)
    const res = await fetch('/api/tutup-hari', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'REOPEN', tanggal, alasan }),
    })
    const data = await res.json()
    if (!res.ok) {
      setMsg({ type: 'err', text: data.error || 'Gagal membuka kembali hari bisnis' })
    } else {
      setMsg({ type: 'ok', text: `Hari bisnis ${tanggal} dibuka kembali.` })
      await loadData(tanggal)
    }
    setProcessing(false)
  }

  if (!financialUnlocked) {
    const receipts = preview?.uangMasukByMethod ?? {}
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <header>
          <h1 className="text-2xl font-bold text-slate-900">Tutup Hari</h1>
          <p className="mt-1 text-sm text-slate-600">
            Data rekonsiliasi rinci tidak tersedia saat Kunci Keuangan terkunci.
          </p>
        </header>
        {msg?.type === 'err' && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {msg.text}
          </p>
        )}
        {loading || !preview ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-slate-500">
            Memuat ringkasan operasional hari ini...
          </div>
        ) : (
          <>
            <section className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm text-slate-500">Kamar tersedia</p>
                <p className="mt-1 text-2xl font-bold">{preview.kamarTersedia}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-sm text-slate-500">Kamar terjual</p>
                <p className="mt-1 text-2xl font-bold">{preview.kamarTerjual}</p>
              </div>
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="font-semibold text-slate-800">
                Penerimaan Hari Ini per Metode
              </h2>
              <ul className="mt-3 divide-y divide-slate-100">
                {Object.entries(receipts).map(([method, amount]) => (
                  <li key={method} className="flex justify-between gap-4 py-2 text-sm">
                    <span>{method.replace(/_/g, ' ')}</span>
                    <span className="font-semibold">{formatRupiah(amount)}</span>
                  </li>
                ))}
                {Object.keys(receipts).length === 0 && (
                  <li className="py-2 text-sm text-slate-500">
                    Belum ada penerimaan tercatat.
                  </li>
                )}
              </ul>
            </section>
            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="font-semibold text-slate-800">Setoran Kas Fisik</h2>
              <p className="text-sm text-slate-600">
                Masukkan jumlah setoran fisik dan catatan opsional. Rincian sistem tidak ditampilkan.
              </p>
              <label className="block text-sm text-slate-700">
                Kas fisik / setoran (Rp)
                <input
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={kasAktual}
                  onChange={(event) => setKasAktual(event.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="block text-sm text-slate-700">
                Catatan (opsional)
                <textarea
                  value={catatanSetoran}
                  onChange={(event) => setCatatanSetoran(event.target.value)}
                  maxLength={2000}
                  rows={2}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
            </section>
            {lockedAcknowledgement && (
              <pre className="overflow-x-auto rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                {JSON.stringify(lockedAcknowledgement)}
              </pre>
            )}
            {preview.status === 'OPEN' && (
              <button
                type="button"
                disabled={processing || !kasAktual.trim()}
                onClick={handleCloseDay}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                {processing ? 'Memproses...' : 'Tutup Hari Sekarang'}
              </button>
            )}
            {preview.status === 'CLOSED' && (
              <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">
                Hari ini sudah ditutup.
              </p>
            )}
          </>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tutup Hari (Night Audit)</h1>
          <p className="text-sm text-slate-500">Rekonsiliasi harian, posting biaya kamar, dan penguncian transaksi harian</p>
        </div>
        <input
          type="date"
          value={tanggal}
          onChange={(e) => {
            setLoading(true)
            setTanggal(e.target.value)
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
        />
      </div>

      {msg && (
        <div className={`flex items-center gap-2 p-3 rounded-lg text-sm border ${
          msg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'
        }`}>
          <CheckCircle2 className="w-4 h-4" />
          <span>{msg.text}</span>
        </div>
      )}

      {loading || !preview ? (
        <div className="p-6 text-slate-500">Memuat preview tutup hari...</div>
      ) : (
        <>
          {/* Pending Check-outs Alert */}
          {pendingCheckOuts.length > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="flex items-center gap-2 text-amber-800 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span>Perhatian: {pendingCheckOuts.length} Tamu Belum Check-Out</span>
              </div>
              <ul className="text-xs text-amber-900 space-y-1 pl-6 list-disc">
                {pendingCheckOuts.map((p) => (
                  <li key={p.id}>
                    {p.guest.nama} (Kamar {p.room?.nomor || '-'}) — Sisa Tagihan: {formatRupiah(p.folio?.balance ?? 0)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Status & Action Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b pb-4">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                  preview.status === 'CLOSED' ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-100 text-indigo-700'
                }`}>
                  <Moon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-bold text-slate-900">Tanggal Bisnis: {formatTanggalPendek(preview.tanggal)}</h2>
                  <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium mt-0.5 ${
                    preview.status === 'CLOSED' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                  }`}>
                    Status: {preview.status === 'CLOSED' ? 'TERTUTUP (TERKUNCI)' : 'TERBUKA'}
                  </span>
                </div>
              </div>

              {preview.status === 'OPEN' ? (
                <button
                  type="button"
                  disabled={processing || !kasAktual.trim()}
                  onClick={handleCloseDay}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>{processing ? 'Memproses...' : 'Tutup Hari Sekarang'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={processing}
                  onClick={handleReopenDay}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-medium cursor-pointer"
                >
                  <Unlock className="w-4 h-4" />
                  <span>Buka Kembali</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-3 bg-slate-50 rounded-lg">
                <p className="text-xs text-slate-500">Kamar Terjual / Tersedia</p>
                <p className="text-lg font-bold">{preview.kamarTerjual} / {preview.kamarTersedia} ({formatPersen(preview.okupansi)})</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <p className="text-xs text-slate-500">Uang Masuk (Tunai / Transfer / RedDoorz)</p>
                <p className="text-lg font-bold text-slate-900">{formatRupiah(Math.round(preview.uangMasuk))}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  T: {formatRupiah(Math.round(preview.uangMasukByMethod?.TUNAI ?? 0))} · Trf:{' '}
                  {formatRupiah(Math.round(preview.uangMasukByMethod?.TRANSFER ?? 0))} · RD:{' '}
                  {formatRupiah(Math.round(preview.uangMasukByMethod?.REDDOORZ ?? 0))}
                </p>
              </div>
              <div className="p-3 bg-slate-50 rounded-lg">
                <p className="text-xs text-slate-500">Pengeluaran Kas</p>
                <p className="text-lg font-bold text-red-600">{formatRupiah(Math.round(preview.uangKeluar))}</p>
              </div>
              <div className="p-3 bg-emerald-50 rounded-lg">
                <p className="text-xs text-emerald-700">Laba Kas</p>
                <p className="text-lg font-bold text-emerald-700">
                  {formatRupiah(Math.round(preview.labaKas))}
                </p>
              </div>
            </div>
            <section className="space-y-4 border-t pt-5">
              <h3 className="font-semibold text-slate-800">Setoran &amp; Selisih Kas</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Kas sistem</p>
                  <p className="mt-1 font-semibold">{formatRupiah(preview.kasDiharapkan ?? 0)}</p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Kas fisik</p>
                  <p className="mt-1 font-semibold">
                    {preview.kasAktual == null ? 'Belum dicatat' : formatRupiah(preview.kasAktual)}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Selisih (fisik - sistem)</p>
                  <p className="mt-1 font-semibold">
                    {preview.selisihKas == null ? 'Belum dihitung' : formatRupiah(preview.selisihKas)}
                  </p>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm text-slate-700">
                  Kas fisik / setoran (Rp)
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={kasAktual}
                    onChange={(event) => setKasAktual(event.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
                <label className="block text-sm text-slate-700">
                  Catatan setoran (opsional)
                  <textarea
                    value={catatanSetoran}
                    onChange={(event) => setCatatanSetoran(event.target.value)}
                    maxLength={2000}
                    rows={2}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
              </div>
              {preview.status === 'CLOSED' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={processing || !kasAktual.trim()}
                    onClick={handleSaveSetoran}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  >
                    Simpan Penyesuaian Setoran
                  </button>
                  <button
                    type="button"
                    disabled={processing}
                    onClick={handleReviewVariance}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
                  >
                    Catat Tinjauan Selisih
                  </button>
                </div>
              )}
              {preview.catatanSetoran && (
                <p className="text-sm text-slate-600">
                  Catatan tersimpan: {preview.catatanSetoran}
                </p>
              )}
            </section>
          </div>

          {/* History Table */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200 font-semibold text-sm text-slate-800">
              Riwayat Tutup Hari
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="py-3 px-4">Tanggal Bisnis</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Versi</th>
                    <th className="py-3 px-4">Okupansi</th>
                    <th className="py-3 px-4 text-right">Uang Masuk</th>
                    <th className="py-3 px-4 text-right">Pengeluaran</th>
                    <th className="py-3 px-4 text-right">Laba Kas</th>
                    <th className="py-3 px-4">Ditutup Oleh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-slate-500">Belum ada riwayat tutup hari.</td>
                    </tr>
                  ) : (
                    history.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2.5 px-4 font-medium">{formatTanggalPendek(h.tanggalBisnis)}</td>
                        <td className="py-2.5 px-4">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                            h.status === 'CLOSED' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                          }`}>
                            {h.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500">{h.calcVersion || 'WIB_CASH_V2'}</td>
                        <td className="py-2.5 px-4">{formatPersen(h.okupansi)}</td>
                        <td className="py-2.5 px-4 text-right">{formatRupiah(Math.round(h.uangMasuk))}</td>
                        <td className="py-2.5 px-4 text-right">{formatRupiah(Math.round(h.uangKeluar))}</td>
                        <td className="py-2.5 px-4 text-right font-semibold text-emerald-700">{formatRupiah(Math.round(h.labaKas))}</td>
                        <td className="py-2.5 px-4 text-slate-600">{h.closedBy?.nama || '-'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
