export type WorkingRole = 'STAFF'
export type ApiRouteMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type ApiRoutePolicy = {
  permission: string | 'authenticated' | 'public'
  financialKey: 'none' | 'optional' | 'required' | 'challenge'
  csrf: boolean
}

const LEGACY_ROLE_MAP: Readonly<Record<string, WorkingRole>> = {
  OWNER: 'STAFF',
  MANAJER: 'STAFF',
  RESEPSIONIS: 'STAFF',
  ADMIN_KEUANGAN: 'STAFF',
  STAFF: 'STAFF',
}

const STAFF_PERMISSIONS = new Set([
  'properti.read',
  'properti.write',
  'kamar.read',
  'kamar.write',
  'tarif.read',
  'tarif.write',
  'tarif.approve',
  'tamu.read',
  'tamu.write',
  'reservasi.read',
  'reservasi.write',
  'folio.read',
  'folio.write',
  'folio.void',
  'pengeluaran.read',
  'pengeluaran.write',
  'pengeluaran.approve',
  'laporan.read',
  'laporan.laba',
  'tutup-hari.read',
  'tutup-hari.write',
  'tutup-hari.reopen',
  'users.read',
  'users.write',
  'audit.read',
])

export const API_ROUTE_ACCESS_MATRIX = {
  '/api/audit': {
    GET: { permission: 'audit.read', financialKey: 'required', csrf: false },
  },
  '/api/auth/change-password': {
    POST: { permission: 'authenticated', financialKey: 'none', csrf: true },
  },
  '/api/auth/login': {
    POST: { permission: 'public', financialKey: 'none', csrf: true },
  },
  '/api/auth/logout': {
    POST: { permission: 'authenticated', financialKey: 'none', csrf: true },
  },
  '/api/auth/me': {
    GET: { permission: 'authenticated', financialKey: 'none', csrf: false },
  },
  '/api/financial-key/change': {
    POST: { permission: 'authenticated', financialKey: 'challenge', csrf: true },
  },
  '/api/financial-key/session': {
    GET: { permission: 'authenticated', financialKey: 'none', csrf: false },
  },
  '/api/financial-key/unlock': {
    POST: { permission: 'authenticated', financialKey: 'challenge', csrf: true },
  },
  '/api/exports/daily': {
    GET: { permission: 'laporan.read', financialKey: 'required', csrf: false },
  },
  '/api/exports/monthly': {
    GET: { permission: 'laporan.read', financialKey: 'required', csrf: false },
  },
  '/api/folio': {
    GET: { permission: 'folio.read', financialKey: 'optional', csrf: false },
  },
  '/api/folio/[id]': {
    GET: { permission: 'folio.read', financialKey: 'optional', csrf: false },
  },
  '/api/folio/[id]/charge': {
    POST: { permission: 'folio.write', financialKey: 'optional', csrf: true },
    PUT: { permission: 'folio.void', financialKey: 'required', csrf: true },
  },
  '/api/folio/[id]/payment': {
    POST: { permission: 'folio.write', financialKey: 'optional', csrf: true },
    PUT: { permission: 'folio.void', financialKey: 'required', csrf: true },
  },
  '/api/kamar': {
    GET: { permission: 'kamar.read', financialKey: 'optional', csrf: false },
    POST: { permission: 'kamar.write', financialKey: 'optional', csrf: true },
  },
  '/api/kamar/[id]': {
    PUT: { permission: 'kamar.write', financialKey: 'optional', csrf: true },
  },
  '/api/laporan': {
    GET: { permission: 'laporan.read', financialKey: 'optional', csrf: false },
  },
  '/api/pengeluaran': {
    GET: { permission: 'pengeluaran.read', financialKey: 'required', csrf: false },
    POST: { permission: 'pengeluaran.write', financialKey: 'optional', csrf: true },
  },
  '/api/pengeluaran/categories': {
    GET: { permission: 'pengeluaran.write', financialKey: 'none', csrf: false },
  },
  '/api/pengeluaran/[id]': {
    PUT: { permission: 'pengeluaran.approve', financialKey: 'required', csrf: true },
  },
  '/api/properti': {
    GET: { permission: 'properti.read', financialKey: 'optional', csrf: false },
    PUT: { permission: 'properti.write', financialKey: 'required', csrf: true },
  },
  '/api/reservasi': {
    GET: { permission: 'reservasi.read', financialKey: 'optional', csrf: false },
    POST: { permission: 'reservasi.write', financialKey: 'optional', csrf: true },
  },
  '/api/reservasi/[id]': {
    GET: { permission: 'reservasi.read', financialKey: 'optional', csrf: false },
    PUT: { permission: 'reservasi.write', financialKey: 'optional', csrf: true },
  },
  '/api/reservasi/preview': {
    GET: { permission: 'reservasi.write', financialKey: 'optional', csrf: false },
  },
  '/api/tamu': {
    GET: { permission: 'tamu.read', financialKey: 'optional', csrf: false },
    POST: { permission: 'tamu.write', financialKey: 'optional', csrf: true },
  },
  '/api/tamu/search': {
    GET: { permission: 'reservasi.write', financialKey: 'none', csrf: false },
  },
  '/api/tamu/[id]': {
    GET: { permission: 'tamu.read', financialKey: 'optional', csrf: false },
    PUT: { permission: 'tamu.write', financialKey: 'optional', csrf: true },
    DELETE: { permission: 'tamu.write', financialKey: 'optional', csrf: true },
  },
  '/api/tarif': {
    GET: { permission: 'tarif.read', financialKey: 'none', csrf: false },
    POST: { permission: 'tarif.write', financialKey: 'required', csrf: true },
  },
  '/api/tarif/[id]': {
    PUT: { permission: 'tarif.write', financialKey: 'required', csrf: true },
    DELETE: { permission: 'tarif.write', financialKey: 'required', csrf: true },
  },
  '/api/tutup-hari': {
    GET: { permission: 'tutup-hari.read', financialKey: 'optional', csrf: false },
    POST: { permission: 'tutup-hari.write', financialKey: 'optional', csrf: true },
  },
  '/api/users': {
    GET: { permission: 'users.read', financialKey: 'required', csrf: false },
    POST: { permission: 'users.write', financialKey: 'required', csrf: true },
  },
  '/api/users/[id]': {
    PUT: { permission: 'users.write', financialKey: 'required', csrf: true },
  },
} as const satisfies Record<
  string,
  Partial<Record<ApiRouteMethod, ApiRoutePolicy>>
>

export const PAGE_ROUTE_ACCESS_MATRIX = {
  '/kunjungan/[id]/print': {
    permission: 'reservasi.read',
    financialKey: 'optional',
  },
} as const satisfies Record<
  string,
  Pick<ApiRoutePolicy, 'permission' | 'financialKey'>
>

export function mapLegacyRole(role: unknown): WorkingRole | null {
  if (
    typeof role !== 'string' ||
    !Object.prototype.hasOwnProperty.call(LEGACY_ROLE_MAP, role)
  ) {
    return null
  }
  return LEGACY_ROLE_MAP[role] ?? null
}

export function can(
  user: { role?: unknown; aktif?: unknown } | null | undefined,
  permission: string
): boolean {
  if (!user || user.aktif !== true || mapLegacyRole(user.role) !== 'STAFF') {
    return false
  }

  return STAFF_PERMISSIONS.has(permission)
}
