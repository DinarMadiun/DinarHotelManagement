// WIB (Asia/Jakarta, UTC+7, no DST) wall-clock utilities for stay pricing & boundary checks

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000
const MS_PER_DAY = 24 * 60 * 60 * 1000

export interface WibWallClock {
  dateStr: string // YYYY-MM-DD in Asia/Jakarta
  year: number
  month: number // 1-12
  day: number // 1-31
  hour: number // 0-23
  minute: number // 0-59
  second: number // 0-59
  minutesOfDay: number // hour * 60 + minute
}

export function parseHhMmToMinutes(hhmm: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim())
  if (!match) {
    throw new Error(`Invalid HH:mm time string: "${hhmm}"`)
  }
  return Number(match[1]) * 60 + Number(match[2])
}

/**
 * Extracts exact wall-clock date and time components in Asia/Jakarta (UTC+7).
 */
export function extractWibWallClock(instant: Date): WibWallClock {
  if (Number.isNaN(instant.getTime())) {
    throw new Error('Invalid Date passed to extractWibWallClock')
  }
  const shifted = new Date(instant.getTime() + WIB_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = shifted.getUTCMonth() + 1
  const day = shifted.getUTCDate()
  const hour = shifted.getUTCHours()
  const minute = shifted.getUTCMinutes()
  const second = shifted.getUTCSeconds()
  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

  return {
    dateStr,
    year,
    month,
    day,
    hour,
    minute,
    second,
    minutesOfDay: hour * 60 + minute,
  }
}

export function isAfterNoonWib(instant: Date): boolean {
  const wallClock = extractWibWallClock(instant)
  return (
    wallClock.minutesOfDay > 12 * 60 ||
    (wallClock.minutesOfDay === 12 * 60 &&
      (wallClock.second > 0 || instant.getUTCMilliseconds() > 0))
  )
}

/**
 * Computes stay nights as calendar-day difference in WIB between check-in and check-out, minimum 1.
 */
export function computeWibStayNights(checkInAt: Date, checkOutAt: Date): number {
  const ci = extractWibWallClock(checkInAt)
  const co = extractWibWallClock(checkOutAt)

  const ciDayUtc = Date.UTC(ci.year, ci.month - 1, ci.day)
  const coDayUtc = Date.UTC(co.year, co.month - 1, co.day)
  const diffDays = Math.round((coDayUtc - ciDayUtc) / MS_PER_DAY)

  return Math.max(1, diffDays)
}

/**
 * Computes started hours BEFORE standard check-in time on the check-in WIB day, rounded UP.
 * Example: standard '13:00', check-in 11:30 WIB -> 90 minutes early -> 2 started hours.
 */
export function computeEarlyCheckInHoursWib(
  checkInAt: Date,
  standardCheckInHhMm = '13:00'
): number {
  const standardMinutes = parseHhMmToMinutes(standardCheckInHhMm)
  const wib = extractWibWallClock(checkInAt)
  const secondsIntoDay = wib.minutesOfDay * 60 + wib.second
  const standardSeconds = standardMinutes * 60

  if (secondsIntoDay >= standardSeconds) {
    return 0
  }

  const earlySeconds = standardSeconds - secondsIntoDay
  return Math.ceil(earlySeconds / 3600)
}

/**
 * Computes started hours AFTER standard check-out time on the check-out WIB day, rounded UP (no grace period).
 * Returns 0 when checking out on or before standardCheckOutHhMm.
 */
export function computeLateCheckOutHoursWib(
  checkOutAt: Date,
  standardCheckOutHhMm = '12:00'
): number {
  const standardMinutes = parseHhMmToMinutes(standardCheckOutHhMm)
  const wib = extractWibWallClock(checkOutAt)
  const secondsIntoDay = wib.minutesOfDay * 60 + wib.second
  const standardSeconds = standardMinutes * 60

  if (secondsIntoDay <= standardSeconds) {
    return 0
  }

  const lateSeconds = secondsIntoDay - standardSeconds
  return Math.ceil(lateSeconds / 3600)
}
