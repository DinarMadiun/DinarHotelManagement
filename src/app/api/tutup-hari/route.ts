import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'
import { requireSameOrigin } from '@/lib/csrf'
import { calculateTaxAndService } from '@/lib/calculations'
import {
  projectBlindDailyClose,
  projectDayCloseResponse,
  projectDailyCloseResponse,
} from '@/lib/financial-fields'
import {
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import {
  computeDailyMetrics,
  getDayBounds,
  getTodayWIB,
  isValidDateStr,
} from '@/lib/daily-metrics'
import {
  getTodayWibBusinessDate,
  extractWibWallClock,
  getUtcDateKey,
  getWibBusinessDayBounds,
} from '@/lib/wib-time'
import { discountForStayNight } from '@/lib/reservation-pricing'
import {
  calculateCashBasisSummary,
  calculateCashVariance,
  calculateExpectedCashForMode,
} from '@/lib/cash-basis'

const USER_PUBLIC_SELECT = {
  id: true,
  nama: true,
  username: true,
}

function parseCashAmount(value: unknown): number | null {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && !value.trim())
  ) {
    return null
  }
  const parsed = Number(value)
  const rounded = Math.round(parsed)
  return Number.isSafeInteger(rounded) && rounded >= 0 ? rounded : null
}

function parseCashNote(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string' || value.length > 2000) return null
  return value.trim() || null
}

function isValidCashNote(value: unknown): boolean {
  return value == null || value === '' || (typeof value === 'string' && value.length <= 2000)
}

async function getExpectedCashForDate(
  dayStart: Date,
  dayEnd: Date,
  propertyConfig?: { setoranRumusMode?: string | null; kasAwalSetoran?: number | null } | null
): Promise<number> {
  const [property, payments, expenses] = await Promise.all([
    propertyConfig !== undefined
      ? Promise.resolve(propertyConfig)
      : prisma.property.findFirst({
          select: { setoranRumusMode: true, kasAwalSetoran: true },
        }),
    prisma.payment.findMany({
      where: {
        isVoid: false,
        metode: 'TUNAI',
        tanggal: { gte: dayStart, lte: dayEnd },
      },
      select: { nominal: true },
    }),
    prisma.expense.findMany({
      where: {
        statusApproval: 'APPROVED',
        metodeBayar: { in: ['TUNAI', 'KAS_KECIL'] },
        tanggal: { gte: dayStart, lte: dayEnd },
      },
      select: { metodeBayar: true, nominal: true },
    }),
  ])

  const tunaiReceipts = payments.reduce(
    (sum, payment) => Math.round(sum + Math.round(payment.nominal)),
    0
  )
  let tunaiExpenses = 0
  let pettyCashExpenses = 0
  for (const expense of expenses) {
    const nominal = Math.round(expense.nominal)
    if (expense.metodeBayar === 'KAS_KECIL') {
      pettyCashExpenses = Math.round(pettyCashExpenses + nominal)
    } else {
      tunaiExpenses = Math.round(tunaiExpenses + nominal)
    }
  }

  return calculateExpectedCashForMode({
    mode: property?.setoranRumusMode ?? 'TUNAI_MIN_TUNAI_EXPENSE',
    openingBalance: Math.round(property?.kasAwalSetoran ?? 0),
    tunaiReceipts,
    tunaiExpenses,
    pettyCashExpenses,
  })
}

async function getClosedCloseMethodTotals(
  tanggal: string,
  calcVersion: string | null,
  cutOffJam: string | null,
  currentCutOff = '00:00'
): Promise<Record<string, number>> {
  if (calcVersion !== 'WIB_CASH_V2') return {}

  const { dayStart, dayEnd } = getDayBounds(
    tanggal,
    cutOffJam ?? currentCutOff
  )

  const payments = await prisma.payment.findMany({
    where: {
      isVoid: false,
      metode: { not: 'DIBAYAR_OTA' },
      tanggal: { gte: dayStart, lte: dayEnd },
    },
    select: { metode: true, nominal: true, isVoid: true },
  })
  return calculateCashBasisSummary(payments, []).uangMasukByMethod
}

export async function GET(request: NextRequest) {
  const auth = await authorizeApi('tutup-hari.read')
  if (auth.error) return auth.error

  try {
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    const property = await prisma.property.findFirst({
      select: {
        cutOffHariBisnis: true,
        setoranRumusMode: true,
        kasAwalSetoran: true,
      },
    })
    const cutOffJam = property?.cutOffHariBisnis ?? '00:00'
    const defaultTanggal = getTodayWibBusinessDate(cutOffJam)

    const { searchParams } = new URL(request.url)
    const tanggal = (
      unlocked ? searchParams.get('tanggal') || defaultTanggal : defaultTanggal
    ).slice(0, 10)

    if (!isValidDateStr(tanggal)) {
      return NextResponse.json(
        { error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD)' },
        { status: 400 }
      )
    }

    const dateKey = getUtcDateKey(tanggal)
    const { dayStart, dayEnd } = getDayBounds(tanggal, cutOffJam)
    const { dayEnd: nightEnd } = getWibBusinessDayBounds(tanggal, '00:00')

    const [history, existingClose, pendingCheckOuts] = await Promise.all([
      prisma.dailyClose.findMany({
        orderBy: { tanggalBisnis: 'desc' },
        take: 30,
        include: {
          closedBy: { select: USER_PUBLIC_SELECT },
        },
      }),
      prisma.dailyClose.findUnique({
        where: { tanggalBisnis: dateKey },
        include: {
          closedBy: { select: USER_PUBLIC_SELECT },
        },
      }),
      prisma.reservation.findMany({
        where: {
          status: 'CHECKED_IN',
          tanggalCheckOut: { lte: nightEnd },
        },
        include: {
          guest: { select: { id: true, nama: true, telepon: true } },
          room: { select: { id: true, nomor: true } },
          folio: {
            select: {
              id: true,
              nomorFolio: true,
              totalCharge: true,
              totalPayment: true,
              balance: true,
            },
          },
        },
        orderBy: { tanggalCheckOut: 'asc' },
      }),
    ])

    let previewMetrics
    let kasDiharapkan: number | null

    if (existingClose?.status === 'CLOSED') {
      const closedMethods = await getClosedCloseMethodTotals(
        tanggal,
        existingClose.calcVersion,
        existingClose.cutOffJam,
        cutOffJam
      )
      const totalPendapatan = Math.round(
        existingClose.pendapatanKamar + existingClose.pendapatanLain
      )
      previewMetrics = {
        tanggal,
        kamarTersedia: existingClose.kamarTersedia,
        kamarTerjual: existingClose.kamarTerjual,
        okupansi: existingClose.okupansi,
        adr: existingClose.adr,
        revpar: existingClose.revpar,
        pendapatanKamar: Math.round(existingClose.pendapatanKamar),
        pendapatanLain: Math.round(existingClose.pendapatanLain),
        totalPendapatan,
        totalPajak: Math.round(existingClose.totalPajak),
        totalServiceCharge: Math.round(existingClose.totalServiceCharge),
        biayaOperasional: Math.round(existingClose.biayaOperasional),
        biayaAlokasi: Math.round(existingClose.biayaAlokasi),
        komisiOta: Math.round(existingClose.komisiOta),
        totalBiaya: Math.round(existingClose.totalBiaya),
        labaOperasional: Math.round(existingClose.labaOperasional),
        labaKas: Math.round(existingClose.labaKas),
        uangMasuk: Math.round(existingClose.uangMasuk),
        uangMasukByMethod: closedMethods,
        uangKeluar: Math.round(existingClose.uangKeluar),
        posisiKas: Math.round(existingClose.posisiKas),
      }
      kasDiharapkan =
        existingClose.kasDiharapkan == null
          ? null
          : Math.round(existingClose.kasDiharapkan)
    } else {
      const [liveMetrics, expectedCash] = await Promise.all([
        computeDailyMetrics(tanggal),
        getExpectedCashForDate(dayStart, dayEnd, property),
      ])
      previewMetrics = liveMetrics
      kasDiharapkan = expectedCash
    }

    const uangMasukByMethod = previewMetrics.uangMasukByMethod
    return NextResponse.json(projectDayCloseResponse({
      tanggal,
      history,
      preview: {
        ...previewMetrics,
        uangMasukByMethod,
        kasDiharapkan,
        kasAktual: existingClose?.kasFisikHitung ?? null,
        selisihKas: existingClose?.selisihKas ?? null,
        catatanSetoran: existingClose?.catatanSetoran ?? null,
        status: existingClose?.status ?? 'OPEN',
        dailyClose:
          existingClose?.status === 'CLOSED' || unlocked
            ? existingClose
            : null,
      },
      pendingCheckOuts,
    }, unlocked))
  } catch (err) {
    return handleApiError(err, 'GET /api/tutup-hari')
  }
}

export async function POST(request: NextRequest) {
  const csrfError = requireSameOrigin(request)
  if (csrfError) return csrfError

  const { user, error } = await authorizeApi('tutup-hari.write')
  if (error) return error

  try {
    const unlocked = await isFinancialUnlocked(
      user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    const body = await request.json()
    const action = typeof body.action === 'string' ? body.action : 'CLOSE'
    const property = await prisma.property.findFirst({
      select: {
        cutOffHariBisnis: true,
        setoranRumusMode: true,
        kasAwalSetoran: true,
      },
    })
    const cutOffJam = property?.cutOffHariBisnis ?? '00:00'
    const defaultTanggal = getTodayWibBusinessDate(cutOffJam)

    const tanggal = (
      typeof body.tanggal === 'string' && body.tanggal.trim()
        ? body.tanggal.trim()
        : defaultTanggal || getTodayWIB()
    ).slice(0, 10)

    if (!isValidDateStr(tanggal)) {
      return NextResponse.json(
        { error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD)' },
        { status: 400 }
      )
    }

    const dateKey = getUtcDateKey(tanggal)
    const { dayStart, dayEnd } = getDayBounds(tanggal, cutOffJam)
    const { dayEnd: nightEnd } = getWibBusinessDayBounds(tanggal, '00:00')

    if (action === 'REOPEN') {
      if (!unlocked) {
        return NextResponse.json(
          { error: FINANCIAL_LOCKED_MESSAGE },
          { status: 403 }
        )
      }
      const reopenAuth = await authorizeApi('tutup-hari.reopen')
      if (reopenAuth.error) return reopenAuth.error

      const alasan = typeof body.alasan === 'string' ? body.alasan.trim() : ''
      if (!alasan) {
        return NextResponse.json(
          { error: 'Alasan buka kembali hari bisnis wajib diisi' },
          { status: 400 }
        )
      }

      const existing = await prisma.dailyClose.findUnique({
        where: { tanggalBisnis: dateKey },
      })

      if (!existing || existing.status !== 'CLOSED') {
        return NextResponse.json(
          { error: `Hari bisnis tanggal ${tanggal} belum ditutup` },
          { status: 400 }
        )
      }

      const updated = await prisma.dailyClose.update({
        where: { id: existing.id },
        data: {
          status: 'OPEN',
          reopenAlasan: alasan,
          reopenAt: new Date(),
        },
        include: {
          closedBy: { select: USER_PUBLIC_SELECT },
        },
      })

      await createAuditLog({
        userId: reopenAuth.user.id,
        aksi: 'REOPEN_DAY',
        entitas: 'DailyClose',
        entitasId: updated.id,
        dataBefore: { status: existing.status },
        dataAfter: { status: updated.status, reopenAlasan: alasan },
        keterangan: `Buka kembali hari bisnis ${tanggal}: ${alasan}`,
      })

      return NextResponse.json({ dailyClose: updated })
    }

    if (action === 'REVIEW_VARIANCE' || action === 'ADJUST_SETORAN') {
      if (!unlocked) {
        return NextResponse.json({ error: FINANCIAL_LOCKED_MESSAGE }, { status: 403 })
      }
      const existing = await prisma.dailyClose.findUnique({
        where: { tanggalBisnis: dateKey },
      })
      if (!existing || existing.status !== 'CLOSED') {
        return NextResponse.json(
          { error: 'Hari bisnis harus ditutup sebelum meninjau selisih kas.' },
          { status: 400 }
        )
      }

      if (action === 'REVIEW_VARIANCE') {
        await createAuditLog({
          userId: user.id,
          aksi: 'UPDATE',
          entitas: 'DailyClose',
          entitasId: existing.id,
          dataAfter: {
            tindakan: 'REVIEW_CASH_VARIANCE',
            tanggalBisnis: tanggal,
            kasDiharapkan: existing.kasDiharapkan,
            kasFisikHitung: existing.kasFisikHitung,
            selisihKas: existing.selisihKas,
          },
          keterangan: `Meninjau selisih kas tutup hari ${tanggal}`,
        })
        return NextResponse.json({ dailyClose: projectDailyCloseResponse(existing, true) })
      }

      const kasAktual = parseCashAmount(body.kasAktual)
      const catatanSetoran = parseCashNote(body.catatanSetoran)
      if (kasAktual === null) {
        return NextResponse.json(
          { error: 'Jumlah kas fisik wajib berupa Rupiah bulat yang tidak negatif.' },
          { status: 400 }
        )
      }
      if (!isValidCashNote(body.catatanSetoran)) {
        return NextResponse.json(
          { error: 'Catatan setoran harus berupa teks maksimal 2000 karakter.' },
          { status: 400 }
        )
      }
      const kasDiharapkan =
        existing.calcVersion === 'LEGACY_UTC_V1'
          ? existing.kasDiharapkan == null
            ? null
            : Math.round(existing.kasDiharapkan)
          : await getExpectedCashForDate(dayStart, dayEnd, property)
      if (kasDiharapkan === null) {
        return NextResponse.json(
          {
            error:
              'Kas yang diharapkan tidak tersedia pada penutupan lama. Buka kembali dan tutup ulang hari bisnis untuk menghitung ulang.',
          },
          { status: 409 }
        )
      }
      const selisihKas = calculateCashVariance(kasAktual, kasDiharapkan)
      const updated = await prisma.dailyClose.update({
        where: { id: existing.id },
        data: { kasDiharapkan, kasFisikHitung: kasAktual, selisihKas, catatanSetoran },
        include: { closedBy: { select: USER_PUBLIC_SELECT } },
      })
      await createAuditLog({
        userId: user.id,
        aksi: 'UPDATE',
        entitas: 'DailyClose',
        entitasId: updated.id,
        dataBefore: {
          kasDiharapkan: existing.kasDiharapkan,
          kasFisikHitung: existing.kasFisikHitung,
          selisihKas: existing.selisihKas,
          catatanSetoran: existing.catatanSetoran,
        },
        dataAfter: {
          tindakan: 'ADJUST_CASH_DEPOSIT',
          kasDiharapkan,
          kasFisikHitung: kasAktual,
          selisihKas,
          catatanSetoran,
        },
        keterangan: `Menyesuaikan setoran kas tutup hari ${tanggal}`,
      })
      return NextResponse.json({ dailyClose: updated })
    }

    if (action !== 'CLOSE') {
      return NextResponse.json({ error: 'Aksi tutup hari tidak valid.' }, { status: 400 })
    }

    const kasAktual = parseCashAmount(body.kasAktual)
    const catatanSetoran = parseCashNote(body.catatanSetoran)
    if (kasAktual === null) {
      return NextResponse.json(
        { error: 'Jumlah kas fisik wajib berupa Rupiah bulat yang tidak negatif.' },
        { status: 400 }
      )
    }
    if (!isValidCashNote(body.catatanSetoran)) {
      return NextResponse.json(
        { error: 'Catatan setoran harus berupa teks maksimal 2000 karakter.' },
        { status: 400 }
      )
    }

    // Close Day
    const existing = await prisma.dailyClose.findUnique({
      where: { tanggalBisnis: dateKey },
    })

    if (existing?.status === 'CLOSED') {
      return NextResponse.json(
        {
          error: `Hari bisnis tanggal ${tanggal} sudah ditutup. Buka kembali terlebih dahulu jika ingin menutup ulang.`,
        },
        { status: 400 }
      )
    }

    const postRoomCharges = body.postRoomCharges !== false
    let postedChargesCount = 0

    if (postRoomCharges) {
      const checkedInReservations = await prisma.reservation.findMany({
          where: {
            status: 'CHECKED_IN',
            tanggalCheckIn: { lte: nightEnd },
            tanggalCheckOut: { gt: nightEnd },
          },
          include: {
            room: { select: { nomor: true } },
            folio: {
              include: {
                charges: {
                  where: {
                    kategori: 'KAMAR',
                    isVoid: false,
                    tanggal: { gte: dayStart, lte: dayEnd },
                  },
                  select: { id: true },
                },
              },
            },
          },
        })

      await prisma.$transaction(async (tx) => {
        for (const res of checkedInReservations) {
          if (res.folio && res.folio.charges.length > 0) {
            continue
          }

          let folio = res.folio
          if (!folio) {
            const createdFolio = await tx.folio.create({
              data: {
                reservationId: res.id,
                status: 'OPEN',
              },
            })
            folio = { ...createdFolio, charges: [] }
          }

          const checkInDate = extractWibWallClock(res.tanggalCheckIn).dateStr
          const nightIndex = Math.round(
            (Date.parse(`${tanggal}T00:00:00Z`) -
              Date.parse(`${checkInDate}T00:00:00Z`)) /
              (24 * 60 * 60 * 1000)
          )
          const discount = discountForStayNight(
            Math.round(res.diskonNominal ?? 0),
            res.jumlahMalam,
            nightIndex
          )
          const taxResult = calculateTaxAndService({
            baseAmount: Math.max(0, Math.round(res.tarifPerMalam) - discount),
            pajakDaerahPct: 0,
            serviceChargePct: 0,
            modeHarga: 'EXCLUSIVE',
          })

          await tx.folioCharge.create({
            data: {
              folioId: folio.id,
              tanggal: dayStart,
              kategori: 'KAMAR',
              deskripsi: `Biaya Kamar ${res.room?.nomor ?? '-'} (${tanggal})`,
              nominal: taxResult.subtotal,
              pajak: taxResult.pajak,
              serviceCharge: taxResult.serviceCharge,
              total: taxResult.total,
              createdById: user.id,
            },
          })

          const [chargeAgg, paymentAgg] = await Promise.all([
            tx.folioCharge.aggregate({
              where: { folioId: folio.id, isVoid: false },
              _sum: { total: true },
            }),
            tx.payment.aggregate({
              where: { folioId: folio.id, isVoid: false },
              _sum: { nominal: true },
            }),
          ])

          const totalCharge = Math.round(chargeAgg._sum.total ?? 0)
          const totalPayment = Math.round(paymentAgg._sum.nominal ?? 0)

          await tx.folio.update({
            where: { id: folio.id },
            data: {
              totalCharge,
              totalPayment,
              balance: Math.round(totalCharge - totalPayment),
            },
          })

          postedChargesCount++
        }
      })
    }

    const metrics = await computeDailyMetrics(tanggal)
    const kasDiharapkan = await getExpectedCashForDate(dayStart, dayEnd, property)
    const selisihKas = calculateCashVariance(kasAktual, kasDiharapkan)
    const closedAt = new Date()

    const dailyClose = await prisma.dailyClose.upsert({
      where: { tanggalBisnis: dateKey },
      create: {
        tanggalBisnis: dateKey,
        status: 'CLOSED',
        calcVersion: 'WIB_CASH_V2',
        cutOffJam,
        kasDiharapkan,
        kasFisikHitung: kasAktual,
        selisihKas,
        catatanSetoran,
        kamarTersedia: metrics.kamarTersedia,
        kamarTerjual: metrics.kamarTerjual,
        okupansi: metrics.okupansi,
        adr: metrics.adr,
        revpar: metrics.revpar,
        pendapatanKamar: metrics.pendapatanKamar,
        pendapatanLain: metrics.pendapatanLain,
        totalPajak: metrics.totalPajak,
        totalServiceCharge: metrics.totalServiceCharge,
        totalBiaya: metrics.totalBiaya,
        biayaOperasional: metrics.biayaOperasional,
        biayaAlokasi: metrics.biayaAlokasi,
        komisiOta: metrics.komisiOta,
        labaOperasional: metrics.labaOperasional,
        labaKas: metrics.labaKas,
        uangMasuk: metrics.uangMasuk,
        uangKeluar: metrics.uangKeluar,
        posisiKas: metrics.posisiKas,
        closedById: user.id,
        closedAt,
      },
      update: {
        status: 'CLOSED',
        calcVersion: 'WIB_CASH_V2',
        cutOffJam,
        kasDiharapkan,
        kasFisikHitung: kasAktual,
        selisihKas,
        catatanSetoran,
        kamarTersedia: metrics.kamarTersedia,
        kamarTerjual: metrics.kamarTerjual,
        okupansi: metrics.okupansi,
        adr: metrics.adr,
        revpar: metrics.revpar,
        pendapatanKamar: metrics.pendapatanKamar,
        pendapatanLain: metrics.pendapatanLain,
        totalPajak: metrics.totalPajak,
        totalServiceCharge: metrics.totalServiceCharge,
        totalBiaya: metrics.totalBiaya,
        biayaOperasional: metrics.biayaOperasional,
        biayaAlokasi: metrics.biayaAlokasi,
        komisiOta: metrics.komisiOta,
        labaOperasional: metrics.labaOperasional,
        labaKas: metrics.labaKas,
        uangMasuk: metrics.uangMasuk,
        uangKeluar: metrics.uangKeluar,
        posisiKas: metrics.posisiKas,
        closedById: user.id,
        closedAt,
      },
      include: {
        closedBy: { select: USER_PUBLIC_SELECT },
      },
    })

    await createAuditLog({
      userId: user.id,
      aksi: 'CLOSE_DAY',
      entitas: 'DailyClose',
      entitasId: dailyClose.id,
      dataAfter: {
        tanggalBisnis: tanggal,
        status: 'CLOSED',
        okupansi: metrics.okupansi,
        totalPendapatan: metrics.totalPendapatan,
        totalBiaya: metrics.totalBiaya,
        labaOperasional: metrics.labaOperasional,
        kasDiharapkan,
        kasFisikHitung: kasAktual,
        selisihKas,
        catatanSetoran,
        postedChargesCount,
      },
      keterangan: `Tutup hari bisnis ${tanggal} (${postedChargesCount} tagihan kamar diposting)`,
    })

    if (!unlocked) {
      return NextResponse.json(projectBlindDailyClose(dailyClose), { status: 201 })
    }
    return NextResponse.json(
      { dailyClose, postedChargesCount },
      { status: 201 }
    )
  } catch (err) {
    return handleApiError(err, 'POST /api/tutup-hari')
  }
}
