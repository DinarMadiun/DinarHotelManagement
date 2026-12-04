import { NextRequest, NextResponse } from 'next/server'
import { GET as getReport } from '@/app/api/laporan/route'
import { authorizeApi } from '@/lib/api-utils'
import { createAuditLog } from '@/lib/audit'
import { buildMonthlyReportCsv, financialExportGate } from '@/lib/report-export'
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
  const gate = financialExportGate(
    unlocked,
    can(auth.user, 'laporan.read'),
    FINANCIAL_LOCKED_MESSAGE
  )
  if (gate) return gate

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
  const csv = buildMonthlyReportCsv(report)

  await createAuditLog({
    userId: auth.user.id,
    aksi: 'CREATE',
    entitas: 'ReportExport',
    keterangan: 'Ekspor laporan bulanan',
    dataAfter: { jenis: 'MONTHLY' },
  })

  const bulan = String(report.bulan)
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="laporan-bulanan-${bulan}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
