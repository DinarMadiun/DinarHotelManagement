import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { hashPassword } from '@/lib/auth'
import { createAuditLog } from '@/lib/audit'
import { requireSameOrigin } from '@/lib/csrf'
import {
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'

const USER_SELECT = {
  id: true,
  username: true,
  email: true,
  nama: true,
  aktif: true,
  createdAt: true,
  updatedAt: true,
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authorizeApi('users.read')
    if (auth.error) return auth.error
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    if (!unlocked) {
      return NextResponse.json(
        { error: FINANCIAL_LOCKED_MESSAGE },
        { status: 403 }
      )
    }

    const users = await prisma.user.findMany({
      select: USER_SELECT,
      orderBy: { createdAt: 'asc' },
    })

    return NextResponse.json({ users })
  } catch (err) {
    return handleApiError(err, 'GET /api/users')
  }
}

export async function POST(request: NextRequest) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  try {
    const auth = await authorizeApi('users.write')
    if (auth.error) return auth.error
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    if (!unlocked) {
      return NextResponse.json(
        { error: FINANCIAL_LOCKED_MESSAGE },
        { status: 403 }
      )
    }

    const body = await request.json()
    if (Object.prototype.hasOwnProperty.call(body, 'role')) {
      return NextResponse.json(
        { error: 'Peran akun ditetapkan oleh sistem.' },
        { status: 400 }
      )
    }

    const username = typeof body.username === 'string' ? body.username.trim() : ''
    const nama = typeof body.nama === 'string' ? body.nama.trim() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const email = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : null

    if (!username || !nama || !password) {
      return NextResponse.json(
        { error: 'Username, nama, dan password wajib diisi.' },
        { status: 400 }
      )
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: 'Password minimal 6 karakter.' },
        { status: 400 }
      )
    }

    const existingUsername = await prisma.user.findUnique({
      where: { username },
    })
    if (existingUsername) {
      return NextResponse.json(
        { error: 'Username sudah digunakan.' },
        { status: 409 }
      )
    }

    if (email) {
      const existingEmail = await prisma.user.findUnique({
        where: { email },
      })
      if (existingEmail) {
        return NextResponse.json(
          { error: 'Email sudah digunakan.' },
          { status: 409 }
        )
      }
    }

    const passwordHash = await hashPassword(password)

    const user = await prisma.user.create({
      data: {
        username,
        email,
        passwordHash,
        nama,
        role: 'STAFF',
        aktif: typeof body.aktif === 'boolean' ? body.aktif : true,
      },
      select: USER_SELECT,
    })

    await createAuditLog({
      userId: auth.user.id,
      aksi: 'CREATE',
      entitas: 'User',
      entitasId: user.id,
      dataAfter: {
        username: user.username,
        email: user.email,
        nama: user.nama,
        aktif: user.aktif,
      },
      keterangan: `Menambah pengguna baru: ${user.username}`,
    })

    return NextResponse.json({ user }, { status: 201 })
  } catch (err) {
    return handleApiError(err, 'POST /api/users')
  }
}
