import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  verifyPassword,
  generateToken,
  isKnownSeedDefaultPassword,
  UserRole,
} from '@/lib/auth'
import { createAuditLog } from '@/lib/audit'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { username, password } = body

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Username dan password wajib diisi' },
        { status: 400 }
      )
    }

    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        nama: true,
        role: true,
        aktif: true,
        passwordHash: true,
        mustChangePassword: true,
      },
    })

    if (!user || !user.aktif) {
      return NextResponse.json(
        { error: 'Username atau password salah' },
        { status: 401 }
      )
    }

    const isValid = await verifyPassword(password, user.passwordHash)
    if (!isValid) {
      return NextResponse.json(
        { error: 'Username atau password salah' },
        { status: 401 }
      )
    }

    const mustChangePassword =
      user.mustChangePassword || (await isKnownSeedDefaultPassword(password))

    const token = generateToken({
      id: user.id,
      username: user.username,
      nama: user.nama,
      role: user.role as UserRole,
      mustChangePassword,
    })

    await createAuditLog({
      userId: user.id,
      aksi: 'LOGIN',
      entitas: 'User',
      entitasId: user.id,
      keterangan: `Login berhasil: ${user.username}`,
    })

    const response = NextResponse.json({
      success: true,
      mustChangePassword,
      user: {
        id: user.id,
        username: user.username,
        nama: user.nama,
        role: user.role,
        mustChangePassword,
      },
    })

    response.cookies.set('auth-token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24, // 24 hours
      path: '/',
    })

    return response
  } catch (error) {
    console.error('Login error:', error)
    return NextResponse.json(
      { error: 'Terjadi kesalahan server' },
      { status: 500 }
    )
  }
}
