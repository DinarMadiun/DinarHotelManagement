import { describe, it, expect } from 'vitest'
import {
  extractWibWallClock,
  computeWibStayNights,
  computeEarlyCheckInHoursWib,
  computeLateCheckOutHoursWib,
  isAfterNoonWib,
} from '../wib-time'

describe('extractWibWallClock around WIB midnight (UTC 17:00Z)', () => {
  it('resolves 23:59 WIB vs 00:00 and 00:01 WIB across UTC date boundary', () => {
    // 2026-11-28 23:59:00 WIB = 2026-11-28T16:59:00Z
    expect(extractWibWallClock(new Date('2026-11-28T16:59:00.000Z'))).toEqual({
      dateStr: '2026-11-28',
      year: 2026,
      month: 11,
      day: 28,
      hour: 23,
      minute: 59,
      second: 0,
      minutesOfDay: 23 * 60 + 59,
    })

    // 2026-11-29 00:00:00 WIB = 2026-11-28T17:00:00Z
    expect(extractWibWallClock(new Date('2026-11-28T17:00:00.000Z'))).toEqual({
      dateStr: '2026-11-29',
      year: 2026,
      month: 11,
      day: 29,
      hour: 0,
      minute: 0,
      second: 0,
      minutesOfDay: 0,
    })

    // 2026-11-29 00:01:00 WIB = 2026-11-28T17:01:00Z
    expect(extractWibWallClock(new Date('2026-11-28T17:01:00.000Z'))).toEqual({
      dateStr: '2026-11-29',
      year: 2026,
      month: 11,
      day: 29,
      hour: 0,
      minute: 1,
      second: 0,
      minutesOfDay: 1,
    })
  })
})

describe('computeWibStayNights around midnight', () => {
  it('counts calendar day difference in WIB (minimum 1 night)', () => {
    // Check-in 2026-11-28 23:55 WIB (16:55Z), check-out 2026-11-29 12:00 WIB (05:00Z) -> 1 night
    expect(
      computeWibStayNights(
        new Date('2026-11-28T16:55:00.000Z'),
        new Date('2026-11-29T05:00:00.000Z')
      )
    ).toBe(1)

    // Check-in 2026-11-29 00:05 WIB (2026-11-28T17:05Z), check-out 2026-11-29 12:00 WIB (05:00Z) -> same WIB calendar day -> minimum 1 night
    expect(
      computeWibStayNights(
        new Date('2026-11-28T17:05:00.000Z'),
        new Date('2026-11-29T05:00:00.000Z')
      )
    ).toBe(1)

    // Check-in 2026-11-28 23:55 WIB, check-out 2026-11-30 12:00 WIB -> 2 nights
    expect(
      computeWibStayNights(
        new Date('2026-11-28T16:55:00.000Z'),
        new Date('2026-11-30T05:00:00.000Z')
      )
    ).toBe(2)
  })
})

describe('13:00 WIB early check-in and 12:00 WIB late check-out boundaries', () => {
  it('treats only times strictly after 12:00 WIB as late check-out', () => {
    expect(isAfterNoonWib(new Date('2026-11-29T04:59:59.000Z'))).toBe(false)
    expect(isAfterNoonWib(new Date('2026-11-29T05:00:00.000Z'))).toBe(false)
    expect(isAfterNoonWib(new Date('2026-11-29T05:00:01.000Z'))).toBe(true)
  })

  it('computes started hours rounded UP around the 13:00 WIB standard check-in boundary', () => {
    // 13:01 WIB -> 0
    expect(computeEarlyCheckInHoursWib(new Date('2026-11-28T13:01:00+07:00'), '13:00')).toBe(0)
    // Exact 13:00:00 WIB -> 0
    expect(computeEarlyCheckInHoursWib(new Date('2026-11-28T13:00:00+07:00'), '13:00')).toBe(0)
    // 12:59:00 WIB (1 minute early) -> 1 started hour
    expect(computeEarlyCheckInHoursWib(new Date('2026-11-28T12:59:00+07:00'), '13:00')).toBe(1)
    // 12:00:00 WIB (exact 60 minutes early) -> 1 started hour
    expect(computeEarlyCheckInHoursWib(new Date('2026-11-28T12:00:00+07:00'), '13:00')).toBe(1)
    // 11:59:00 WIB (61 minutes early) -> 2 started hours
    expect(computeEarlyCheckInHoursWib(new Date('2026-11-28T11:59:00+07:00'), '13:00')).toBe(2)
    // 11:30:00 WIB (90 minutes early, R4 expected case) -> 2 started hours
    expect(computeEarlyCheckInHoursWib(new Date('2026-11-28T11:30:00+07:00'), '13:00')).toBe(2)
    // 00:05:00 WIB just after midnight (12h 55m early) -> 13 started hours
    expect(computeEarlyCheckInHoursWib(new Date('2026-11-29T00:05:00+07:00'), '13:00')).toBe(13)
  })

  it('computes started hours after the 12:00 WIB standard check-out boundary (no grace period)', () => {
    // 11:59 WIB -> 0
    expect(computeLateCheckOutHoursWib(new Date('2026-11-29T11:59:00+07:00'), '12:00')).toBe(0)
    // Exact 12:00:00 WIB -> 0
    expect(computeLateCheckOutHoursWib(new Date('2026-11-29T12:00:00+07:00'), '12:00')).toBe(0)
    // 12:01:00 WIB (1 minute late, no grace period) -> 1 started hour
    expect(computeLateCheckOutHoursWib(new Date('2026-11-29T12:01:00+07:00'), '12:00')).toBe(1)
    // 13:00:00 WIB (60 minutes late) -> 1 started hour
    expect(computeLateCheckOutHoursWib(new Date('2026-11-29T13:00:00+07:00'), '12:00')).toBe(1)
    // 13:01:00 WIB (61 minutes late) -> 2 started hours
    expect(computeLateCheckOutHoursWib(new Date('2026-11-29T13:01:00+07:00'), '12:00')).toBe(2)
    // 14:00:00 WIB (120 minutes late) -> 2 started hours
    expect(computeLateCheckOutHoursWib(new Date('2026-11-29T14:00:00+07:00'), '12:00')).toBe(2)
  })
})
