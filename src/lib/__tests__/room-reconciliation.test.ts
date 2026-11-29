import { describe, it, expect } from 'vitest'
import {
  DINAR_CANDIDATE_ROOMS,
  buildRoomReconciliationReport,
} from '../room-reconciliation'

describe('buildRoomReconciliationReport (Brief v3 corrected 21-room mapping, dry-run only)', () => {
  it('maps VIP 01-10, Standar 18-21, and Ekonomi 11, 12A, 12, 14-17 with no room 13', () => {
    expect(DINAR_CANDIDATE_ROOMS).toHaveLength(21)
    expect(DINAR_CANDIDATE_ROOMS.some((r) => r.nomor === '13')).toBe(false)

    const byNomor = new Map(DINAR_CANDIDATE_ROOMS.map((r) => [r.nomor, r.expectedType]))
    expect(byNomor.get('01')).toBe('VIP')
    expect(byNomor.get('06')).toBe('VIP')
    expect(byNomor.get('10')).toBe('VIP')
    expect(byNomor.get('11')).toBe('Ekonomi')
    expect(byNomor.get('12A')).toBe('Ekonomi')
    expect(byNomor.get('12')).toBe('Ekonomi')
    expect(byNomor.get('15')).toBe('Ekonomi')
    expect(byNomor.get('17')).toBe('Ekonomi')
    expect(byNomor.get('18')).toBe('Standar')
    expect(byNomor.get('21')).toBe('Standar')
  })

  it('classifies matches, type mismatches, missing, extras, and rooms with reservations', () => {
    const report = buildRoomReconciliationReport([
      {
        nomor: '06',
        roomTypeName: 'VIP',
        status: 'TERSEDIA',
        aktif: true,
        totalReservations: 2,
        activeReservations: 0,
      },
      {
        nomor: '12A',
        roomTypeName: 'Standar', // differs from Brief v3 Ekonomi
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

    expect(report.matches.map((m) => m.nomor)).toEqual(['06'])
    expect(report.typeMismatches).toEqual([
      {
        nomor: '12A',
        expectedType: 'Ekonomi',
        actualType: 'Standar',
        totalReservations: 1,
        activeReservations: 1,
      },
    ])
    expect(report.missing).toHaveLength(19)
    expect(report.extras.map((e) => e.nomor)).toEqual(['101'])
    expect(report.roomsWithReservations.map((r) => r.nomor)).toEqual(['06', '12A', '101'])
  })
})
