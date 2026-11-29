// Read-only room inventory reconciliation logic for Hotel Din.Ar (R2, Brief v3)
// Never inserts, updates, or deletes rooms; candidate 21-room list remains UNCONFIRMED.

export type DinarRoomTypeName = 'Ekonomi' | 'Standar' | 'VIP'

export interface CandidateRoomSpec {
  nomor: string
  expectedType: DinarRoomTypeName
}

export interface ExistingRoomSnapshot {
  nomor: string
  roomTypeName: string
  status: string
  aktif: boolean
  totalReservations: number
  activeReservations: number
}

export interface RoomTypeMismatchItem {
  nomor: string
  expectedType: DinarRoomTypeName
  actualType: string
  totalReservations: number
  activeReservations: number
}

export interface RoomReconciliationReport {
  matches: ExistingRoomSnapshot[]
  typeMismatches: RoomTypeMismatchItem[]
  missing: CandidateRoomSpec[]
  extras: ExistingRoomSnapshot[]
  roomsWithReservations: ExistingRoomSnapshot[]
}

// Brief v3 corrected mapping cross-checked against paper receipt & 4 Excel rows (UNCONFIRMED):
// VIP: 01-10; Ekonomi: 11, 12A, 12, 14-17 (no room 13); Standar: 18-21
export const DINAR_CANDIDATE_ROOMS: readonly CandidateRoomSpec[] = [
  { nomor: '01', expectedType: 'VIP' },
  { nomor: '02', expectedType: 'VIP' },
  { nomor: '03', expectedType: 'VIP' },
  { nomor: '04', expectedType: 'VIP' },
  { nomor: '05', expectedType: 'VIP' },
  { nomor: '06', expectedType: 'VIP' },
  { nomor: '07', expectedType: 'VIP' },
  { nomor: '08', expectedType: 'VIP' },
  { nomor: '09', expectedType: 'VIP' },
  { nomor: '10', expectedType: 'VIP' },
  { nomor: '11', expectedType: 'Ekonomi' },
  { nomor: '12A', expectedType: 'Ekonomi' },
  { nomor: '12', expectedType: 'Ekonomi' },
  { nomor: '14', expectedType: 'Ekonomi' },
  { nomor: '15', expectedType: 'Ekonomi' },
  { nomor: '16', expectedType: 'Ekonomi' },
  { nomor: '17', expectedType: 'Ekonomi' },
  { nomor: '18', expectedType: 'Standar' },
  { nomor: '19', expectedType: 'Standar' },
  { nomor: '20', expectedType: 'Standar' },
  { nomor: '21', expectedType: 'Standar' },
] as const

function normalizeTypeName(name: string): string {
  return name.trim().toLowerCase()
}

export function buildRoomReconciliationReport(
  existingRooms: readonly ExistingRoomSnapshot[],
  candidateRooms: readonly CandidateRoomSpec[] = DINAR_CANDIDATE_ROOMS
): RoomReconciliationReport {
  const existingByNomor = new Map<string, ExistingRoomSnapshot>()
  for (const room of existingRooms) {
    existingByNomor.set(room.nomor.trim(), room)
  }

  const candidateSet = new Set<string>(candidateRooms.map((c) => c.nomor))

  const matches: ExistingRoomSnapshot[] = []
  const typeMismatches: RoomTypeMismatchItem[] = []
  const missing: CandidateRoomSpec[] = []

  for (const candidate of candidateRooms) {
    const existing = existingByNomor.get(candidate.nomor)
    if (!existing) {
      missing.push(candidate)
      continue
    }

    if (normalizeTypeName(existing.roomTypeName) === normalizeTypeName(candidate.expectedType)) {
      matches.push(existing)
    } else {
      typeMismatches.push({
        nomor: candidate.nomor,
        expectedType: candidate.expectedType,
        actualType: existing.roomTypeName,
        totalReservations: existing.totalReservations,
        activeReservations: existing.activeReservations,
      })
    }
  }

  const extras = existingRooms.filter((r) => !candidateSet.has(r.nomor.trim()))
  const roomsWithReservations = existingRooms.filter((r) => r.totalReservations > 0)

  return {
    matches,
    typeMismatches,
    missing,
    extras,
    roomsWithReservations,
  }
}
