import { NextRequest, NextResponse } from 'next/server'
import { GET as getReport } from '@/app/api/laporan/route'
import { authorizeApi } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'
import {
  FINANCIAL_LOCKED_MESSAGE,
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import { can } from '@/lib/permissions'

export async function GET(request: NextRequest) {
  const auth = await authorizeApi()
  if (auth.error) return auth.error

  const unlocked = await isFinancialUnlocked(
    auth.user,
    request.cookies.get(FINANCIAL_UNLOCK_COOKIE)?.value
  )
  if (!unlocked) {
    return NextResponse.json({ error: FINANCIAL_LOCKED_MESSAGE }, { status: 403 })
  }
  if (!can(auth.user, 'laporan.read')) {
    return NextResponse.json({ error: 'Akses ditolak.' }, { status: 403 })
  }

  const reportResponse = await getReport(request)
  if (!reportResponse.ok) return reportResponse

  const report: unknown = await reportResponse.json()
  if (
    typeof report !== 'object' ||
    report === null ||
    !('canViewProfit' in report) ||
    report.canViewProfit !== true ||
    !('bulan' in report) ||
    !('mtd' in report) ||
    !('ytd' in report) ||
    !('usaliMonthly' in report) ||
    !('expenseByCategory' in report) ||
    !('revenueByCategory' in report)
  ) {
    return NextResponse.json({ error: FINANCIAL_LOCKED_MESSAGE }, { status: 403 })
  }
  const payload = {
    bulan: report.bulan,
    mtd: report.mtd,
    ytd: report.ytd,
    usaliMonthly: report.usaliMonthly,
    expenseByCategory: report.expenseByCategory,
    revenueByCategory: report.revenueByCategory,
  }

  await createAuditLog({
    userId: auth.user.id,
    aksi: 'CREATE',
    entitas: 'ReportExport',
    keterangan: 'Ekspor laporan bulanan',
    dataAfter: { jenis: 'MONTHLY' },
  })

  return new NextResponse(JSON.stringify(payload), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="laporan-bulanan.json"',
      'Cache-Control': 'no-store',
    },
  })
}
