import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeApi, handleApiError } from '@/lib/api-utils'
import { projectExpenseCategoryOptions } from '@/lib/financial-fields'

export async function GET() {
  const auth = await authorizeApi('pengeluaran.write')
  if (auth.error) return auth.error

  try {
    const categories = await prisma.expenseCategory.findMany({
      where: { aktif: true },
      orderBy: { nama: 'asc' },
      select: { id: true, nama: true },
    })
    return NextResponse.json({
      categories: projectExpenseCategoryOptions(categories),
    })
  } catch (err) {
    return handleApiError(err, 'GET /api/pengeluaran/categories')
  }
}
