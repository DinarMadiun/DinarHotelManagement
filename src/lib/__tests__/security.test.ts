import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import {
  encryptText,
  decryptText,
  encryptTextWithKey,
  decryptTextWithKey,
} from '../crypto'
import { rotateGuestEncryptionKeys } from '../encryption-key-rotation'
import { maskIdentitas } from '../format'
import { hasPermission } from '../auth'

const ORIGINAL_ENC_KEY = process.env.ENCRYPTION_KEY
const ORIGINAL_NEXTAUTH = process.env.NEXTAUTH_SECRET

describe('crypto & masking (fail-closed ENCRYPTION_KEY & rotation)', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  })

  afterEach(() => {
    if (ORIGINAL_ENC_KEY === undefined) {
      delete process.env.ENCRYPTION_KEY
    } else {
      process.env.ENCRYPTION_KEY = ORIGINAL_ENC_KEY
    }
    if (ORIGINAL_NEXTAUTH === undefined) {
      delete process.env.NEXTAUTH_SECRET
    } else {
      process.env.NEXTAUTH_SECRET = ORIGINAL_NEXTAUTH
    }
  })

  it('encrypts and decrypts NIK/Passport round-trip when ENCRYPTION_KEY is set', () => {
    const nik = '3171012345678901'
    const encrypted = encryptText(nik)
    expect(encrypted).not.toBe(nik)
    expect(encrypted.split(':')).toHaveLength(3)
    expect(decryptText(encrypted)).toBe(nik)
  })

  it('fails closed (throws) when ENCRYPTION_KEY is unset or blank, even if NEXTAUTH_SECRET is set', () => {
    process.env.NEXTAUTH_SECRET = 'some-strong-nextauth-secret-value-123456'
    delete process.env.ENCRYPTION_KEY
    expect(() => encryptText('3171012345678901')).toThrow(/ENCRYPTION_KEY/)
    expect(() => decryptText('aa:bb:cc')).toThrow(/ENCRYPTION_KEY/)

    process.env.ENCRYPTION_KEY = '   '
    expect(() => encryptText('3171012345678901')).toThrow(/ENCRYPTION_KEY/)
  })

  it('dry-runs and rotates Guest.nomorIdentitas from oldKey to newKey atomically without exposing PII or keys', async () => {
    const oldKey = 'aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111'
    const newKey = 'bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222'

    const nik1 = '3577010101900001'
    const nik2 = '3577020202920002'
    const rows = [
      { id: 'g1', nomorIdentitas: encryptTextWithKey(nik1, oldKey) },
      { id: 'g2', nomorIdentitas: encryptTextWithKey(nik2, oldKey) },
      { id: 'g3', nomorIdentitas: null },
    ]
    let committedUpdates: Array<{ id: string; nomorIdentitas: string }> = []

    const store = {
      listGuestsWithIdentity: async () => rows.map((r) => ({ ...r })),
      applyUpdatesInTransaction: async (updates: Array<{ id: string; nomorIdentitas: string }>) => {
        committedUpdates = updates
        for (const u of updates) {
          const target = rows.find((r) => r.id === u.id)
          if (target) target.nomorIdentitas = u.nomorIdentitas
        }
      },
    }

    // 1. Dry-run by default: verifies decryption under oldKey, writes nothing
    const dry = await rotateGuestEncryptionKeys(store, {
      oldKey,
      newKey,
      apply: false,
    })
    expect(dry).toEqual({
      mode: 'DRY_RUN',
      scannedCount: 2,
      reencryptedCount: 0,
      plaintextUpgradedCount: 0,
    })
    expect(committedUpdates).toHaveLength(0)

    // 2. Apply mode: re-encrypts all non-null rows under newKey
    const applied = await rotateGuestEncryptionKeys(store, {
      oldKey,
      newKey,
      apply: true,
    })
    expect(applied.mode).toBe('APPLIED')
    expect(applied.reencryptedCount).toBe(2)
    expect(decryptTextWithKey(rows[0].nomorIdentitas!, newKey, { strict: true })).toBe(nik1)
    expect(decryptTextWithKey(rows[1].nomorIdentitas!, newKey, { strict: true })).toBe(nik2)
    expect(JSON.stringify(applied)).not.toContain(nik1)
    expect(JSON.stringify(applied)).not.toContain(oldKey)
    expect(JSON.stringify(applied)).not.toContain(newKey)

    // 3. Wrong oldKey aborts strictly before writing anything
    await expect(
      rotateGuestEncryptionKeys(store, {
        oldKey: 'wrong-old-key-that-cannot-decrypt-gcm-tag',
        newKey: 'cccc3333cccc3333cccc3333cccc3333cccc3333cccc3333cccc3333cccc3333',
        apply: true,
      })
    ).rejects.toThrow(/g1/)
  })

  it('masks identity numbers leaving only last 4 chars', () => {
    expect(maskIdentitas('3171012345678901')).toBe('****8901')
    expect(maskIdentitas('12')).toBe('****')
  })
})

describe('RBAC permissions', () => {
  it('allows OWNER everything, restricts RESEPSIONIS from profit reports', () => {
    expect(hasPermission('OWNER', 'laporan.laba')).toBe(true)
    expect(hasPermission('MANAJER', 'tutup-hari.reopen')).toBe(true)
    expect(hasPermission('RESEPSIONIS', 'reservasi.write')).toBe(true)
    expect(hasPermission('RESEPSIONIS', 'laporan.laba')).toBe(false)
    expect(hasPermission('ADMIN_KEUANGAN', 'pengeluaran.write')).toBe(true)
    expect(hasPermission('ADMIN_KEUANGAN', 'tutup-hari.reopen')).toBe(false)
  })
})
