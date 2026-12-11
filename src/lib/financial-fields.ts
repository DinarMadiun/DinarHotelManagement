type RecordValue = Record<string, unknown>

const SAFE_PROPERTY_FIELDS = [
  'nama',
  'alamat',
  'telepon',
  'jamCheckIn',
  'jamCheckOut',
  'lateCheckOutPct',
] as const

const SAFE_RECEIPT_PROPERTY_FIELDS = [
  ...SAFE_PROPERTY_FIELDS,
  'namaPenandatangan',
] as const

const IDENTITY_FIELDS = new Set([
  'nomoridentitas',
  'identitynumber',
  'passportnumber',
  'passportno',
  'nik',
  'idnumber',
])

const WAIVER_AND_VOID_FIELDS = new Set([
  'latecheckoutwaivedfee',
  'latecheckoutwaivedreason',
  'latecheckoutwaivedat',
  'latecheckoutwaivedbyid',
  'latecheckoutwaivedby',
  'waivedamount',
  'waivedreason',
  'waivedfee',
  'waiverreason',
  'waivedat',
  'waivedby',
  'alasanvoid',
  'voidreason',
  'voidat',
])

const ROOM_FINANCIAL_FIELDS = new Set([
  'tarifdasar',
  'tariflebih2tamu',
  'tarifpermalam',
  'tarif',
  'tariffs',
  'roomtypetariffs',
  'rateplans',
  'rateplan',
  'harga',
  'price',
  'pricepernight',
])

const GUEST_FINANCIAL_FIELDS = new Set([
  'tarifdasar',
  'tarifpermalam',
  'totaltarif',
  'totalpajak',
  'totalservicecharge',
  'totalkeseluruhan',
  'totalcharge',
  'totalpayment',
  'totalpendapatan',
  'pendapatankamar',
  'pendapatanlain',
  'totalbiaya',
  'biayaoperasional',
  'biayaalokasi',
  'komisiota',
  'lababersihoperasional',
  'gop',
  'balance',
  'nominal',
  'pajak',
  'servicecharge',
  'uangmasuk',
  'uangkeluar',
  'posisikas',
  'kasdiharapkan',
  'kasfisikhitung',
  'selisihkas',
  'labaoperasional',
  'labakas',
  'revpar',
  'adr',
  'realisasi',
  'alokasi',
  'saldo',
  'folio',
  'charges',
  'payments',
])

function canonicalFieldName(value: string): string {
  return value.toLowerCase().replace(/[_-]/g, '')
}

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
}

function requireRecord(value: unknown, label: string): RecordValue {
  if (!isRecord(value)) {
    throw new TypeError(`${label} must be an object.`)
  }
  return value
}

function pick(value: unknown, fields: readonly string[], label: string): RecordValue {
  const record = requireRecord(value, label)
  const result: RecordValue = {}
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(record, field)) {
      result[field] = record[field]
    }
  }
  return result
}

function stripRecursively(value: unknown, keys: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripRecursively(item, keys))
  }
  if (!isRecord(value)) return value

  const result: RecordValue = {}
  for (const [key, nestedValue] of Object.entries(value)) {
    if (!keys.has(canonicalFieldName(key))) {
      result[key] = stripRecursively(nestedValue, keys)
    }
  }
  return result
}

function stripIdentity(value: unknown): unknown {
  return stripRecursively(value, IDENTITY_FIELDS)
}

function stripLockedStayData(value: unknown): unknown {
  return stripIdentity(stripRecursively(value, WAIVER_AND_VOID_FIELDS))
}

export function projectPropertyResponse<T extends RecordValue>(
  response: { property: T; taxConfig?: unknown; taxHistory?: unknown },
  unlocked: boolean
): RecordValue {
  if (unlocked) {
    return stripIdentity(response) as RecordValue
  }
  return {
    property: pick(response.property, SAFE_PROPERTY_FIELDS, 'property'),
  }
}

export function projectBlindDailyClose(value: { id: string }): { id: string; status: 'CLOSED' } {
  if (!value || typeof value.id !== 'string' || value.id.length === 0) {
    throw new TypeError('A closed DailyClose id is required.')
  }
  return { id: value.id, status: 'CLOSED' }
}

export function projectDailyCloseResponse<T extends RecordValue & { id: string }>(
  dailyClose: T,
  unlocked: boolean
): RecordValue {
  if (unlocked) return stripIdentity(dailyClose) as RecordValue
  return projectBlindDailyClose(dailyClose)
}

const OPERATIONAL_COUNTS = ['kamarTersedia', 'kamarTerjual'] as const

export function projectReportResponse<T extends RecordValue>(
  response: T,
  unlocked: boolean
): RecordValue {
  if (unlocked) return stripIdentity(response) as RecordValue
  const dailyFlash = requireRecord(response.dailyFlash, 'dailyFlash')
  return {
    tanggal: response.tanggal,
    dailyFlash: pick(
      dailyFlash,
      ['tanggal', ...OPERATIONAL_COUNTS, 'uangMasukByMethod'],
      'dailyFlash'
    ),
  }
}

export function projectDayCloseResponse<T extends RecordValue>(
  response: T,
  unlocked: boolean
): RecordValue {
  if (unlocked) return stripIdentity(response) as RecordValue
  const preview = requireRecord(response.preview, 'preview')
  const dailyClose = preview.dailyClose
  return {
    tanggal: response.tanggal,
    preview: {
      ...pick(
        preview,
        ['tanggal', 'status', ...OPERATIONAL_COUNTS, 'uangMasukByMethod'],
        'preview'
      ),
      ...(dailyClose
        ? { dailyClose: projectBlindDailyClose(dailyClose as { id: string }) }
        : { dailyClose: null }),
    },
  }
}

export function projectFolioResponse<T>(response: T, unlocked: boolean): T {
  return (unlocked ? stripIdentity(response) : stripLockedStayData(response)) as T
}

export function projectReservationResponse<T>(response: T, unlocked: boolean): T {
  return (unlocked ? stripIdentity(response) : stripLockedStayData(response)) as T
}

export function projectRoomResponse<T>(response: T, unlocked: boolean): T {
  return (
    unlocked
      ? stripIdentity(response)
      : stripIdentity(stripRecursively(response, ROOM_FINANCIAL_FIELDS))
  ) as T
}

/**
 * Data Tamu responses (/api/tamu, /api/tamu/[id]) intentionally keep the guest's
 * decrypted identity number visible to signed-in staff (client request 2026-12-10).
 * Financial stay fields are still removed while the financial key is locked.
 * Every other projection keeps stripping identity fields.
 */
export function projectGuestResponse<T>(response: T, unlocked: boolean): T {
  return (
    unlocked ? response : stripRecursively(response, GUEST_FINANCIAL_FIELDS)
  ) as T
}

export function projectExpenseResponse<T>(response: T, unlocked: boolean): T | null {
  return unlocked ? (stripIdentity(response) as T) : null
}

export function projectExpenseCategoryOptions(
  categories: Array<{ id: string; nama: string }>
): Array<{ id: string; nama: string }> {
  return categories.map(({ id, nama }) => ({ id, nama }))
}

export function projectExpenseAcknowledgement(
  value: { id: string; status: string }
): { id: string; status: string } {
  if (
    !value ||
    typeof value.id !== 'string' ||
    typeof value.status !== 'string' ||
    value.id.length === 0 ||
    value.status.length === 0
  ) {
    throw new TypeError('An expense id and status are required.')
  }
  return { id: value.id, status: value.status }
}

function projectReceiptFolio(value: unknown): RecordValue | null {
  if (value === null || value === undefined) return null
  const folio = requireRecord(value, 'receipt folio')
  const charges = Array.isArray(folio.charges)
    ? folio.charges.map((charge) =>
        pick(
          charge,
          ['id', 'tanggal', 'kategori', 'deskripsi', 'nominal', 'pajak', 'serviceCharge', 'total'],
          'receipt charge'
        )
      )
    : []
  const payments = Array.isArray(folio.payments)
    ? folio.payments.map((payment) =>
        pick(payment, ['id', 'tanggal', 'metode', 'nominal'], 'receipt payment')
      )
    : []
  return {
    ...pick(folio, ['id', 'nomorFolio', 'totalCharge', 'totalPayment', 'balance'], 'receipt folio'),
    charges,
    payments,
  }
}

export function projectVisitReceipt(value: unknown): RecordValue {
  const receipt = requireRecord(value, 'visit receipt')
  const property = pick(receipt.property, SAFE_RECEIPT_PROPERTY_FIELDS, 'receipt property')
  const guest = pick(
    receipt.guest,
    ['id', 'nama', 'telepon', 'email', 'kewarganegaraan', 'kotaAsal', 'alamat'],
    'receipt guest'
  )
  const kunjungan = pick(
    receipt.kunjungan,
    ['id', 'nomorBukuTamu', 'createdAt', 'catatan'],
    'receipt visit'
  )
  const reservations = Array.isArray(receipt.reservations)
    ? receipt.reservations.map((item) => {
        const reservation = requireRecord(item, 'receipt reservation')
        const room = reservation.room
        const safeRoom =
          room && isRecord(room)
            ? {
                ...pick(room, ['nomor'], 'receipt room'),
                ...(room.roomType && isRecord(room.roomType)
                  ? { roomType: pick(room.roomType, ['nama'], 'receipt room type') }
                  : {}),
              }
            : null
        return {
          ...pick(
            reservation,
            [
              'id',
              'kodeBooking',
              'tanggalCheckIn',
              'tanggalCheckOut',
              'jumlahMalam',
              'jumlahDewasa',
              'jumlahAnak',
              'status',
              'actualCheckIn',
              'actualCheckOut',
              'tarifPerMalam',
              'totalTarif',
              'totalPajak',
              'totalServiceCharge',
              'totalKeseluruhan',
              'diskonNominal',
              'lateCheckOut',
              'biayaTambahan',
            ],
            'receipt reservation'
          ),
          room: safeRoom,
          folio: projectReceiptFolio(reservation.folio),
        }
      })
    : []

  return { property, guest, kunjungan, reservations }
}
