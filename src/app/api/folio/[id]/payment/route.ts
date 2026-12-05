import { randomUUID } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'
import { HttpError, recalculateFolio } from '@/lib/reservasi-folio'
import { requireSameOrigin } from '@/lib/csrf'
import { projectFolioResponse } from '@/lib/financial-fields'
import { allocateVisitPaymentAcrossFolios } from '@/lib/visit-folio'
import { isAllowedPaymentMethod } from '@/lib/cash-basis'
import {
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  const auth = await authorizeApi('folio.write')
  if (auth.error) return auth.error

  try {
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    const { id } = await params
    const body = await request.json()
    const { metode, nominal, keterangan, nomorReferensi, tanggal } = body

    const normalizedMetode = typeof metode === 'string' ? metode.trim() : ''
    if (!normalizedMetode) {
      return NextResponse.json(
        { error: 'Metode pembayaran wajib diisi' },
        { status: 400 }
      )
    }
    if (!isAllowedPaymentMethod(normalizedMetode)) {
      return NextResponse.json(
        { error: 'Metode pembayaran baru harus Tunai, Transfer, atau RedDoorz' },
        { status: 400 }
      )
    }

    const numericNominal = Math.round(Number(nominal))
    if (!Number.isFinite(numericNominal) || numericNominal <= 0) {
      return NextResponse.json(
        { error: 'Nominal pembayaran harus lebih dari 0' },
        { status: 400 }
      )
    }

    const paymentDate = tanggal ? new Date(tanggal) : new Date()
    if (Number.isNaN(paymentDate.getTime())) {
      return NextResponse.json({ error: 'Format tanggal tidak valid' }, { status: 400 })
    }

    const folio = await prisma.folio.findUnique({
      where: { id },
      include: {
        reservation: {
          select: {
            kunjunganId: true,
            room: { select: { nomor: true } },
          },
        },
      },
    })
    if (!folio) {
      return NextResponse.json({ error: 'Folio tidak ditemukan' }, { status: 404 })
    }
    if (folio.status !== 'OPEN') {
      return NextResponse.json(
        { error: `Tidak dapat mencatat pembayaran pada folio berstatus ${folio.status}` },
        { status: 400 }
      )
    }

    const result = await prisma.$transaction(async (tx) => {
      if (folio.reservation.kunjunganId) {
        const lockKey = `visit-payment:${folio.reservation.kunjunganId}`
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      }
      const visitFolios = folio.reservation.kunjunganId
        ? await tx.folio.findMany({
            where: {
              status: { not: 'VOID' },
              reservation: { kunjunganId: folio.reservation.kunjunganId },
            },
            include: {
              reservation: { select: { room: { select: { nomor: true } } } },
            },
          })
        : []

      if (visitFolios.length <= 1) {
        const payment = await tx.payment.create({
          data: {
            folioId: id,
            tanggal: paymentDate,
            metode: normalizedMetode,
            nominal: numericNominal,
            keterangan: keterangan ? String(keterangan).trim() : null,
            nomorReferensi: nomorReferensi ? String(nomorReferensi).trim() : null,
            createdById: auth.user.id,
          },
        })
        const updatedFolio = await recalculateFolio(tx, id)
        return { payment, payments: [payment], folio: updatedFolio, folios: [updatedFolio], paymentGroupId: null }
      }

      const refreshedFolios = []
      for (const visitFolio of visitFolios) {
        refreshedFolios.push(await recalculateFolio(tx, visitFolio.id))
      }
      const allocations = allocateVisitPaymentAcrossFolios(
        refreshedFolios.map((target) => {
          const visitFolio = visitFolios.find((item) => item.id === target.id)
          return {
            folioId: target.id,
            roomNomor: visitFolio?.reservation.room?.nomor ?? '',
            targetAmount: Math.max(0, Math.round(target.balance)),
          }
        }),
        numericNominal
      )
      const paymentGroupId = randomUUID()
      const payments = []
      for (const allocation of allocations) {
        if (allocation.allocatedNominal <= 0) continue
        payments.push(
          await tx.payment.create({
            data: {
              folioId: allocation.folioId,
              paymentGroupId,
              tanggal: paymentDate,
              metode: normalizedMetode,
              nominal: Math.round(allocation.allocatedNominal),
              keterangan: keterangan ? String(keterangan).trim() : null,
              nomorReferensi: nomorReferensi ? String(nomorReferensi).trim() : null,
              createdById: auth.user.id,
            },
          })
        )
      }
      const updatedFolios = []
      for (const visitFolio of visitFolios) {
        const updated = await recalculateFolio(tx, visitFolio.id)
        if (updated.status === 'CLOSED' && updated.balance > 0) {
          updatedFolios.push(
            await tx.folio.update({
              where: { id: visitFolio.id },
              data: { status: 'OPEN' },
            })
          )
        } else {
          updatedFolios.push(updated)
        }
      }
      const updatedFolio = updatedFolios.find((item) => item.id === id) ?? updatedFolios[0]
      const payment = payments.find((item) => item.folioId === id) ?? payments[0]
      if (!payment || !updatedFolio) {
        throw new HttpError('Gagal mengalokasikan pembayaran kunjungan', 500)
      }
      return {
        payment,
        payments,
        folio: updatedFolio,
        folios: updatedFolios,
        paymentGroupId,
      }
    })

    await createAuditLog({
      userId: auth.user.id,
      aksi: 'CREATE',
      entitas: result.paymentGroupId ? 'PaymentGroup' : 'Payment',
      entitasId: result.paymentGroupId ?? result.payment.id,
      dataAfter: {
        folioId: id,
        paymentGroupId: result.paymentGroupId,
        metode: result.payment.metode,
        nominal: Math.round(numericNominal),
        paymentIds: result.payments.map((payment) => payment.id),
        nomorReferensi: result.payment.nomorReferensi,
      },
      keterangan: `Mencatat pembayaran ${result.payment.metode} sebesar Rp ${Math.round(numericNominal)}`,
    })

    return NextResponse.json(
      projectFolioResponse(
        { ...result, paymentGroupId: result.paymentGroupId },
        unlocked
      ),
      { status: 201 }
    )
  } catch (err) {
    return handleApiError(err, 'POST /api/folio/[id]/payment')
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  const auth = await authorizeApi('folio.void')
  if (auth.error) return auth.error

  try {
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
    const { id } = await params
    const body = await request.json()
    const { paymentId, alasanVoid } = body

    if (!paymentId || !alasanVoid || !String(alasanVoid).trim()) {
      return NextResponse.json(
        { error: 'paymentId dan alasanVoid wajib diisi' },
        { status: 400 }
      )
    }

    const trimmedReason = String(alasanVoid).trim()

    const result = await prisma.$transaction(async (tx) => {
      const existingPayment = await tx.payment.findFirst({
        where: { id: paymentId, folioId: id },
      })

      if (!existingPayment) {
        throw new HttpError('Data pembayaran tidak ditemukan', 404)
      }
      const lockKey = `payment-void:${existingPayment.paymentGroupId ?? existingPayment.id}`
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      const lockedPayment = await tx.payment.findFirst({
        where: { id: paymentId, folioId: id },
      })
      if (!lockedPayment) {
        throw new HttpError('Data pembayaran tidak ditemukan', 404)
      }
      if (lockedPayment.isVoid) {
        throw new HttpError('Pembayaran sudah di-void sebelumnya', 400)
      }
      const groupedPayments = lockedPayment.paymentGroupId
        ? await tx.payment.findMany({
            where: { paymentGroupId: lockedPayment.paymentGroupId, isVoid: false },
          })
        : [lockedPayment]
      if (groupedPayments.length === 0) {
        throw new HttpError('Pembayaran sudah di-void sebelumnya', 400)
      }
      const voidAt = new Date()
      await tx.payment.updateMany({
        where: { id: { in: groupedPayments.map((payment) => payment.id) }, isVoid: false },
        data: {
          isVoid: true,
          alasanVoid: trimmedReason,
          voidAt,
        },
      })

      const folioIds = Array.from(new Set(groupedPayments.map((payment) => payment.folioId)))
      const updatedFolios = []
      for (const folioId of folioIds) {
        const recalculated = await recalculateFolio(tx, folioId)
        updatedFolios.push(
          recalculated.status === 'CLOSED' && recalculated.balance > 0
            ? await tx.folio.update({
                where: { id: folioId },
                data: { status: 'OPEN' },
              })
            : recalculated
        )
      }
      const payment = groupedPayments.find((item) => item.id === paymentId)
      const updatedFolio = updatedFolios.find((item) => item.id === id)
      if (!payment || !updatedFolio) {
        throw new HttpError('Data pembayaran tidak ditemukan', 404)
      }

      await tx.auditLog.create({
        data: {
          userId: auth.user.id,
          aksi: 'VOID',
          entitas: lockedPayment.paymentGroupId ? 'PaymentGroup' : 'Payment',
          entitasId: lockedPayment.paymentGroupId ?? lockedPayment.id,
          dataBefore: JSON.stringify({
            paymentIds: groupedPayments.map((item) => item.id),
            nominal: groupedPayments.reduce((sum, item) => sum + Math.round(item.nominal), 0),
          }),
          dataAfter: JSON.stringify({
            isVoid: true,
            alasanVoid: trimmedReason,
            voidAt: voidAt.toISOString(),
          }),
          keterangan: `Void ${lockedPayment.paymentGroupId ? 'grup ' : ''}pembayaran (${groupedPayments.length} folio): ${trimmedReason}`,
        },
      })
      return {
        existingPayment: lockedPayment,
        payment: { ...payment, isVoid: true, alasanVoid: trimmedReason, voidAt },
        folio: updatedFolio,
        payments: groupedPayments,
        folios: updatedFolios,
      }
    })

    return NextResponse.json(
      projectFolioResponse(
        { payment: result.payment, folio: result.folio, payments: result.payments, folios: result.folios },
        true
      )
    )
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status })
    }
    return handleApiError(err, 'PUT /api/folio/[id]/payment')
  }
}
