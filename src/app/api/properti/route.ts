import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'
import { requireSameOrigin } from '@/lib/csrf'
import {
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import { projectPropertyResponse } from '@/lib/financial-fields'
import { validatePropertySettingsPayload } from '@/lib/property-settings'

const VALID_TAX_MODES = ['INCLUSIVE', 'EXCLUSIVE']

export async function GET(request: NextRequest) {
  try {
    const auth = await authorizeApi('properti.read')
    if (auth.error) return auth.error
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )

    const [property, taxConfig, taxHistory] = await Promise.all([
      prisma.property.findFirst(),
      prisma.taxConfig.findFirst({
        where: { aktif: true },
        orderBy: { berlakuSejak: 'desc' },
      }),
      prisma.taxConfig.findMany({
        orderBy: { berlakuSejak: 'desc' },
      }),
    ])

    const operationalProperty = property
      ? { ...property, earlyCheckInFeePerHour: 0 }
      : null
    const response = operationalProperty
      ? projectPropertyResponse(
          { property: operationalProperty, taxConfig, taxHistory },
          unlocked
        )
      : unlocked
        ? { property: null, taxConfig, taxHistory }
        : { property: null }
    return NextResponse.json(response)
  } catch (err) {
    return handleApiError(err, 'GET /api/properti')
  }
}

export async function PUT(request: NextRequest) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  try {
    const auth = await authorizeApi('properti.write')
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

    if (body.taxConfig && typeof body.taxConfig === 'object') {
      const { pajakDaerahPct, serviceChargePct, modeHarga } = body.taxConfig

      const pajak = Number(pajakDaerahPct)
      const service = Number(serviceChargePct)
      const mode = typeof modeHarga === 'string' ? modeHarga : 'EXCLUSIVE'

      if (!Number.isFinite(pajak) || pajak !== 0) {
        return NextResponse.json(
          { error: 'Pajak daerah ditetapkan 0% dan tidak dapat diubah.' },
          { status: 400 }
        )
      }

      if (!Number.isFinite(service) || service !== 0) {
        return NextResponse.json(
          { error: 'Service charge ditetapkan 0% dan tidak dapat diubah.' },
          { status: 400 }
        )
      }

      if (!VALID_TAX_MODES.includes(mode)) {
        return NextResponse.json(
          { error: 'Mode harga tidak valid. Pilihan: INCLUSIVE atau EXCLUSIVE.' },
          { status: 400 }
        )
      }

      const previousTaxConfig = await prisma.taxConfig.findFirst({
        where: { aktif: true },
        orderBy: { berlakuSejak: 'desc' },
      })

      const newTaxConfig = await prisma.$transaction(async (tx) => {
        await tx.taxConfig.updateMany({
          where: { aktif: true },
          data: { aktif: false },
        })

        return tx.taxConfig.create({
          data: {
            pajakDaerahPct: 0,
            serviceChargePct: 0,
            modeHarga: mode,
            berlakuSejak: new Date(),
            aktif: true,
          },
        })
      })

      await createAuditLog({
        userId: auth.user.id,
        aksi: 'UPDATE',
        entitas: 'TaxConfig',
        entitasId: newTaxConfig.id,
        dataBefore: previousTaxConfig
          ? {
              pajakDaerahPct: previousTaxConfig.pajakDaerahPct,
              serviceChargePct: previousTaxConfig.serviceChargePct,
              modeHarga: previousTaxConfig.modeHarga,
            }
          : undefined,
        dataAfter: {
          pajakDaerahPct: newTaxConfig.pajakDaerahPct,
          serviceChargePct: newTaxConfig.serviceChargePct,
          modeHarga: newTaxConfig.modeHarga,
          berlakuSejak: newTaxConfig.berlakuSejak.toISOString(),
        },
        keterangan: `Memperbarui konfigurasi pajak: Pajak ${newTaxConfig.pajakDaerahPct}%, Service Charge ${newTaxConfig.serviceChargePct}%, Mode ${newTaxConfig.modeHarga}`,
      })

      const taxHistory = await prisma.taxConfig.findMany({
        orderBy: { berlakuSejak: 'desc' },
      })

      return NextResponse.json({ taxConfig: newTaxConfig, taxHistory })
    }

    const validation = validatePropertySettingsPayload(body)
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 })
    }
    const propertyData = validation.data

    if (Object.keys(propertyData).length === 0) {
      return NextResponse.json(
        { error: 'Tidak ada data properti atau pajak yang dikirim untuk diperbarui.' },
        { status: 400 }
      )
    }

    const existing = await prisma.property.findFirst()

    if (!existing) {
      if (!propertyData.nama) {
        return NextResponse.json(
          { error: 'Nama properti wajib diisi.' },
          { status: 400 }
        )
      }

      const created = await prisma.property.create({
        data: {
          nama: propertyData.nama,
          alamat: propertyData.alamat ?? null,
          kota: propertyData.kota ?? null,
          provinsi: propertyData.provinsi ?? null,
          zonaWaktu: propertyData.zonaWaktu ?? 'Asia/Jakarta',
          jamCheckIn: propertyData.jamCheckIn ?? '14:00',
          jamCheckOut: propertyData.jamCheckOut ?? '12:00',
          cutOffHariBisnis: propertyData.cutOffHariBisnis ?? '00:00',
          telepon: propertyData.telepon ?? null,
          email: propertyData.email ?? null,
          rekeningTransfer: propertyData.rekeningTransfer ?? null,
          namaPenandatangan: propertyData.namaPenandatangan ?? null,
          earlyCheckInFeePerHour: 0,
          lateCheckOutPct: propertyData.lateCheckOutPct ?? 10,
          setoranRumusMode: propertyData.setoranRumusMode ?? 'TUNAI_MIN_TUNAI_EXPENSE',
          kasAwalSetoran: propertyData.kasAwalSetoran ?? 0,
          bukuTamuPrefix: propertyData.bukuTamuPrefix ?? '',
          bukuTamuZeroPad: propertyData.bukuTamuZeroPad ?? 0,
          bukuTamuResetPeriod: propertyData.bukuTamuResetPeriod ?? 'YEARLY',
          bukuTamuStartingNumber: propertyData.bukuTamuStartingNumber ?? 1,
        },
      })

      await createAuditLog({
        userId: auth.user.id,
        aksi: 'CREATE',
        entitas: 'Property',
        entitasId: created.id,
        dataAfter: created as unknown as Record<string, unknown>,
        keterangan: `Membuat data properti: ${created.nama}`,
      })

      return NextResponse.json({ property: created })
    }

    const updated = await prisma.property.update({
      where: { id: existing.id },
      data: {
        ...propertyData,
        earlyCheckInFeePerHour: 0,
      },
    })

    await createAuditLog({
      userId: auth.user.id,
      aksi: 'UPDATE',
      entitas: 'Property',
      entitasId: updated.id,
      dataBefore: {
        nama: existing.nama,
        alamat: existing.alamat,
        kota: existing.kota,
        provinsi: existing.provinsi,
        zonaWaktu: existing.zonaWaktu,
        jamCheckIn: existing.jamCheckIn,
        jamCheckOut: existing.jamCheckOut,
        cutOffHariBisnis: existing.cutOffHariBisnis,
        telepon: existing.telepon,
        email: existing.email,
        rekeningTransfer: existing.rekeningTransfer,
        namaPenandatangan: existing.namaPenandatangan,
        lateCheckOutPct: existing.lateCheckOutPct,
        setoranRumusMode: existing.setoranRumusMode,
        kasAwalSetoran: existing.kasAwalSetoran,
        bukuTamuPrefix: existing.bukuTamuPrefix,
        bukuTamuZeroPad: existing.bukuTamuZeroPad,
        bukuTamuResetPeriod: existing.bukuTamuResetPeriod,
        bukuTamuStartingNumber: existing.bukuTamuStartingNumber,
      },
      dataAfter: {
        nama: updated.nama,
        alamat: updated.alamat,
        kota: updated.kota,
        provinsi: updated.provinsi,
        zonaWaktu: updated.zonaWaktu,
        jamCheckIn: updated.jamCheckIn,
        jamCheckOut: updated.jamCheckOut,
        cutOffHariBisnis: updated.cutOffHariBisnis,
        telepon: updated.telepon,
        email: updated.email,
        rekeningTransfer: updated.rekeningTransfer,
        namaPenandatangan: updated.namaPenandatangan,
        lateCheckOutPct: updated.lateCheckOutPct,
        setoranRumusMode: updated.setoranRumusMode,
        kasAwalSetoran: updated.kasAwalSetoran,
        bukuTamuPrefix: updated.bukuTamuPrefix,
        bukuTamuZeroPad: updated.bukuTamuZeroPad,
        bukuTamuResetPeriod: updated.bukuTamuResetPeriod,
        bukuTamuStartingNumber: updated.bukuTamuStartingNumber,
      },
      keterangan: `Memperbarui profil & pengaturan properti: ${updated.nama}`,
    })

    return NextResponse.json({ property: updated })
  } catch (err) {
    return handleApiError(err, 'PUT /api/properti')
  }
}
