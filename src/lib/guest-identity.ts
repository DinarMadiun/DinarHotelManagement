import { decryptText } from './crypto'
import { maskIdentitas } from './format'

/** Reservation statuses that block deleting a guest profile (stay not finished yet). */
export const ACTIVE_RESERVATION_STATUSES = ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN'] as const

/** Where-clause fragment that hides soft-deleted guests. */
export const ACTIVE_GUEST_WHERE = { deletedAt: null } as const

/**
 * Decrypts Guest.nomorIdentitas defensively. A corrupt or foreign ciphertext
 * never breaks a listing: it is returned as null instead of throwing.
 */
export function safeDecryptIdentitas(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const plain = decryptText(value)
    return plain || null
  } catch {
    return null
  }
}

/** Returns the guest with nomorIdentitas decrypted to plain text (full value). */
export function revealGuestIdentitas<T extends { nomorIdentitas: string | null }>(guest: T): T {
  return { ...guest, nomorIdentitas: safeDecryptIdentitas(guest.nomorIdentitas) }
}

/** Masked identity for AuditLog payloads. AuditLog never stores a full NIK. */
export function maskGuestIdentitasForAudit(value: string | null): string | null {
  const plain = safeDecryptIdentitas(value)
  return plain ? maskIdentitas(plain) : null
}

function normalizeIdentitas(value: string): string {
  return value.replace(/[\s.-]/g, '').toLowerCase()
}

/**
 * True when the search query matches the decrypted identity number as a
 * case-insensitive substring, ignoring spaces, dots, and dashes.
 */
export function identitasMatches(plainIdentitas: string | null, query: string): boolean {
  if (!plainIdentitas) return false
  const needle = normalizeIdentitas(query)
  if (!needle) return false
  return normalizeIdentitas(plainIdentitas).includes(needle)
}
