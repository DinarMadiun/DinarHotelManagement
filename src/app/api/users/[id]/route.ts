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

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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
        { error: 'Peran akun dikelola secara terpusat dan tidak dapat diubah.' },
        { status: 400 }
      )
    }

    const { id } = await params
    const existing = await prisma.user.findUnique({
      where: { id },
    })

    if (!existing) {
      return NextResponse.json(
        { error: 'Pengguna tidak ditemukan.' },
        { status: 404 }
      )
    }

    const updateData: {
      nama?: string
      aktif?: boolean
      email?: string | null
      passwordHash?: string
      mustChangePassword?: boolean
      sessionVersion?: { increment: number }
    } = {}

    if (body.nama !== undefined) {
      if (typeof body.nama !== 'string' || !body.nama.trim()) {
        return NextResponse.json(
          { error: 'Nama tidak boleh kosong.' },
          { status: 400 }
        )
      }
      updateData.nama = body.nama.trim()
    }

    if (body.aktif !== undefined) {
      if (typeof body.aktif !== 'boolean') {
        return NextResponse.json(
          { error: 'Status aktif harus berupa boolean.' },
          { status: 400 }
        )
      }
      if (id === auth.user.id && body.aktif === false) {
        return NextResponse.json(
          { error: 'Tidak dapat menonaktifkan akun Anda sendiri.' },
          { status: 400 }
        )
      }
      updateData.aktif = body.aktif
    }

    if (body.email !== undefined) {
      const email = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : null
      if (email && email !== existing.email) {
        const duplicateEmail = await prisma.user.findUnique({ where: { email } })
        if (duplicateEmail) {
          return NextResponse.json(
            { error: 'Email sudah digunakan.' },
            { status: 409 }
          )
        }
      }
      updateData.email = email
    }

    let passwordChanged = false
    if (typeof body.password === 'string' && body.password.length > 0) {
      if (body.password.length < 6) {
        return NextResponse.json(
          { error: 'Password minimal 6 karakter.' },
          { status: 400 }
        )
      }
      updateData.passwordHash = await hashPassword(body.password)
      updateData.mustChangePassword = true
      passwordChanged = true
    }

    const sessionsMustBeRevoked =
      passwordChanged || (updateData.aktif === false && existing.aktif)
    if (sessionsMustBeRevoked) {
      updateData.sessionVersion = { increment: 1 }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id },
        data: updateData,
        select: USER_SELECT,
      })
      if (sessionsMustBeRevoked) {
        await tx.financialUnlockSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        })
      }
      return user
    })

    await createAuditLog({
      userId: auth.user.id,
      aksi: 'UPDATE',
      entitas: 'User',
      entitasId: updated.id,
      dataBefore: {
        nama: existing.nama,
        email: existing.email,
        aktif: existing.aktif,
      },
      dataAfter: {
        nama: updated.nama,
        email: updated.email,
        aktif: updated.aktif,
        passwordChanged,
      },
      keterangan: `Memperbarui pengguna: ${updated.username}`,
    })

    return NextResponse.json({ user: updated })
  } catch (err) {
    return handleApiError(err, 'PUT /api/users/[id]')
  }
}
