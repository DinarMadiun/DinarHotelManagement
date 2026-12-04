import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import {
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import { projectReportResponse } from '@/lib/financial-fields'
import { calculateCashBasisSummary } from '@/lib/cash-basis'
import {
  addDaysStr,
  computeDailyMetrics,
  computePeriodMetrics,
  countRecurringOverlapDays,
  DailyMetrics,
  getDayBounds,
  getMonthBounds,
  isValidDateStr,
  isValidMonthStr,
} from '@/lib/daily-metrics'
import {
  getTodayWibBusinessDate,
  getUtcDateKey,
  getWibBusinessDayBounds,
} from '@/lib/wib-time'

async function getFlashForDate(
  dateStr: string,
  cutOffHariBisnis = '00:00'
): Promise<DailyMetrics & { isClosed: boolean; calcVersion?: string; cutOffJam?: string }> {
  const dateKey = getUtcDateKey(dateStr)
  const closed = await prisma.dailyClose.findUnique({
    where: { tanggalBisnis: dateKey },
  })

  if (closed && closed.status === 'CLOSED') {
    const totalPendapatan = Math.round(
      closed.pendapatanKamar + closed.pendapatanLain
    )
    const methodWindow =
      closed.calcVersion === 'LEGACY_UTC_V1'
        ? { isLegacyUtc: true }
        : { cutOffJam: closed.cutOffJam ?? cutOffHariBisnis }
    return {
      tanggal: dateStr,
      kamarTersedia: closed.kamarTersedia,
      kamarTerjual: closed.kamarTerjual,
      okupansi: closed.okupansi,
      adr: closed.adr,
      revpar: closed.revpar,
      pendapatanKamar: Math.round(closed.pendapatanKamar),
      pendapatanLain: Math.round(closed.pendapatanLain),
      totalPendapatan,
      totalPajak: Math.round(closed.totalPajak),
      totalServiceCharge: Math.round(closed.totalServiceCharge),
      biayaOperasional: Math.round(closed.biayaOperasional),
      biayaAlokasi: Math.round(closed.biayaAlokasi),
      komisiOta: Math.round(closed.komisiOta),
      totalBiaya: Math.round(closed.totalBiaya),
      labaOperasional: Math.round(closed.labaOperasional),
      labaKas: Math.round(closed.labaKas),
      uangMasuk: Math.round(closed.uangMasuk),
      uangMasukByMethod: await getMoneyReceivedByMethod(dateStr, methodWindow),
      uangKeluar: Math.round(closed.uangKeluar),
      posisiKas: Math.round(closed.posisiKas),
      isClosed: true,
      calcVersion: closed.calcVersion,
      cutOffJam: closed.cutOffJam ?? cutOffHariBisnis,
    }
  }

  const live = await computeDailyMetrics(dateStr)
  return { ...live, isClosed: false, calcVersion: 'WIB_CASH_V2', cutOffJam: cutOffHariBisnis }
}

async function getMoneyReceivedByMethod(
  dateStr: string,
  options: { isLegacyUtc?: boolean; cutOffJam?: string } = {}
): Promise<Record<string, number>> {
  const { dayStart, dayEnd } = options.isLegacyUtc
    ? {
        dayStart: new Date(`${dateStr}T00:00:00.000Z`),
        dayEnd: new Date(`${dateStr}T23:59:59.999Z`),
      }
    : getDayBounds(dateStr, options.cutOffJam ?? '00:00')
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

function stripProfitFields<T extends object>(
  obj: T,
  canViewProfit: boolean
): Partial<T> {
  if (canViewProfit) return obj
  const copy = { ...obj } as Record<string, unknown>
  delete copy.labaOperasional
  delete copy.labaKas
  delete copy.gop
  delete copy.labaBersihOperasional
  delete copy.labaDepartemen
  return copy as Partial<T>
}

export async function GET(request: NextRequest) {
  const auth = await authorizeApi('laporan.read')
  if (auth.error) return auth.error

  try {
    const property = await prisma.property.findFirst({
      select: { cutOffHariBisnis: true },
    })
    const cutOffHariBisnis = property?.cutOffHariBisnis ?? '00:00'
    const defaultTanggal = getTodayWibBusinessDate(cutOffHariBisnis)

    const { searchParams } = new URL(request.url)
    const unlocked = await isFinancialUnlocked(
      auth.user,
      request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
    )
    const canViewProfit = unlocked
    const tanggal = (
      unlocked ? searchParams.get('tanggal') || defaultTanggal : defaultTanggal
    ).slice(0, 10)
    if (!isValidDateStr(tanggal)) {
      return NextResponse.json(
        { error: 'Format tanggal tidak valid (gunakan YYYY-MM-DD)' },
        { status: 400 }
      )
    }

    const bulan = (
      unlocked ? searchParams.get('bulan') || tanggal.slice(0, 7) : tanggal.slice(0, 7)
    ).slice(0, 7)
    if (!isValidMonthStr(bulan)) {
      return NextResponse.json(
        { error: 'Format bulan tidak valid (gunakan YYYY-MM)' },
        { status: 400 }
      )
    }

    const yesterdayStr = addDaysStr(tanggal, -1)
    const { startStr: monthStartStr, endStr: monthEndStr } = getMonthBounds(bulan)

    // Untuk MTD & YTD: jika tanggal berada di bulan yang dipilih, cap sampai tanggal tersebut;
    // jika melihat bulan lain (mis. bulan lalu), hitung seluruh bulan tsb.
    const periodEndStr = tanggal.startsWith(bulan) ? tanggal : monthEndStr
    const yearStartStr = `${bulan.slice(0, 4)}-01-01`

    const { dayStart: monthStart } = getDayBounds(monthStartStr, cutOffHariBisnis)
    const { dayEnd: monthEnd } = getDayBounds(monthEndStr, cutOffHariBisnis)
    const { dayStart: monthNightStart } = getWibBusinessDayBounds(monthStartStr, '00:00')
    const { dayEnd: monthNightEnd } = getWibBusinessDayBounds(monthEndStr, '00:00')

    const [
      dailyFlash,
      yesterdayFlash,
      mtd,
      ytd,
      monthlyCharges,
      monthlyExpenses,
      monthlyRecurring,
    ] = await Promise.all([
      getFlashForDate(tanggal, cutOffHariBisnis),
      getFlashForDate(yesterdayStr, cutOffHariBisnis),
      computePeriodMetrics(monthStartStr, periodEndStr),
      computePeriodMetrics(yearStartStr, periodEndStr),
      prisma.folioCharge.findMany({
        where: {
          isVoid: false,
          tanggal: { gte: monthStart, lte: monthEnd },
        },
        select: {
          kategori: true,
          nominal: true,
          pajak: true,
          serviceCharge: true,
          total: true,
        },
      }),
      prisma.expense.findMany({
        where: {
          statusApproval: 'APPROVED',
          tanggal: { gte: monthStart, lte: monthEnd },
        },
        include: {
          category: {
            select: {
              id: true,
              nama: true,
              departemen: true,
              kodeUsali: true,
            },
          },
        },
      }),
      prisma.recurringExpense.findMany({
        where: {
          aktif: true,
          periodeAwal: { lte: monthNightEnd },
          periodeAkhir: { gte: monthNightStart },
        },
        include: {
          category: {
            select: {
              id: true,
              nama: true,
              departemen: true,
              kodeUsali: true,
            },
          },
        },
      }),
    ])
    const dailyFlashWithMethods = dailyFlash

    // Revenue by category
    const revMap = new Map<
      string,
      { kategori: string; nominal: number; pajak: number; serviceCharge: number; total: number; count: number }
    >()

    let revKamar = 0
    let revFnb = 0
    let revLainNonFnb = 0

    for (const c of monthlyCharges) {
      const nominal = Math.round(c.nominal)
      const pajak = Math.round(c.pajak)
      const serviceCharge = Math.round(c.serviceCharge)
      const total = Math.round(c.total)
      const existing = revMap.get(c.kategori) || {
        kategori: c.kategori,
        nominal: 0,
        pajak: 0,
        serviceCharge: 0,
        total: 0,
        count: 0,
      }
      existing.nominal += nominal
      existing.pajak += pajak
      existing.serviceCharge += serviceCharge
      existing.total += total
      existing.count += 1
      revMap.set(c.kategori, existing)

      if (c.kategori === 'KAMAR') {
        revKamar += nominal
      } else if (c.kategori === 'MAKAN' || c.kategori === 'MINIBAR' || c.kategori === 'FNB') {
        revFnb += nominal
      } else {
        revLainNonFnb += nominal
      }
    }

    const revenueByCategory = Array.from(revMap.values())
      .map((item) => ({
        ...item,
        nominal: Math.round(item.nominal),
        pajak: Math.round(item.pajak),
        serviceCharge: Math.round(item.serviceCharge),
        total: Math.round(item.total),
      }))
      .sort((a, b) => b.nominal - a.nominal)

    // Expense by category & USALI departemen
    const expCatMap = new Map<
      string,
      {
        categoryId: string
        nama: string
        departemen: string
        kodeUsali: string | null
        realisasi: number
        alokasi: number
        total: number
        count: number
      }
    >()

    const usaliExpenses: Record<string, number> = {
      KAMAR: 0,
      FNB: 0,
      TAK_TERDISTRIBUSI: 0,
      TETAP: 0,
    }

    for (const exp of monthlyExpenses) {
      const dept = exp.departemen || exp.category.departemen
      const nominal = Math.round(exp.nominal)
      if (exp.jenisBeban === 'OPERASIONAL') {
        usaliExpenses[dept] = (usaliExpenses[dept] ?? 0) + nominal
      }

      const existing = expCatMap.get(exp.categoryId) || {
        categoryId: exp.categoryId,
        nama: exp.category.nama,
        departemen: exp.category.departemen,
        kodeUsali: exp.category.kodeUsali,
        realisasi: 0,
        alokasi: 0,
        total: 0,
        count: 0,
      }
      existing.realisasi += nominal
      existing.total += nominal
      existing.count += 1
      expCatMap.set(exp.categoryId, existing)
    }

    for (const rec of monthlyRecurring) {
      const overlapDays = countRecurringOverlapDays(
        rec.periodeAwal,
        rec.periodeAkhir,
        monthStartStr,
        monthEndStr
      )
      if (overlapDays <= 0) continue

      const allocatedAmount = Math.round(rec.alokasiHarian * overlapDays)
      const dept = rec.category.departemen
      usaliExpenses[dept] = (usaliExpenses[dept] ?? 0) + allocatedAmount

      const existing = expCatMap.get(rec.categoryId) || {
        categoryId: rec.categoryId,
        nama: rec.category.nama,
        departemen: rec.category.departemen,
        kodeUsali: rec.category.kodeUsali,
        realisasi: 0,
        alokasi: 0,
        total: 0,
        count: 0,
      }
      existing.alokasi += allocatedAmount
      existing.total += allocatedAmount
      expCatMap.set(rec.categoryId, existing)
    }

    const expenseByCategory = Array.from(expCatMap.values())
      .map((item) => ({
        ...item,
        realisasi: Math.round(item.realisasi),
        alokasi: Math.round(item.alokasi),
        total: Math.round(item.total),
      }))
      .sort((a, b) => b.total - a.total)

    const totalPendapatanBulanan = Math.round(revKamar + revFnb + revLainNonFnb)
    const biayaKamar = Math.round(usaliExpenses.KAMAR ?? 0)
    const biayaFnb = Math.round(usaliExpenses.FNB ?? 0)
    const biayaDepartemen = Math.round(biayaKamar + biayaFnb)
    const biayaTakTerdistribusi = Math.round(usaliExpenses.TAK_TERDISTRIBUSI ?? 0)
    const biayaTetap = Math.round(usaliExpenses.TETAP ?? 0)
    const gop = Math.round(
      totalPendapatanBulanan - biayaDepartemen - biayaTakTerdistribusi
    )
    const labaBersihOperasional = Math.round(gop - biayaTetap)

    const usaliDepartemen = {
      KAMAR: stripProfitFields(
        {
          pendapatan: Math.round(revKamar),
          biaya: biayaKamar,
          labaDepartemen: Math.round(revKamar - biayaKamar),
        },
        canViewProfit
      ),
      FNB: stripProfitFields(
        {
          pendapatan: Math.round(revFnb),
          biaya: biayaFnb,
          labaDepartemen: Math.round(revFnb - biayaFnb),
        },
        canViewProfit
      ),
      LAINNYA: {
        pendapatan: Math.round(revLainNonFnb),
        biaya: 0,
      },
      TAK_TERDISTRIBUSI: {
        pendapatan: 0,
        biaya: biayaTakTerdistribusi,
      },
      TETAP: {
        pendapatan: 0,
        biaya: biayaTetap,
      },
    }

    const usaliMonthlyBase: Record<string, unknown> = {
      bulan,
      totalPendapatan: totalPendapatanBulanan,
      biayaDepartemen,
      biayaTakTerdistribusi,
      biayaTetap,
      totalBiaya: Math.round(biayaDepartemen + biayaTakTerdistribusi + biayaTetap),
      departemen: usaliDepartemen,
    }

    if (canViewProfit) {
      usaliMonthlyBase.gop = gop
      usaliMonthlyBase.labaBersihOperasional = labaBersihOperasional
    }

    return NextResponse.json(projectReportResponse({
      tanggal,
      bulan,
      canViewProfit,
      dailyFlash: stripProfitFields(dailyFlashWithMethods, canViewProfit),
      yesterdayFlash: stripProfitFields(yesterdayFlash, canViewProfit),
      mtd: stripProfitFields(mtd, canViewProfit),
      ytd: stripProfitFields(ytd, canViewProfit),
      usaliMonthly: usaliMonthlyBase,
      expenseByCategory,
      revenueByCategory,
    }, unlocked))
  } catch (err) {
    return handleApiError(err, 'GET /api/laporan')
  }
}
