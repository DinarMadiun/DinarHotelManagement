'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  ArrowRightLeft,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  List,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
  XCircle,
  Zap,
} from 'lucide-react'
import {
  formatRupiah,
  formatRentangTanggalWib,
  formatTanggal,
  formatTanggalPendek,
  hitungJumlahMalam,
} from '@/lib/format'
import {
  MAX_GUEST_ADDRESS_LENGTH,
  formatGuestAddress,
  validateGuestAddress,
} from '@/lib/guest-validation'
import { isAfterNoonWib } from '@/lib/wib-time'
import { useFinancialKey } from '@/components/FinancialKeyContext'

interface RoomType {
  id: string
  nama: string
  kapasitas: number
}

interface Room {
  id: string
  nomor: string
  lantai: number | null
  roomTypeId: string
  roomType?: RoomType
  status: string
  aktif: boolean
}

interface Guest {
  id: string
  nama: string
  telepon: string | null
  email: string | null
  alamat: string | null
  kewarganegaraan: string
  jenisIdentitas: string | null
  nomorIdentitas: string | null
  flagVip: boolean
  flagBlacklist: boolean
}

interface GuestSearchResult {
  id: string
  nama: string
  telepon: string | null
  lastStay: string | null
}

interface FolioSummary {
  id: string
  nomorFolio: string
  status: string
  totalCharge: number
  totalPayment: number
  balance: number
}

interface Reservation {
  id: string
  kodeBooking: string
  guestId: string
  guest: Guest
  roomId: string | null
  room: Room | null
  tanggalCheckIn: string
  tanggalCheckOut: string
  jumlahMalam: number
  jumlahDewasa: number
  jumlahAnak: number
  tarifPerMalam: number
  totalTarif: number
  totalPajak: number
  totalServiceCharge: number
  totalKeseluruhan: number
  sumberBooking: string
  status: string
  alasanBatal: string | null
  catatan: string | null
  folio?: FolioSummary | null
}

interface ReservationPricePreview {
  nights: number
  subtotal: number
  discount: number
  total: number
  requiresFinancialKey: boolean
  rooms: Array<{
    roomId: string
    roomNumber: string
    roomTypeName: string
    ratePerNight: number
    nights: number
    subtotal: number
    discount: number
    total: number
  }>
}

type StatusTab = 'Semua' | 'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT' | 'CANCELLED'
type ViewMode = 'list' | 'tape'

const STATUS_TABS: { key: StatusTab; label: string }[] = [
  { key: 'Semua', label: 'Semua' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'CHECKED_IN', label: 'Checked-In' },
  { key: 'CHECKED_OUT', label: 'Checked-Out' },
  { key: 'CANCELLED', label: 'Dibatalkan' },
]

const SUMBER_BOOKING_OPTIONS = [
  { value: 'WALK_IN', label: 'Walk-In' },
  { value: 'LANGSUNG', label: 'Langsung (Direct)' },
  { value: 'TELEPON_WA', label: 'Telepon / WhatsApp' },
  { value: 'OTA_TRAVELOKA', label: 'OTA - Traveloka' },
  { value: 'OTA_BOOKING', label: 'OTA - Booking.com' },
  { value: 'OTA_AGODA', label: 'OTA - Agoda' },
  { value: 'OTA_TIKET', label: 'OTA - Tiket.com' },
  { value: 'KORPORAT', label: 'Korporat' },
]

function toDateInputValue(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + days)
  return toDateInputValue(d)
}

function normalizeDayKey(dateInput: string | Date): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput
  return d.toISOString().slice(0, 10)
}

function getStatusBadge(status: string) {
  switch (status) {
    case 'CONFIRMED':
      return 'bg-indigo-100 text-indigo-800 border-indigo-200'
    case 'TENTATIVE':
      return 'bg-amber-100 text-amber-800 border-amber-200'
    case 'CHECKED_IN':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200'
    case 'CHECKED_OUT':
      return 'bg-slate-100 text-slate-700 border-slate-200'
    case 'CANCELLED':
      return 'bg-red-100 text-red-700 border-red-200'
    case 'NO_SHOW':
      return 'bg-orange-100 text-orange-800 border-orange-200'
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200'
  }
}

function getStatusLabel(status: string): string {
  switch (status) {
    case 'CONFIRMED':
      return 'Confirmed'
    case 'TENTATIVE':
      return 'Tentative'
    case 'CHECKED_IN':
      return 'Checked-In'
    case 'CHECKED_OUT':
      return 'Checked-Out'
    case 'CANCELLED':
      return 'Dibatalkan'
    case 'NO_SHOW':
      return 'No-Show'
    default:
      return status
  }
}

function getSumberLabel(sumber: string): string {
  const found = SUMBER_BOOKING_OPTIONS.find((s) => s.value === sumber)
  return found ? found.label : sumber
}

export default function ReservasiPage() {
  const { unlocked: financialUnlocked } = useFinancialKey()
  const todayStr = useMemo(() => toDateInputValue(new Date()), [])
  const tomorrowStr = useMemo(() => addDays(todayStr, 1), [todayStr])

  const [reservations, setReservations] = useState<Reservation[]>([])
  const [rooms, setRooms] = useState<Room[]>([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  const [activeTab, setActiveTab] = useState<StatusTab>('Semua')
  const [searchQuery, setSearchQuery] = useState('')
  const [viewMode, setViewMode] = useState<ViewMode>('list')
  const [tapeStartDate, setTapeStartDate] = useState(todayStr)

  // Modal Buat Reservasi / Walk-in
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [isWalkIn, setIsWalkIn] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState('')

  const [oldGuestSearch, setOldGuestSearch] = useState('')
  const [oldGuestSearchState, setOldGuestSearchState] = useState<{
    query: string
    guests: GuestSearchResult[]
    error?: string
  } | null>(null)
  const [selectedGuest, setSelectedGuest] = useState<Guest | null>(null)
  const [guestName, setGuestName] = useState('')
  const [guestPhone, setGuestPhone] = useState('')
  const [guestAlamat, setGuestAlamat] = useState('')
  const [guestNationality, setGuestNationality] = useState('Indonesia')
  const [guestIdentityType, setGuestIdentityType] = useState('KTP')
  const [guestIdentityNumber, setGuestIdentityNumber] = useState('')
  const [saveGuestForNextTime, setSaveGuestForNextTime] = useState(false)
  const [duplicateState, setDuplicateState] = useState<{
    key: string
    guest: GuestSearchResult | null
    error?: string
  } | null>(null)
  const [guestDetailLoading, setGuestDetailLoading] = useState(false)
  const [tanggalCheckIn, setTanggalCheckIn] = useState(todayStr)
  const [tanggalCheckOut, setTanggalCheckOut] = useState(tomorrowStr)
  const [roomId, setRoomId] = useState('')
  const [additionalRoomIds, setAdditionalRoomIds] = useState<string[]>([])
  const [availableRooms, setAvailableRooms] = useState<Room[]>([])
  const [checkingAvailability, setCheckingAvailability] = useState(false)
  const [sumberBooking, setSumberBooking] = useState('LANGSUNG')
  const [diskonNominal, setDiskonNominal] = useState('')
  const [alasanDiskon, setAlasanDiskon] = useState('')
  const [jumlahDewasa, setJumlahDewasa] = useState('1')
  const [jumlahAnak, setJumlahAnak] = useState('0')
  const [catatan, setCatatan] = useState('')
  const [pricePreviewState, setPricePreviewState] = useState<{
    query: string
    preview?: ReservationPricePreview
    error?: string
  } | null>(null)

  // Action Modals
  const [actionLoading, setActionLoading] = useState(false)
  const [checkInTarget, setCheckInTarget] = useState<Reservation | null>(null)
  const [checkInRoomId, setCheckInRoomId] = useState('')
  const [checkInGuestAlamat, setCheckInGuestAlamat] = useState('')
  const [checkInModalError, setCheckInModalError] = useState('')
  const [checkOutTarget, setCheckOutTarget] = useState<Reservation | null>(null)
  const [checkOutModalError, setCheckOutModalError] = useState('')
  const [checkOutPaymentMethod, setCheckOutPaymentMethod] = useState('TUNAI')
  const [checkOutDecision, setCheckOutDecision] = useState<'CHARGE' | 'WAIVE'>('CHARGE')
  const [checkOutWaiverReason, setCheckOutWaiverReason] = useState('')
  const [moveRoomTarget, setMoveRoomTarget] = useState<Reservation | null>(null)
  const [moveNewRoomId, setMoveNewRoomId] = useState('')
  const [extendTarget, setExtendTarget] = useState<Reservation | null>(null)
  const [extendNewCheckOut, setExtendNewCheckOut] = useState('')
  const [cancelTarget, setCancelTarget] = useState<Reservation | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [selectedBlock, setSelectedBlock] = useState<Reservation | null>(null)

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(''), 4000)
  }, [])

  const fetchAllData = useCallback(async (showLoading = true) => {
    if (showLoading) {
      setLoading(true)
      setError('')
    }
    try {
      const [resReservasi, resKamar] = await Promise.all([
        fetch('/api/reservasi'),
        fetch('/api/kamar'),
      ])

      if (!resReservasi.ok) {
        const d = await resReservasi.json().catch(() => ({}))
        throw new Error(d.error || 'Gagal memuat data reservasi')
      }

      const [dataRes, dataKamar] = await Promise.all([
        resReservasi.json(),
        resKamar.ok ? resKamar.json() : Promise.resolve({ rooms: [] }),
      ])

      setReservations(dataRes.reservations || [])
      setRooms(dataKamar.rooms || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan saat memuat data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const query = oldGuestSearch.trim()
    if (query.length < 3) return

    let cancelled = false
    const timer = setTimeout(() => {
      void fetch(`/api/tamu/search?q=${encodeURIComponent(query)}`)
        .then(async (response) => {
          const data = await response.json()
          if (!response.ok) throw new Error(data.error || 'Gagal mencari tamu lama')
          if (!cancelled) setOldGuestSearchState({ query, guests: data.guests || [] })
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setOldGuestSearchState({
              query,
              guests: [],
              error: error instanceof Error ? error.message : 'Gagal mencari tamu lama',
            })
          }
        })
    }, 250)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [oldGuestSearch])

  const duplicateSearchKey = `${guestName.trim().toLowerCase()}\u0000${guestPhone.trim()}`
  useEffect(() => {
    const nama = guestName.trim()
    const telepon = guestPhone.trim()
    if (selectedGuest || !nama || !telepon) return
    const query = nama.length >= 3 ? nama : telepon
    if (query.length < 3) return

    let cancelled = false
    const params = new URLSearchParams({ q: query, nama, telepon })
    void fetch(`/api/tamu/search?${params.toString()}`)
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Gagal memeriksa tamu serupa')
        if (!cancelled) {
          setDuplicateState({ key: duplicateSearchKey, guest: data.duplicate ?? null })
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDuplicateState({
            key: duplicateSearchKey,
            guest: null,
            error: error instanceof Error ? error.message : 'Gagal memeriksa tamu serupa',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [duplicateSearchKey, guestName, guestPhone, selectedGuest])

  useEffect(() => {
    async function loadInitialData() {
      await fetchAllData(false)
    }
    void loadInitialData()
  }, [fetchAllData])

  // Check room availability when dates change inside modal
  useEffect(() => {
    if (!showCreateModal) return
    if (!tanggalCheckIn || !tanggalCheckOut || tanggalCheckOut <= tanggalCheckIn) return

    let cancelled = false
    async function checkAvail() {
      try {
        const res = await fetch(
          `/api/reservasi?checkAvailability=1&checkIn=${encodeURIComponent(
            tanggalCheckIn
          )}&checkOut=${encodeURIComponent(tanggalCheckOut)}`
        )
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) {
          const avail: Room[] = data.rooms || []
          setAvailableRooms(avail)
          setRoomId((prev) => (prev && avail.some((r) => r.id === prev) ? prev : ''))
          setAdditionalRoomIds((prev) => prev.filter((id) => avail.some((r) => r.id === id)))
        }
      } catch {
        // ignore transient error
      } finally {
        if (!cancelled) setCheckingAvailability(false)
      }
    }
    checkAvail()
    return () => {
      cancelled = true
    }
  }, [showCreateModal, tanggalCheckIn, tanggalCheckOut])

  function openCreateModal(walkInMode: boolean, presetRoomId = '', presetDate = '') {
    const ci = presetDate || todayStr
    const co = addDays(ci, 1)
    setIsWalkIn(walkInMode)
    setFormError('')
    setOldGuestSearch('')
    setOldGuestSearchState(null)
    setSelectedGuest(null)
    setGuestName('')
    setGuestPhone('')
    setGuestAlamat('')
    setGuestNationality('Indonesia')
    setGuestIdentityType('KTP')
    setGuestIdentityNumber('')
    setSaveGuestForNextTime(false)
    setDuplicateState(null)
    setTanggalCheckIn(ci)
    setTanggalCheckOut(co)
    setCheckingAvailability(true)
    setRoomId(presetRoomId)
    setAdditionalRoomIds([])
    setSumberBooking(walkInMode ? 'WALK_IN' : 'LANGSUNG')
    setDiskonNominal('')
    setAlasanDiskon('')
    setJumlahDewasa('1')
    setJumlahAnak('0')
    setCatatan('')
    setPricePreviewState(null)
    setShowCreateModal(true)
  }

  const guestSearchQuery = oldGuestSearch.trim()
  const oldGuestSearchResults =
    oldGuestSearchState?.query === guestSearchQuery ? oldGuestSearchState.guests : []
  const oldGuestSearchError =
    oldGuestSearchState?.query === guestSearchQuery ? oldGuestSearchState.error ?? '' : ''
  const oldGuestSearchLoading =
    guestSearchQuery.length >= 3 && oldGuestSearchState?.query !== guestSearchQuery
  const duplicateHint =
    duplicateState?.key === duplicateSearchKey ? duplicateState.guest : null
  const duplicateHintError =
    duplicateState?.key === duplicateSearchKey ? duplicateState.error ?? '' : ''

  const selectedRoomIds = useMemo(
    () => Array.from(new Set([roomId, ...additionalRoomIds].filter(Boolean))),
    [additionalRoomIds, roomId]
  )

  const jumlahMalamPreview = useMemo(() => {
    if (!tanggalCheckIn || !tanggalCheckOut) return 0
    const ci = new Date(`${tanggalCheckIn}T00:00:00+07:00`)
    const co = new Date(`${tanggalCheckOut}T00:00:00+07:00`)
    const diff = hitungJumlahMalam(ci, co)
    return diff > 0 ? diff : 0
  }, [tanggalCheckIn, tanggalCheckOut])

  const dateRangeLabel = useMemo(
    () => formatRentangTanggalWib(tanggalCheckIn, tanggalCheckOut, jumlahMalamPreview),
    [tanggalCheckIn, tanggalCheckOut, jumlahMalamPreview]
  )

  const pricePreviewQuery = useMemo(() => {
    if (
      !showCreateModal ||
      !tanggalCheckIn ||
      !tanggalCheckOut ||
      jumlahMalamPreview < 1 ||
      selectedRoomIds.length === 0
    ) {
      return null
    }

    const query = new URLSearchParams({
      checkIn: tanggalCheckIn,
      checkOut: tanggalCheckOut,
      adults: jumlahDewasa,
      children: jumlahAnak,
      discount: diskonNominal.trim() || '0',
    })
    for (const id of selectedRoomIds) query.append('roomId', id)
    return query.toString()
  }, [
    showCreateModal,
    tanggalCheckIn,
    tanggalCheckOut,
    jumlahMalamPreview,
    selectedRoomIds,
    jumlahDewasa,
    jumlahAnak,
    diskonNominal,
  ])
  const pricePreview =
    pricePreviewState?.query === pricePreviewQuery ? pricePreviewState.preview ?? null : null
  const pricePreviewError =
    pricePreviewState?.query === pricePreviewQuery ? pricePreviewState.error ?? '' : ''
  const pricePreviewLoading = Boolean(pricePreviewQuery && !pricePreview && !pricePreviewError)

  useEffect(() => {
    if (!pricePreviewQuery) return

    let cancelled = false
    void fetch(`/api/reservasi/preview?${pricePreviewQuery}`)
      .then(async (response) => {
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Gagal menghitung tarif reservasi')
        if (!cancelled) {
          setPricePreviewState({ query: pricePreviewQuery, preview: data as ReservationPricePreview })
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setPricePreviewState({
            query: pricePreviewQuery,
            error: error instanceof Error ? error.message : 'Gagal menghitung tarif reservasi',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [pricePreviewQuery])

  async function selectExistingGuest(result: GuestSearchResult) {
    setGuestDetailLoading(true)
    setFormError('')
    try {
      const response = await fetch(`/api/tamu/${result.id}`)
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Gagal memuat data tamu lama')

      const guest = data.guest as Guest
      setSelectedGuest(guest)
      setGuestName(guest.nama)
      setGuestPhone(guest.telepon ?? '')
      setGuestAlamat(guest.alamat ?? '')
      setGuestNationality(guest.kewarganegaraan || 'Indonesia')
      setGuestIdentityType(guest.jenisIdentitas || 'KTP')
      setGuestIdentityNumber(guest.nomorIdentitas ?? '')
      setSaveGuestForNextTime(false)
      setDuplicateState(null)
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal memuat data tamu lama')
    } finally {
      setGuestDetailLoading(false)
    }
  }

  function clearExistingGuest() {
    setSelectedGuest(null)
    setGuestName('')
    setGuestPhone('')
    setGuestAlamat('')
    setGuestNationality('Indonesia')
    setGuestIdentityType('KTP')
    setGuestIdentityNumber('')
    setSaveGuestForNextTime(false)
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormError('')

    if (!selectedGuest && !guestName.trim()) {
      setFormError('Nama tamu wajib diisi.')
      return
    }
    const addressCheck = validateGuestAddress(guestAlamat, { required: true })
    if (!addressCheck.valid) {
      setFormError(addressCheck.error)
      return
    }
    if (jumlahMalamPreview <= 0) {
      setFormError('Tanggal check-out harus setelah tanggal check-in.')
      return
    }
    if (selectedRoomIds.length === 0) {
      setFormError('Pilih setidaknya satu kamar untuk menghitung tarif reservasi.')
      return
    }
    const discountAmount = Number(diskonNominal || 0)
    if (!Number.isSafeInteger(discountAmount) || discountAmount < 0) {
      setFormError('Nominal potongan harus berupa bilangan Rupiah bulat >= 0.')
      return
    }
    if (discountAmount > 0 && (alasanDiskon.trim().length < 3 || alasanDiskon.trim().length > 100)) {
      setFormError('Alasan potongan wajib diisi antara 3–100 karakter.')
      return
    }
    if (pricePreviewLoading || !pricePreview || pricePreviewError) {
      setFormError(pricePreviewError || 'Tunggu sampai estimasi harga selesai dihitung.')
      return
    }
    if (pricePreview.requiresFinancialKey) {
      setFormError('Potongan di atas 20% perlu Kunci Keuangan')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        walkIn: isWalkIn,
        ...(selectedGuest
          ? {
              guestId: selectedGuest.id,
              guestAlamat: addressCheck.value,
            }
          : {
              guestData: {
                nama: guestName.trim(),
                alamat: addressCheck.value,
                telepon: guestPhone.trim() || undefined,
                kewarganegaraan: guestNationality.trim() || 'Indonesia',
                jenisIdentitas: guestIdentityType || undefined,
                nomorIdentitas: guestIdentityNumber.trim() || undefined,
                tamuLangganan: saveGuestForNextTime,
              },
            }),
        roomId: roomId || undefined,
        roomIds: selectedRoomIds,
        tanggalCheckIn,
        tanggalCheckOut,
        jumlahDewasa: Number(jumlahDewasa),
        jumlahAnak: Number(jumlahAnak),
        sumberBooking,
        diskonNominal: discountAmount,
        alasanDiskon: discountAmount > 0 ? alasanDiskon.trim() : undefined,
        catatan: catatan.trim() || undefined,
      }

      const res = await fetch('/api/reservasi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        setFormError(data.error || 'Gagal menyimpan reservasi')
        return
      }

      setShowCreateModal(false)
      showToast(
        isWalkIn
          ? `Walk-in berhasil! Tamu check-in dengan kode ${data.reservation?.kodeBooking || ''}`
          : `Reservasi ${data.reservation?.kodeBooking || ''} berhasil dibuat`
      )
      await fetchAllData()
    } catch {
      setFormError('Gagal menghubungi server')
    } finally {
      setSubmitting(false)
    }
  }

  async function performReservationAction(
    id: string,
    payload: Record<string, unknown>,
    successMsg: string
  ) {
    setActionLoading(true)
    setError('')
    try {
      const res = await fetch(`/api/reservasi/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        if (
          data.code === 'LATE_CHECKOUT_DECISION_REQUIRED' &&
          payload.action === 'CHECK_OUT'
        ) {
          const target = reservations.find((reservation) => reservation.id === id)
          if (target) {
            setCheckOutTarget(target)
            setCheckOutPaymentMethod('TUNAI')
            setCheckOutDecision('CHARGE')
            setCheckOutWaiverReason('')
            setCheckOutModalError('Pilih tindakan biaya late check-out setelah pukul 12:00 WIB.')
            return false
          }
        }
        setError(data.error || 'Gagal memproses aksi reservasi')
        return false
      }
      showToast(successMsg)
      await fetchAllData()
      return true
    } catch {
      setError('Gagal terhubung ke server')
      return false
    } finally {
      setActionLoading(false)
    }
  }

  function requestCheckOut(target: Reservation, closeDetail = false) {
    if (closeDetail) setSelectedBlock(null)
    if (isAfterNoonWib(new Date())) {
      setCheckOutTarget(target)
      setCheckOutPaymentMethod('TUNAI')
      setCheckOutDecision('CHARGE')
      setCheckOutWaiverReason('')
      setCheckOutModalError('')
      return
    }

    const balanceInfo =
      target.folio && target.folio.balance > 0
        ? `\n\nPerhatian: Sisa tagihan folio masih ${formatRupiah(target.folio.balance)}.`
        : ''
    if (
      window.confirm(
        `Proses Check-out untuk ${target.guest?.nama} (Kamar ${
          target.room?.nomor || '-'
        })?${balanceInfo}`
      )
    ) {
      void performReservationAction(
        target.id,
        { action: 'CHECK_OUT' },
        `Check-out berhasil untuk ${target.kodeBooking}`
      )
    }
  }

  async function submitLateCheckOut() {
    if (!checkOutTarget) return
    setCheckOutModalError('')
    if (checkOutDecision === 'WAIVE' && !checkOutWaiverReason.trim()) {
      setCheckOutModalError('Alasan pembebasan biaya wajib diisi.')
      return
    }
    const ok = await performReservationAction(
      checkOutTarget.id,
      {
        action: 'CHECK_OUT',
        lateCheckOutDecision: checkOutDecision,
        paymentMetode: checkOutPaymentMethod,
        alasan: checkOutDecision === 'WAIVE' ? checkOutWaiverReason.trim() : undefined,
      },
      `Check-out berhasil untuk ${checkOutTarget.kodeBooking}`
    )
    if (ok) setCheckOutTarget(null)
  }

  // Tab counts & filtered list
  const tabCounts = useMemo(() => {
    const counts: Record<StatusTab, number> = {
      Semua: reservations.length,
      CONFIRMED: 0,
      CHECKED_IN: 0,
      CHECKED_OUT: 0,
      CANCELLED: 0,
    }
    for (const r of reservations) {
      if (r.status in counts) {
        counts[r.status as Exclude<StatusTab, 'Semua'>] += 1
      }
    }
    return counts
  }, [reservations])

  const filteredReservations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return reservations.filter((r) => {
      if (activeTab !== 'Semua' && r.status !== activeTab) return false
      if (!q) return true
      return (
        r.kodeBooking.toLowerCase().includes(q) ||
        r.guest?.nama?.toLowerCase().includes(q) ||
        (r.room?.nomor && r.room.nomor.toLowerCase().includes(q)) ||
        r.sumberBooking.toLowerCase().includes(q)
      )
    })
  }, [reservations, activeTab, searchQuery])

  // Tape chart 7-day columns
  const tapeDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const dateStr = addDays(tapeStartDate, i)
      const d = new Date(`${dateStr}T00:00:00`)
      return {
        dateStr,
        labelHari: new Intl.DateTimeFormat('id-ID', { weekday: 'short' }).format(d),
        labelTgl: new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short' }).format(d),
      }
    })
  }, [tapeStartDate])

  const activeRoomsList = useMemo(
    () => rooms.filter((r) => r.aktif).sort((a, b) => a.nomor.localeCompare(b.nomor)),
    [rooms]
  )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Reservasi &amp; Front Desk</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Kelola pemesanan kamar, walk-in cepat, check-in/out, dan kalender kamar
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => fetchAllData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Segarkan</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition cursor-pointer"
          >
            <Zap className="w-4 h-4" />
            <span>Walk-in Cepat</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal(false)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Reservasi Baru</span>
          </button>
        </div>
      </div>

      {/* Alerts / Toast */}
      {toast && (
        <div className="flex items-center justify-between gap-2 p-3.5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{toast}</span>
          </div>
          <button type="button" onClick={() => setToast('')} className="text-emerald-600 hover:text-emerald-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 p-3.5 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError('')} className="text-red-500 hover:text-red-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter Tabs, Search, View Toggle */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Status Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {STATUS_TABS.map((tab) => {
              const active = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] ${
                      active ? 'bg-indigo-500 text-white' : 'bg-white text-slate-600'
                    }`}
                  >
                    {tabCounts[tab.key]}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Search & View Toggle */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kode, tamu, kamar..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-slate-100">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Daftar Reservasi</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('tape')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  viewMode === 'tape'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Tape Chart (Kalender Kamar)</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          Memuat data reservasi...
        </div>
      ) : viewMode === 'list' ? (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          {filteredReservations.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <CalendarCheck className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">Belum ada reservasi yang cocok</p>
              <p className="text-xs text-slate-500">
                Ubah filter atau buat reservasi baru / walk-in cepat.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Kode &amp; Sumber</th>
                    <th className="px-4 py-3">Tamu</th>
                    <th className="px-4 py-3">Kamar</th>
                    <th className="px-4 py-3">Jadwal Menginap</th>
                    <th className="px-4 py-3 text-right">
                      {financialUnlocked ? 'Total' : 'Dibayar / Sisa'}
                    </th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredReservations.map((res) => (
                    <tr key={res.id} className="hover:bg-slate-50/80 transition">
                      <td className="px-4 py-3.5 align-top">
                        <div className="font-mono font-semibold text-slate-900 text-xs">
                          {res.kodeBooking}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {getSumberLabel(res.sumberBooking)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-center gap-1.5 font-medium text-slate-900">
                          <span>{res.guest?.nama || '-'}</span>
                          {res.guest?.flagVip && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                              <Sparkles className="w-2.5 h-2.5" />
                              VIP
                            </span>
                          )}
                        </div>
                        {res.guest?.telepon && (
                          <div className="text-xs text-slate-500 mt-0.5">{res.guest.telepon}</div>
                        )}
                        <div
                          className="text-xs text-slate-500 mt-0.5 max-w-[220px] truncate"
                          title={res.guest?.alamat || undefined}
                        >
                          Alamat: {formatGuestAddress(res.guest?.alamat)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        {res.room ? (
                          <div>
                            <span className="font-semibold text-slate-900">
                              Kamar {res.room.nomor}
                            </span>
                            <div className="text-xs text-slate-500">
                              {res.room.roomType?.nama || '-'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs italic text-amber-600">Belum dipilih</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <div className="text-xs text-slate-800 font-medium">
                          {formatTanggalPendek(res.tanggalCheckIn)} &rarr;{' '}
                          {formatTanggalPendek(res.tanggalCheckOut)}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {res.jumlahMalam} malam &middot; {res.jumlahDewasa} dws
                          {res.jumlahAnak > 0 ? `, ${res.jumlahAnak} ank` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-top text-right">
                        {financialUnlocked ? (
                          <>
                            <div className="font-semibold text-slate-900">
                              {formatRupiah(res.totalKeseluruhan)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatRupiah(res.tarifPerMalam)}/mlm
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="text-[11px] text-emerald-700">
                              Dibayar: {formatRupiah(res.folio?.totalPayment ?? 0)}
                            </div>
                            <div className="text-[11px] font-semibold text-indigo-700">
                              Sisa: {formatRupiah(res.folio?.balance ?? 0)}
                            </div>
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium border ${getStatusBadge(
                            res.status
                          )}`}
                        >
                          {getStatusLabel(res.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 align-top text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {(res.status === 'CONFIRMED' || res.status === 'TENTATIVE') && (
                            <>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => {
                                  setCheckInTarget(res)
                                  setCheckInRoomId(res.roomId || '')
                                  setCheckInGuestAlamat(res.guest?.alamat ?? '')
                                  setCheckInModalError('')
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                              >
                                <LogIn className="w-3.5 h-3.5" />
                                <span>Check-in</span>
                              </button>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => {
                                  setCancelTarget(res)
                                  setCancelReason('')
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 transition cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Batal</span>
                              </button>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Tandai reservasi ${res.kodeBooking} sebagai No-Show?`
                                    )
                                  ) {
                                    performReservationAction(
                                      res.id,
                                      { action: 'NO_SHOW' },
                                      `Reservasi ${res.kodeBooking} ditandai No-Show`
                                    )
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 transition cursor-pointer"
                              >
                                <Clock className="w-3.5 h-3.5" />
                                <span>No-Show</span>
                              </button>
                            </>
                          )}

                          {res.status === 'CHECKED_IN' && (
                            <>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => requestCheckOut(res)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-900 text-white transition cursor-pointer"
                              >
                                <LogOut className="w-3.5 h-3.5" />
                                <span>Check-out</span>
                              </button>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => {
                                  setMoveRoomTarget(res)
                                  setMoveNewRoomId('')
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition cursor-pointer"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                <span>Pindah Kamar</span>
                              </button>
                              <button
                                type="button"
                                disabled={actionLoading}
                                onClick={() => {
                                  setExtendTarget(res)
                                  setExtendNewCheckOut(
                                    addDays(normalizeDayKey(res.tanggalCheckOut), 1)
                                  )
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition cursor-pointer"
                              >
                                <Calendar className="w-3.5 h-3.5" />
                                <span>Perpanjang</span>
                              </button>
                              <Link
                                href={res.folio?.id ? `/folio?id=${res.folio.id}` : '/folio'}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Buka Folio</span>
                              </Link>
                            </>
                          )}

                          {res.status !== 'CHECKED_IN' && res.folio?.id && (
                            <Link
                              href={`/folio?id=${res.folio.id}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 transition"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Folio</span>
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Tape Chart View */
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTapeStartDate((prev) => addDays(prev, -7))}
                className="p-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer"
                aria-label="7 hari sebelumnya"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setTapeStartDate(todayStr)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => setTapeStartDate((prev) => addDays(prev, 7))}
                className="p-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 cursor-pointer"
                aria-label="7 hari berikutnya"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-slate-800 ml-2">
                {formatTanggalPendek(tapeDays[0].dateStr)} &ndash;{' '}
                {formatTanggalPendek(tapeDays[6].dateStr)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-indigo-500 inline-block" /> Confirmed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-500 inline-block" /> Checked-In
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-400 inline-block" /> Checked-Out
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-400 inline-block" /> Tentative
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse min-w-[720px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="text-left px-4 py-3 font-semibold text-slate-700 w-44 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                    Kamar
                  </th>
                  {tapeDays.map((day) => (
                    <th
                      key={day.dateStr}
                      className={`px-2 py-2.5 text-center font-semibold border-r border-slate-200 last:border-r-0 ${
                        day.dateStr === todayStr
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'text-slate-600'
                      }`}
                    >
                      <div>{day.labelHari}</div>
                      <div className="text-[11px] font-normal">{day.labelTgl}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {activeRoomsList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-slate-500">
                      Belum ada kamar aktif.
                    </td>
                  </tr>
                ) : (
                  activeRoomsList.map((room) => {
                    const roomReservations = reservations.filter(
                      (r) =>
                        r.roomId === room.id &&
                        ['CONFIRMED', 'TENTATIVE', 'CHECKED_IN', 'CHECKED_OUT'].includes(
                          r.status
                        )
                    )

                    return (
                      <tr key={room.id} className="hover:bg-slate-50/50">
                        <td className="px-4 py-3 sticky left-0 bg-white z-10 border-r border-slate-200">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-slate-900">
                                Kamar {room.nomor}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {room.roomType?.nama || '-'}
                              </div>
                            </div>
                            <span
                              className={`w-2 h-2 rounded-full ${
                                room.status === 'TERISI'
                                  ? 'bg-emerald-500'
                                  : room.status === 'OUT_OF_ORDER' ||
                                      room.status === 'MAINTENANCE'
                                    ? 'bg-red-500'
                                    : 'bg-slate-300'
                              }`}
                              title={room.status}
                            />
                          </div>
                        </td>

                        {tapeDays.map((day) => {
                          const booking = roomReservations.find((r) => {
                            const ci = normalizeDayKey(r.tanggalCheckIn)
                            const co = normalizeDayKey(r.tanggalCheckOut)
                            return ci <= day.dateStr && day.dateStr < co
                          })

                          if (!booking) {
                            return (
                              <td
                                key={day.dateStr}
                                className="p-1.5 border-r border-slate-100 last:border-r-0 text-center"
                              >
                                <button
                                  type="button"
                                  onClick={() => openCreateModal(false, room.id, day.dateStr)}
                                  title={`Buat reservasi Kamar ${room.nomor} (${day.labelTgl})`}
                                  className="w-full h-10 rounded-md border border-dashed border-transparent hover:border-indigo-300 hover:bg-indigo-50/60 text-slate-300 hover:text-indigo-600 transition flex items-center justify-center cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )
                          }

                          const blockColor =
                            booking.status === 'CHECKED_IN'
                              ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                              : booking.status === 'CONFIRMED'
                                ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                : booking.status === 'TENTATIVE'
                                  ? 'bg-amber-400 hover:bg-amber-500 text-slate-900'
                                  : 'bg-slate-400 hover:bg-slate-500 text-white'

                          return (
                            <td
                              key={day.dateStr}
                              className="p-1.5 border-r border-slate-100 last:border-r-0"
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedBlock(booking)}
                                className={`w-full h-10 px-2 rounded-md text-left shadow-xs transition truncate cursor-pointer ${blockColor}`}
                                title={`${booking.guest?.nama} (${booking.kodeBooking})`}
                              >
                                <div className="font-semibold truncate text-[11px] leading-tight">
                                  {booking.guest?.nama || 'Tamu'}
                                </div>
                                <div className="text-[10px] opacity-90 truncate">
                                  {booking.kodeBooking}
                                </div>
                              </button>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Buat Reservasi / Walk-in */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <div className="bg-white w-full h-[100dvh] sm:h-auto sm:max-h-[92vh] sm:rounded-2xl sm:max-w-6xl shadow-xl flex flex-col overflow-hidden">
            <div className="shrink-0 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2.5 min-w-0">
                {isWalkIn ? (
                  <div className="p-2 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                    <Zap className="w-5 h-5" />
                  </div>
                ) : (
                  <div className="p-2 rounded-lg bg-indigo-100 text-indigo-700 shrink-0">
                    <CalendarCheck className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                    {isWalkIn ? 'Walk-in Cepat (Langsung Check-in)' : 'Buat Reservasi Baru'}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
                    {isWalkIn
                      ? 'Tamu langsung masuk kamar dan biaya malam pertama dicatat ke folio'
                      : 'Cek ketersediaan kamar otomatis sesuai tanggal menginap'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Tutup form reservasi"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="flex-1 min-h-0 flex flex-col">
              <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
                {formError && (
                  <div className="flex items-center gap-2 p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4 items-start">
                  {/* Kolom 1: Data Tamu */}
                  <section className="md:col-span-1 lg:col-span-4 min-w-0 space-y-3 rounded-xl border border-slate-200 p-4 bg-white">
                    <h3 className="text-sm font-semibold text-slate-800 border-b border-slate-100 pb-2">
                      1. Data Tamu
                    </h3>
                    <div>
                      <label htmlFor="old-guest-search" className="mb-1 block text-xs font-semibold text-slate-700">
                        Tamu lama (nama / telepon)
                      </label>
                      <input
                        id="old-guest-search"
                        type="search"
                        value={oldGuestSearch}
                        maxLength={100}
                        autoComplete="off"
                        onChange={(event) => setOldGuestSearch(event.target.value)}
                        placeholder="Masukkan minimal 3 karakter"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <p className="mt-1 text-[11px] text-slate-500">
                        Pencarian hanya menampilkan tamu langganan; nomor telepon disamarkan.
                      </p>
                      {oldGuestSearchLoading && (
                        <p className="mt-2 text-xs text-slate-500" aria-live="polite">Mencari tamu lama...</p>
                      )}
                      {oldGuestSearchError && (
                        <p className="mt-2 text-xs text-red-700" role="status">{oldGuestSearchError}</p>
                      )}
                      {oldGuestSearchResults.length > 0 && (
                        <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                          {oldGuestSearchResults.map((result) => (
                            <li key={result.id}>
                              <button
                                type="button"
                                disabled={guestDetailLoading}
                                onClick={() => void selectExistingGuest(result)}
                                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-indigo-50 disabled:opacity-50"
                              >
                                <span className="font-medium text-slate-800 truncate">{result.nama}</span>
                                <span className="text-slate-600 shrink-0">{result.telepon ?? 'Tanpa telp'}</span>
                                <span className="text-slate-500 shrink-0">
                                  {result.lastStay ? formatTanggalPendek(result.lastStay) : 'Baru'}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {guestSearchQuery.length >= 3 &&
                        !oldGuestSearchLoading &&
                        !oldGuestSearchError &&
                        oldGuestSearchResults.length === 0 && (
                          <p className="mt-2 text-xs text-slate-500">Tidak ada tamu langganan yang cocok.</p>
                        )}
                    </div>

                    {selectedGuest && (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                        <span className="truncate">Tamu lama dipilih: <strong>{selectedGuest.nama}</strong></span>
                        <button
                          type="button"
                          onClick={clearExistingGuest}
                          className="font-medium underline shrink-0"
                        >
                          Input tamu baru
                        </button>
                      </div>
                    )}

                    {!selectedGuest && duplicateHint && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                        <span>Tamu serupa: <strong>{duplicateHint.nama}</strong> · {duplicateHint.telepon}</span>
                        <button
                          type="button"
                          onClick={() => void selectExistingGuest(duplicateHint)}
                          className="shrink-0 font-semibold underline"
                        >
                          Gunakan
                        </button>
                      </div>
                    )}
                    {!selectedGuest && duplicateHintError && (
                      <p className="text-xs text-amber-800" role="status">{duplicateHintError}</p>
                    )}

                    <div>
                      <label htmlFor="guest-name" className="mb-1 block text-xs font-semibold text-slate-700">
                        Nama tamu <span className="text-red-500">*</span>
                      </label>
                      <input
                        id="guest-name"
                        type="text"
                        required
                        value={guestName}
                        readOnly={Boolean(selectedGuest)}
                        onChange={(event) => setGuestName(event.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 read-only:bg-slate-50"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label htmlFor="guest-address" className="text-xs font-semibold text-slate-700">
                          Alamat <span className="text-red-500">*</span>
                        </label>
                        <span className="text-[11px] text-slate-400">
                          {guestAlamat.length}/{MAX_GUEST_ADDRESS_LENGTH}
                        </span>
                      </div>
                      <input
                        id="guest-address"
                        type="text"
                        required
                        maxLength={MAX_GUEST_ADDRESS_LENGTH}
                        value={guestAlamat}
                        onChange={(event) => setGuestAlamat(event.target.value.replace(/[\r\n]+/g, ' '))}
                        placeholder="Alamat satu baris"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="guest-phone" className="mb-1 block text-xs font-semibold text-slate-700">
                          Telepon
                        </label>
                        <input
                          id="guest-phone"
                          type="tel"
                          value={guestPhone}
                          readOnly={Boolean(selectedGuest)}
                          onChange={(event) => setGuestPhone(event.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 read-only:bg-slate-50"
                        />
                      </div>
                      <div>
                        <label htmlFor="guest-nationality" className="mb-1 block text-xs font-semibold text-slate-700">
                          Kewarganegaraan
                        </label>
                        <input
                          id="guest-nationality"
                          type="text"
                          required
                          value={guestNationality}
                          readOnly={Boolean(selectedGuest)}
                          onChange={(event) => setGuestNationality(event.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 read-only:bg-slate-50"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-5">
                        <label htmlFor="guest-identity-type" className="mb-1 block text-xs font-semibold text-slate-700">
                          Jenis identitas
                        </label>
                        <select
                          id="guest-identity-type"
                          value={guestIdentityType}
                          disabled={Boolean(selectedGuest)}
                          onChange={(event) => setGuestIdentityType(event.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm disabled:bg-slate-50"
                        >
                          <option value="KTP">KTP</option>
                          <option value="PASPOR">Paspor</option>
                          <option value="SIM">SIM</option>
                        </select>
                      </div>
                      <div className="sm:col-span-7">
                        <label htmlFor="guest-identity-number" className="mb-1 block text-xs font-semibold text-slate-700">
                          Nomor identitas
                        </label>
                        <input
                          id="guest-identity-number"
                          type="password"
                          autoComplete="off"
                          value={guestIdentityNumber}
                          readOnly={Boolean(selectedGuest)}
                          onChange={(event) => setGuestIdentityNumber(event.target.value)}
                          placeholder={selectedGuest ? 'Sudah tercatat (tersamarkan)' : ''}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 read-only:bg-slate-50"
                        />
                      </div>
                    </div>

                    {!selectedGuest && (
                      <div className="rounded-lg bg-slate-50 p-3">
                        <label className="flex items-start gap-2 text-xs sm:text-sm font-medium text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={saveGuestForNextTime}
                            onChange={(event) => setSaveGuestForNextTime(event.target.checked)}
                            className="mt-0.5 shrink-0"
                          />
                          <span>Simpan data tamu untuk check-in berikutnya (tamu langganan)</span>
                        </label>
                        <p className="ml-6 mt-1 text-[11px] text-slate-600">
                          Tanyakan persetujuan tamu. Jika tidak dicentang, data tetap tercatat di buku tamu kunjungan ini, tetapi tidak muncul di pencarian tamu lama.
                        </p>
                      </div>
                    )}

                    {selectedGuest?.flagBlacklist && (
                      <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                        Peringatan: Tamu ini memiliki status <strong>BLACKLIST</strong>.
                      </div>
                    )}
                  </section>

                  {/* Kolom 2: Menginap & Kamar */}
                  <section className="md:col-span-1 lg:col-span-4 min-w-0 space-y-3 rounded-xl border border-slate-200 p-4 bg-white">
                    <h3 className="text-sm font-semibold text-slate-800 border-b border-slate-100 pb-2">
                      2. Tanggal &amp; Kamar
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-5">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Check-In <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          required
                          value={tanggalCheckIn}
                          onChange={(e) => {
                            const nextCheckIn = e.target.value
                            setTanggalCheckIn(nextCheckIn)
                            if (!nextCheckIn || !tanggalCheckOut || tanggalCheckOut <= nextCheckIn) {
                              setAvailableRooms([])
                              setCheckingAvailability(false)
                            } else {
                              setCheckingAvailability(true)
                            }
                          }}
                          className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Check-Out <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          required
                          value={tanggalCheckOut}
                          onChange={(e) => {
                            const nextCheckOut = e.target.value
                            setTanggalCheckOut(nextCheckOut)
                            if (!tanggalCheckIn || !nextCheckOut || nextCheckOut <= tanggalCheckIn) {
                              setAvailableRooms([])
                              setCheckingAvailability(false)
                            } else {
                              setCheckingAvailability(true)
                            }
                          }}
                          className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <div className="px-2 py-2 bg-slate-100 rounded-lg text-xs font-semibold text-slate-800 text-center whitespace-nowrap">
                          {jumlahMalamPreview} Mlm
                        </div>
                      </div>
                      {dateRangeLabel && (
                        <p className="sm:col-span-12 -mt-0.5 text-xs text-slate-600">
                          {dateRangeLabel}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Pilih Kamar <span className="text-red-500">*</span>
                        {checkingAvailability && (
                          <span className="ml-1.5 text-indigo-600 font-normal">
                            (Mengecek...)
                          </span>
                        )}
                      </label>
                      <select
                        required
                        value={roomId}
                        onChange={(e) => setRoomId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                      >
                        <option value="">
                          {isWalkIn ? '-- Pilih Kamar Tersedia --' : '-- Pilih Kamar --'}
                        </option>
                        {availableRooms.map((rm) => (
                          <option key={rm.id} value={rm.id}>
                            Kamar {rm.nomor} &ndash; {rm.roomType?.nama || 'Standar'}
                            {rm.lantai ? ` (Lt. ${rm.lantai})` : ''}
                          </option>
                        ))}
                      </select>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {availableRooms.length} kamar tersedia. Pilih beberapa kamar untuk satu
                        kunjungan bila diperlukan.
                      </p>
                      {availableRooms.some((room) => room.id !== roomId) && (
                        <fieldset className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-slate-200 p-2">
                          <legend className="px-1 text-[11px] font-medium text-slate-600">
                            Kamar tambahan
                          </legend>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {availableRooms
                              .filter((room) => room.id !== roomId)
                              .map((room) => (
                                <label
                                  key={room.id}
                                  className="flex items-center gap-2 rounded px-1.5 py-1 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={additionalRoomIds.includes(room.id)}
                                    onChange={(event) =>
                                      setAdditionalRoomIds((current) =>
                                        event.target.checked
                                          ? [...current, room.id]
                                          : current.filter((id) => id !== room.id)
                                      )
                                    }
                                    className="rounded border-slate-300 text-indigo-600 shrink-0"
                                  />
                                  <span className="truncate">
                                    Kmr {room.nomor} · {room.roomType?.nama || 'Standar'}
                                  </span>
                                </label>
                              ))}
                          </div>
                        </fieldset>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5">
                      <div className="col-span-2 sm:col-span-6">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Sumber Booking
                        </label>
                        <select
                          value={sumberBooking}
                          onChange={(e) => setSumberBooking(e.target.value)}
                          className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                        >
                          {SUMBER_BOOKING_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-1 sm:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Dewasa</label>
                        <input
                          type="number"
                          min="1"
                          value={jumlahDewasa}
                          onChange={(e) => setJumlahDewasa(e.target.value)}
                          className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="col-span-1 sm:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Anak</label>
                        <input
                          type="number"
                          min="0"
                          value={jumlahAnak}
                          onChange={(e) => setJumlahAnak(e.target.value)}
                          className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan Reservasi
                      </label>
                      <textarea
                        rows={2}
                        value={catatan}
                        onChange={(e) => setCatatan(e.target.value)}
                        placeholder="Permintaan khusus tamu..."
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </section>

                  {/* Kolom 3: Potongan & Rincian Harga */}
                  <section className="md:col-span-2 lg:col-span-4 min-w-0 space-y-3 rounded-xl border border-slate-200 p-4 bg-slate-50/70 lg:sticky lg:top-0">
                    <h3 className="text-sm font-semibold text-slate-800 border-b border-slate-200 pb-2">
                      3. Potongan &amp; Rincian Harga
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Potongan harga (opsional) · Rp
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={diskonNominal}
                          onChange={(e) => setDiskonNominal(e.target.value)}
                          placeholder="0"
                          className="w-full px-3 py-2 text-sm border border-slate-300 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Alasan potongan {Number(diskonNominal) > 0 && <span className="text-red-500">*</span>}
                        </label>
                        <input
                          type="text"
                          required={Number(diskonNominal) > 0}
                          minLength={3}
                          maxLength={100}
                          value={alasanDiskon}
                          onChange={(e) => setAlasanDiskon(e.target.value)}
                          placeholder="3–100 karakter"
                          className="w-full px-3 py-2 text-sm border border-slate-300 bg-white rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    </div>

                    {/* Server-calculated price preview */}
                    <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5" aria-live="polite">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Rincian harga menginap
                      </h4>
                      {pricePreviewLoading && (
                        <p className="text-xs text-slate-500">Menghitung tarif...</p>
                      )}
                      {pricePreviewError && (
                        <p className="text-sm text-red-700">{pricePreviewError}</p>
                      )}
                      {!pricePreviewLoading && !pricePreviewError && selectedRoomIds.length === 0 && (
                        <p className="text-xs text-slate-500">Pilih kamar untuk melihat estimasi harga.</p>
                      )}
                      {pricePreview && (
                        <>
                          <div className="divide-y divide-slate-200">
                            {pricePreview.rooms.map((item) => (
                              <div key={item.roomId} className="py-1.5 text-sm">
                                <div className="font-medium text-slate-800">
                                  Kamar {item.roomNumber} · {item.roomTypeName}
                                </div>
                                <div className="flex justify-between gap-3 text-xs text-slate-600">
                                  <span>Tarif {formatRupiah(item.ratePerNight)} × {item.nights} malam</span>
                                  <span>{formatRupiah(item.subtotal)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                          <dl className="space-y-1 border-t border-slate-200 pt-2 text-sm">
                            <div className="flex justify-between gap-3">
                              <dt className="text-slate-600">Subtotal</dt>
                              <dd>{formatRupiah(pricePreview.subtotal)}</dd>
                            </div>
                            <div className="flex justify-between gap-3 text-rose-700">
                              <dt>Potongan harga</dt>
                              <dd>-{formatRupiah(pricePreview.discount)}</dd>
                            </div>
                            <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 font-bold text-indigo-700">
                              <dt>TOTAL AKHIR</dt>
                              <dd>{formatRupiah(pricePreview.total)}</dd>
                            </div>
                          </dl>
                          {pricePreview.requiresFinancialKey && (
                            <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                              Potongan di atas 20% perlu Kunci Keuangan
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </section>
                </div>
              </div>

              {/* Sticky Footer Action Bar */}
              <div className="shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 px-4 sm:px-6 py-3 border-t border-slate-200 bg-slate-50">
                <div className="flex items-center justify-between sm:justify-start gap-3 text-sm">
                  <span className="text-xs text-slate-500">
                    {selectedRoomIds.length} kamar · {jumlahMalamPreview} malam
                  </span>
                  {pricePreview ? (
                    <span className="font-bold text-indigo-700">
                      Total: {formatRupiah(pricePreview.total)}
                    </span>
                  ) : pricePreviewLoading ? (
                    <span className="text-xs text-slate-500">Menghitung tarif...</span>
                  ) : null}
                </div>
                <div className="flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    className="flex-1 sm:flex-none px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      pricePreviewLoading ||
                      Boolean(pricePreviewError) ||
                      !pricePreview ||
                      pricePreview.requiresFinancialKey
                    }
                    className={`flex-1 sm:flex-none px-5 py-2 text-sm font-medium text-white rounded-lg shadow-xs transition cursor-pointer ${
                      isWalkIn
                        ? 'bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400'
                        : 'bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400'
                    }`}
                  >
                    {submitting
                      ? 'Menyimpan...'
                      : isWalkIn
                        ? 'Simpan & Check-in Sekarang'
                        : 'Simpan Reservasi'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Check-In */}
      {checkInTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Proses Check-In</h3>
            <p className="text-sm text-slate-600">
              Tamu: <strong>{checkInTarget.guest?.nama}</strong> ({checkInTarget.kodeBooking})
            </p>
            {checkInModalError && (
              <div className="flex items-center gap-2 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{checkInModalError}</span>
              </div>
            )}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Alamat Tamu <span className="text-red-500">*</span>
                </label>
                <span className="text-[11px] text-slate-400">
                  {checkInGuestAlamat.length}/{MAX_GUEST_ADDRESS_LENGTH}
                </span>
              </div>
              <input
                type="text"
                required
                maxLength={MAX_GUEST_ADDRESS_LENGTH}
                value={checkInGuestAlamat}
                onChange={(e) => {
                  setCheckInGuestAlamat(e.target.value.replace(/[\r\n]+/g, ' '))
                  if (checkInModalError) setCheckInModalError('')
                }}
                placeholder="Wajib diisi saat check-in (maks. 200 karakter)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pilih / Konfirmasi Kamar <span className="text-red-500">*</span>
              </label>
              <select
                value={checkInRoomId}
                onChange={(e) => setCheckInRoomId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Pilih Kamar --</option>
                {rooms
                  .filter(
                    (r) =>
                      r.aktif &&
                      (r.status === 'TERSEDIA' || r.id === checkInTarget.roomId) &&
                      r.status !== 'OUT_OF_ORDER'
                  )
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      Kamar {r.nomor} &ndash; {r.roomType?.nama || ''} ({r.status})
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCheckInTarget(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!checkInRoomId || actionLoading}
                onClick={async () => {
                  const addressCheck = validateGuestAddress(checkInGuestAlamat, {
                    required: true,
                  })
                  if (!addressCheck.valid) {
                    setCheckInModalError(addressCheck.error)
                    return
                  }
                  const ok = await performReservationAction(
                    checkInTarget.id,
                    {
                      action: 'CHECK_IN',
                      roomId: checkInRoomId,
                      guestAlamat: addressCheck.value,
                    },
                    `Check-in berhasil untuk ${checkInTarget.kodeBooking}`
                  )
                  if (ok) setCheckInTarget(null)
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 rounded-lg cursor-pointer"
              >
                {actionLoading ? 'Memproses...' : 'Konfirmasi Check-In'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Pindah Kamar */}
      {moveRoomTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Pindah Kamar</h3>
            <p className="text-sm text-slate-600">
              Tamu: <strong>{moveRoomTarget.guest?.nama}</strong> &middot; Kamar saat ini:{' '}
              <strong>{moveRoomTarget.room?.nomor || '-'}</strong>
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Kamar Tujuan <span className="text-red-500">*</span>
              </label>
              <select
                value={moveNewRoomId}
                onChange={(e) => setMoveNewRoomId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">-- Pilih Kamar Tujuan --</option>
                {rooms
                  .filter(
                    (r) =>
                      r.aktif &&
                      r.id !== moveRoomTarget.roomId &&
                      r.status === 'TERSEDIA'
                  )
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      Kamar {r.nomor} &ndash; {r.roomType?.nama || ''}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMoveRoomTarget(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!moveNewRoomId || actionLoading}
                onClick={async () => {
                  const ok = await performReservationAction(
                    moveRoomTarget.id,
                    { action: 'MOVE_ROOM', newRoomId: moveNewRoomId },
                    `Pindah kamar berhasil untuk ${moveRoomTarget.kodeBooking}`
                  )
                  if (ok) setMoveRoomTarget(null)
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 rounded-lg cursor-pointer"
              >
                {actionLoading ? 'Memproses...' : 'Pindahkan Kamar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Perpanjang Menginap */}
      {extendTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Perpanjang Masa Menginap</h3>
            <p className="text-sm text-slate-600">
              Tamu: <strong>{extendTarget.guest?.nama}</strong> &middot; Check-out saat ini:{' '}
              <strong>{formatTanggal(extendTarget.tanggalCheckOut)}</strong>
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Check-Out Baru <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={extendNewCheckOut}
                onChange={(e) => setExtendNewCheckOut(e.target.value)}
                min={addDays(normalizeDayKey(extendTarget.tanggalCheckIn), 1)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!extendNewCheckOut || actionLoading}
                onClick={async () => {
                  const ok = await performReservationAction(
                    extendTarget.id,
                    { action: 'EXTEND', tanggalCheckOut: extendNewCheckOut },
                    `Masa menginap ${extendTarget.kodeBooking} berhasil diperpanjang`
                  )
                  if (ok) setExtendTarget(null)
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 rounded-lg cursor-pointer"
              >
                {actionLoading ? 'Memproses...' : 'Simpan Perpanjangan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Batalkan Reservasi */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Batalkan Reservasi</h3>
            <p className="text-sm text-slate-600">
              Anda yakin ingin membatalkan reservasi{' '}
              <strong>{cancelTarget.kodeBooking}</strong> atas nama{' '}
              <strong>{cancelTarget.guest?.nama}</strong>?
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Alasan Pembatalan
              </label>
              <textarea
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Contoh: Tamu membatalkan via telepon"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="px-4 py-2 text-sm border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={async () => {
                  const ok = await performReservationAction(
                    cancelTarget.id,
                    { action: 'CANCEL', alasanBatal: cancelReason.trim() || undefined },
                    `Reservasi ${cancelTarget.kodeBooking} dibatalkan`
                  )
                  if (ok) setCancelTarget(null)
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 disabled:bg-red-400 rounded-lg cursor-pointer"
              >
                {actionLoading ? 'Memproses...' : 'Ya, Batalkan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {checkOutTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="late-checkout-title"
            className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <header>
              <h2 id="late-checkout-title" className="text-lg font-bold text-slate-900">
                Late check-out · Kamar {checkOutTarget.room?.nomor ?? '-'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Check-out setelah pukul 12:00 WIB dikenakan biaya satu kali sebesar 10% tarif
                kamar ({formatRupiah(Math.round(checkOutTarget.tarifPerMalam * 10 / 100))}).
              </p>
            </header>

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-slate-800">
                Tindakan biaya late check-out
              </legend>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="radio"
                  name="late-checkout-decision"
                  checked={checkOutDecision === 'CHARGE'}
                  onChange={() => setCheckOutDecision('CHARGE')}
                />
                Catat biaya dan pembayaran
              </label>
              {financialUnlocked ? (
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="late-checkout-decision"
                    checked={checkOutDecision === 'WAIVE'}
                    onChange={() => setCheckOutDecision('WAIVE')}
                  />
                  Bebaskan biaya (memerlukan alasan)
                </label>
              ) : (
                <p className="text-xs text-slate-500">
                  Pembebasan biaya tersedia setelah Kunci Keuangan dibuka.
                </p>
              )}
            </fieldset>

            {checkOutDecision === 'CHARGE' ? (
              <label className="block space-y-1 text-sm font-medium text-slate-700">
                Metode pembayaran
                <select
                  value={checkOutPaymentMethod}
                  onChange={(event) => setCheckOutPaymentMethod(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  {['TUNAI', 'TRANSFER', 'QRIS', 'KARTU_KREDIT', 'KARTU_DEBIT'].map((method) => (
                    <option key={method} value={method}>
                      {method.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block space-y-1 text-sm font-medium text-slate-700">
                Alasan pembebasan
                <textarea
                  value={checkOutWaiverReason}
                  onChange={(event) => setCheckOutWaiverReason(event.target.value)}
                  rows={3}
                  maxLength={500}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  required
                />
              </label>
            )}

            {checkOutModalError && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                {checkOutModalError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCheckOutTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => void submitLateCheckOut()}
                className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-50"
              >
                {actionLoading ? 'Memproses...' : 'Selesaikan Check-out'}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Modal: Detail Booking Block from Tape Chart */}
      {selectedBlock && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <span
                  className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium border ${getStatusBadge(
                    selectedBlock.status
                  )}`}
                >
                  {getStatusLabel(selectedBlock.status)}
                </span>
                <h3 className="text-lg font-bold text-slate-900 mt-1">
                  {selectedBlock.guest?.nama}
                </h3>
                <p className="text-xs font-mono text-slate-500">{selectedBlock.kodeBooking}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBlock(null)}
                className="p-1 rounded hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 text-sm space-y-1.5">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 shrink-0">Alamat</span>
                <span className="text-right">{formatGuestAddress(selectedBlock.guest?.alamat)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Kamar</span>
                <span className="font-semibold">
                  Kamar {selectedBlock.room?.nomor || '-'} ({selectedBlock.room?.roomType?.nama})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Check-In</span>
                <span>{formatTanggalPendek(selectedBlock.tanggalCheckIn)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Check-Out</span>
                <span>{formatTanggalPendek(selectedBlock.tanggalCheckOut)}</span>
              </div>
              {financialUnlocked ? (
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Tagihan</span>
                  <span className="font-semibold text-indigo-700">
                    {formatRupiah(selectedBlock.totalKeseluruhan)}
                  </span>
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Dibayar</span>
                    <span>{formatRupiah(selectedBlock.folio?.totalPayment ?? 0)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Sisa tagihan</span>
                    <span>{formatRupiah(selectedBlock.folio?.balance ?? 0)}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {selectedBlock.folio?.id && (
                <Link
                  href={`/folio?id=${selectedBlock.folio.id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg border border-indigo-200"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Folio</span>
                </Link>
              )}
              {(selectedBlock.status === 'CONFIRMED' || selectedBlock.status === 'TENTATIVE') && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedBlock
                    setSelectedBlock(null)
                    setCheckInTarget(target)
                    setCheckInRoomId(target.roomId || '')
                    setCheckInGuestAlamat(target.guest?.alamat ?? '')
                    setCheckInModalError('')
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 rounded-lg cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Check-In</span>
                </button>
              )}
              {selectedBlock.status === 'CHECKED_IN' && (
                <button
                  type="button"
                  onClick={() => requestCheckOut(selectedBlock, true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 text-white hover:bg-slate-900 rounded-lg cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Check-Out</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
