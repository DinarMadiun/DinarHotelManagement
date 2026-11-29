import { NextResponse } from 'next/server'
import { getCurrentUser, hasPermission, AuthUser } from './auth'

export interface AuthorizeApiOptions {
  allowMustChangePassword?: boolean
}

export async function authorizeApiWithResolver(
  resolveUser: () => Promise<AuthUser | null>,
  permission?: string,
  options?: AuthorizeApiOptions
): Promise<{ user: AuthUser; error: null } | { user: null; error: NextResponse }> {
  const user = await resolveUser()
  if (!user) {
    return {
      user: null,
      error: NextResponse.json({ error: 'Tidak terautentikasi. Silakan login.' }, { status: 401 }),
    }
  }
  if (user.mustChangePassword && !options?.allowMustChangePassword) {
    return {
      user: null,
      error: NextResponse.json(
        {
          error: 'Anda wajib mengganti password bawaan terlebih dahulu.',
          code: 'PASSWORD_CHANGE_REQUIRED',
        },
        { status: 403 }
      ),
    }
  }
  if (permission && !hasPermission(user.role, permission)) {
    return {
      user: null,
      error: NextResponse.json({ error: 'Akses ditolak untuk peran Anda.' }, { status: 403 }),
    }
  }
  return { user, error: null }
}

export async function authorizeApi(
  permission?: string,
  options?: AuthorizeApiOptions
): Promise<{ user: AuthUser; error: null } | { user: null; error: NextResponse }> {
  return authorizeApiWithResolver(getCurrentUser, permission, options)
}

export function handleApiError(err: unknown, context: string) {
  console.error(`[API Error] ${context}:`, err)
  const message = err instanceof Error ? err.message : 'Terjadi kesalahan server'
  return NextResponse.json({ error: message }, { status: 500 })
}
