import { NextResponse } from 'next/server'
import { getCurrentUser } from '@/lib/auth'
import { mapLegacyRole } from '@/lib/permissions'

export async function GET() {
  const user = await getCurrentUser()
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 })
  }
  return NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      nama: user.nama,
      role: mapLegacyRole(user.role),
      capabilities: ['STAFF'],
      ...(user.mustChangePassword ? { mustChangePassword: true } : {}),
    },
  })
}
