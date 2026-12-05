'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'
import { KeyRound, LockKeyhole, X } from 'lucide-react'

interface FinancialKeyContextValue {
  unlocked: boolean
  loading: boolean
  refreshSession: () => Promise<boolean>
}

const FinancialKeyContext = createContext<FinancialKeyContextValue | null>(null)

export function useFinancialKey() {
  const context = useContext(FinancialKeyContext)
  if (!context) {
    throw new Error('useFinancialKey must be used within FinancialKeyProvider')
  }
  return context
}

export function FinancialKeyProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [unlocked, setUnlocked] = useState(false)
  const [loading, setLoading] = useState(true)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)

  const refreshSession = useCallback(async () => {
    try {
      const response = await fetch('/api/financial-key/session', {
        cache: 'no-store',
      })
      const data: unknown = await response.json()
      const expiry =
        typeof data === 'object' &&
        data !== null &&
        'expiresAt' in data &&
        typeof data.expiresAt === 'string'
          ? new Date(data.expiresAt).getTime()
          : Number.NaN
      const isUnlocked =
        response.ok &&
        typeof data === 'object' &&
        data !== null &&
        'unlocked' in data &&
        data.unlocked === true &&
        Number.isFinite(expiry) &&
        expiry > Date.now()
      setUnlocked(isUnlocked)
      setExpiresAt(isUnlocked ? expiry : null)
      return isUnlocked
    } catch {
      setUnlocked(false)
      setExpiresAt(null)
      return false
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const initialRequest = window.setTimeout(() => void refreshSession(), 0)
    const interval = window.setInterval(() => {
      void refreshSession()
    }, 30_000)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void refreshSession()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.clearTimeout(initialRequest)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [refreshSession])

  useEffect(() => {
    if (expiresAt === null) return
    const expiryTimer = window.setTimeout(() => {
      setUnlocked(false)
      setExpiresAt(null)
      void refreshSession()
    }, Math.max(0, expiresAt - Date.now()))
    return () => window.clearTimeout(expiryTimer)
  }, [expiresAt, refreshSession])

  return (
    <FinancialKeyContext.Provider value={{ unlocked, loading, refreshSession }}>
      {children}
    </FinancialKeyContext.Provider>
  )
}

export function FinancialKeyControl() {
  const { unlocked, loading, refreshSession } = useFinancialKey()
  const [modal, setModal] = useState<'unlock' | 'change' | null>(null)
  const [currentKey, setCurrentKey] = useState('')
  const [newKey, setNewKey] = useState('')
  const [confirmKey, setConfirmKey] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)

  function closeModal() {
    setModal(null)
    setCurrentKey('')
    setNewKey('')
    setConfirmKey('')
    setError('')
    setNotice('')
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    if (modal === 'change' && newKey !== confirmKey) {
      setError('Konfirmasi kunci baru tidak sama.')
      return
    }

    setSubmitting(true)
    try {
      const response = await fetch(
        modal === 'unlock'
          ? '/api/financial-key/unlock'
          : '/api/financial-key/change',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            modal === 'unlock'
              ? { key: currentKey }
              : { currentKey, newKey }
          ),
        }
      )
      if (!response.ok) {
        setError(
          modal === 'unlock'
            ? 'Kunci Keuangan tidak dapat dibuka. Periksa kembali kunci dan coba lagi.'
            : 'Kunci Keuangan tidak dapat diubah. Periksa kunci lama dan kebijakan kunci baru.'
        )
        return
      }

      setCurrentKey('')
      setNewKey('')
      setConfirmKey('')
      if (modal === 'unlock') {
        const sessionUnlocked = await refreshSession()
        if (sessionUnlocked) closeModal()
        else setError('Sesi Kunci Keuangan tidak dapat diverifikasi.')
      } else {
        await refreshSession()
        setNotice('Kunci Keuangan berhasil diubah. Silakan buka kembali dengan kunci baru.')
        setModal('unlock')
      }
    } catch {
      setError('Gagal terhubung ke server. Silakan coba kembali.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <div className="rounded-lg border border-slate-700 bg-slate-800/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            {unlocked ? (
              <KeyRound className="h-4 w-4 text-emerald-400" />
            ) : (
              <LockKeyhole className="h-4 w-4 text-amber-400" />
            )}
            <span className="font-medium text-slate-200">
              {loading
                ? 'Memeriksa Kunci Keuangan...'
                : unlocked
                  ? 'Kunci Keuangan terbuka'
                  : 'Kunci Keuangan terkunci'}
            </span>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setError('')
              setNotice('')
              setModal(unlocked ? 'change' : 'unlock')
            }}
            className="rounded-md border border-slate-600 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            {unlocked ? 'Ganti Kunci' : 'Buka Kunci'}
          </button>
        </div>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="financial-key-title"
            className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 id="financial-key-title" className="text-lg font-semibold text-slate-900">
                  {modal === 'unlock' ? 'Buka Kunci Keuangan' : 'Ganti Kunci Keuangan'}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {modal === 'unlock'
                    ? 'Masukkan kunci untuk membuka fitur keuangan.'
                    : 'Masukkan kunci saat ini dan kunci baru.'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Tutup"
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {notice && (
              <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
                {notice}
              </p>
            )}
            {error && (
              <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {error}
              </p>
            )}

            <form onSubmit={submit} className="space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                {modal === 'unlock' ? 'Kunci Keuangan' : 'Kunci saat ini'}
                <input
                  type="password"
                  autoComplete="off"
                  required
                  value={currentKey}
                  onChange={(event) => setCurrentKey(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>

              {modal === 'change' && (
                <>
                  <label className="block text-sm font-medium text-slate-700">
                    Kunci baru
                    <input
                      type="password"
                      autoComplete="off"
                      required
                      value={newKey}
                      onChange={(event) => setNewKey(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Ulangi kunci baru
                    <input
                      type="password"
                      autoComplete="off"
                      required
                      value={confirmKey}
                      onChange={(event) => setConfirmKey(event.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                </>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  {submitting ? 'Memproses...' : modal === 'unlock' ? 'Buka Kunci' : 'Ubah Kunci'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  )
}
