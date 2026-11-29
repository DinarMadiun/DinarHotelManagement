// Read-only room inventory reconciliation logic for Hotel Din.Ar (R2)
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

// Candidate 21 rooms from paper receipt (UNCONFIRMED — note: no room 13; 12A precedes 12 on sheet)
export const DINAR_CANDIDATE_ROOMS: readonly CandidateRoomSpec[] = [
  { nomor: '01', expectedType: 'Ekonomi' },
  { nomor: '02', expectedType: 'Ekonomi' },
  { nomor: '03', expectedType: 'Ekonomi' },
  { nomor: '04', expectedType: 'Ekonomi' },
  { nomor: '05', expectedType: 'Ekonomi' },
  { nomor: '06', expectedType: 'Ekonomi' },
  { nomor: '07', expectedType: 'Ekonomi' },
  { nomor: '08', expectedType: 'Ekonomi' },
  { nomor: '09', expectedType: 'Ekonomi' },
  { nomor: '10', expectedType: 'Ekonomi' },
  { nomor: '11', expectedType: 'Standar' },
  { nomor: '12A', expectedType: 'Standar' },
  { nomor: '12', expectedType: 'Standar' },
  { nomor: '14', expectedType: 'Standar' },
  { nomor: '15', expectedType: 'Standar' },
  { nomor: '16', expectedType: 'Standar' },
  { nomor: '17', expectedType: 'Standar' },
  { nomor: '18', expectedType: 'VIP' },
  { nomor: '19', expectedType: 'VIP' },
  { nomor: '20', expectedType: 'VIP' },
  { nomor: '21', expectedType: 'VIP' },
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
