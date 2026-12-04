import { describe, expect, it } from 'vitest'
import { can, mapLegacyRole } from '../permissions'

describe('central staff permissions', () => {
  it('maps every supported legacy role to the one working role', () => {
    for (const role of ['OWNER', 'MANAJER', 'RESEPSIONIS', 'ADMIN_KEUANGAN']) {
      expect(mapLegacyRole(role)).toBe('STAFF')
    }
    expect(mapLegacyRole('STAFF')).toBe('STAFF')
  })

  it('denies missing, inactive, unmapped, and ungranted permissions', () => {
    expect(can(null, 'reservasi.read')).toBe(false)
    expect(can(undefined, 'reservasi.read')).toBe(false)
    expect(can({ role: 'STAFF', aktif: false }, 'reservasi.read')).toBe(false)
    expect(can({ role: 'UNKNOWN', aktif: true }, 'reservasi.read')).toBe(false)
    expect(can({ role: 'STAFF', aktif: true }, 'unlisted.permission')).toBe(false)
    expect(can({ role: 'STAFF', aktif: true }, '*')).toBe(false)
    expect(can({ role: '__proto__', aktif: true }, 'reservasi.read')).toBe(false)
  })

  it('keeps financial-key state separate from operational permission checks', () => {
    expect(can({ role: 'STAFF', aktif: true }, 'reservasi.write')).toBe(true)
    expect(can({ role: 'STAFF', aktif: true }, 'laporan.laba')).toBe(true)
  })
})
