import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  verifyPassword,
  hashPassword,
  generateToken,
  isKnownSeedDefaultPassword,
  UserRole,
} from '@/lib/auth'
import { authorizeApi } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'

export async function POST(request: NextRequest) {
  const auth = await authorizeApi(undefined, { allowMustChangePassword: true })
  if (auth.error) return auth.error

  try {
    const body = await request.json()
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''

    if (!currentPassword || !newPassword) {
      return NextResponse.json(
        { error: 'Password saat ini dan password baru wajib diisi.' },
        { status: 400 }
      )
    }

    if (newPassword.length < 8) {
      return NextResponse.json(
        { error: 'Password baru minimal 8 karakter.' },
        { status: 400 }
      )
    }

    if (newPassword === currentPassword) {
      return NextResponse.json(
        { error: 'Password baru harus berbeda dari password saat ini.' },
        { status: 400 }
      )
    }

    if (await isKnownSeedDefaultPassword(newPassword)) {
      return NextResponse.json(
        { error: 'Password baru tidak boleh menggunakan password bawaan.' },
        { status: 400 }
      )
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: auth.user.id },
      select: {
        id: true,
        username: true,
        nama: true,
        role: true,
        aktif: true,
        passwordHash: true,
      },
    })

    if (!dbUser || !dbUser.aktif) {
      return NextResponse.json(
        { error: 'Tidak terautentikasi. Silakan login.' },
        { status: 401 }
      )
    }

    const isCurrentValid = await verifyPassword(currentPassword, dbUser.passwordHash)
    if (!isCurrentValid) {
      return NextResponse.json(
        { error: 'Password saat ini tidak sesuai.' },
        { status: 400 }
      )
    }

    const newPasswordHash = await hashPassword(newPassword)
    await prisma.user.update({
      where: { id: dbUser.id },
      data: { passwordHash: newPasswordHash, mustChangePassword: false },
      select: { id: true },
    })

    await createAuditLog({
      userId: dbUser.id,
      aksi: 'UPDATE',
      entitas: 'User',
      entitasId: dbUser.id,
      keterangan: `Password akun diperbarui: ${dbUser.username}`,
    })

    const freshToken = generateToken({
      id: dbUser.id,
      username: dbUser.username,
      nama: dbUser.nama,
      role: dbUser.role as UserRole,
      mustChangePassword: false,
    })

    const response = NextResponse.json({
      success: true,
      mustChangePassword: false,
      user: {
        id: dbUser.id,
        username: dbUser.username,
        nama: dbUser.nama,
        role: dbUser.role,
        mustChangePassword: false,
      },
    })

    response.cookies.set('auth-token', freshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24,
      path: '/',
    })

    return response
  } catch (error) {
    console.error('Change password error:', error)
    return NextResponse.json(
      { error: 'Terjadi kesalahan server' },
      { status: 500 }
    )
  }
}
