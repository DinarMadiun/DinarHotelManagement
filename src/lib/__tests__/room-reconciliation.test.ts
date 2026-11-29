import { describe, it, expect } from 'vitest'
import {
  DINAR_CANDIDATE_ROOMS,
  buildRoomReconciliationReport,
} from '../room-reconciliation'

describe('buildRoomReconciliationReport (dry-run only)', () => {
  it('defines the 21 candidate Hotel Din.Ar rooms with no room 13', () => {
    expect(DINAR_CANDIDATE_ROOMS).toHaveLength(21)
    expect(DINAR_CANDIDATE_ROOMS.some((r) => r.nomor === '13')).toBe(false)
    expect(DINAR_CANDIDATE_ROOMS.some((r) => r.nomor === '12A')).toBe(true)
  })

  it('classifies matches, type mismatches, missing, extras, and rooms with reservations', () => {
    const report = buildRoomReconciliationReport([
      {
        nomor: '01',
        roomTypeName: 'Ekonomi',
        status: 'TERSEDIA',
        aktif: true,
        totalReservations: 2,
        activeReservations: 0,
      },
      {
        nomor: '12A',
        roomTypeName: 'Deluxe', // mismatched type vs Standar
        status: 'TERISI',
        aktif: true,
        totalReservations: 1,
        activeReservations: 1,
      },
      {
        nomor: '101', // legacy extra room from seed
        roomTypeName: 'Standard',
        status: 'TERSEDIA',
        aktif: true,
        totalReservations: 4,
        activeReservations: 0,
      },
    ])

    expect(report.matches.map((m) => m.nomor)).toEqual(['01'])
    expect(report.typeMismatches).toEqual([
      {
        nomor: '12A',
        expectedType: 'Standar',
        actualType: 'Deluxe',
        totalReservations: 1,
        activeReservations: 1,
      },
    ])
    expect(report.missing).toHaveLength(19)
    expect(report.extras.map((e) => e.nomor)).toEqual(['101'])
    expect(report.roomsWithReservations.map((r) => r.nomor)).toEqual(['01', '12A', '101'])
  })
})
