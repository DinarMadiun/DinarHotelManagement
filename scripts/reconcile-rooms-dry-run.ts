/**
 * Strictly READ-ONLY Dry-Run Room Reconciliation Script for Hotel Din.Ar (R2).
 *
 * Status: NOT RUN automatically. Run manually ONLY when approved:
 *   pnpm tsx scripts/reconcile-rooms-dry-run.ts
 *
 * Guarantees:
 * - Performs SELECT queries only (findMany). Never inserts, updates, or deletes any rows.
 * - Never selects, logs, or prints any guest personal data (PII).
 */

import { PrismaClient } from '@prisma/client'
import {
  buildRoomReconciliationReport,
  ExistingRoomSnapshot,
} from '../src/lib/room-reconciliation'

async function runDryRun() {
  const prisma = new PrismaClient()
  try {
    const rooms = await prisma.room.findMany({
      select: {
        nomor: true,
        status: true,
        aktif: true,
        roomType: {
          select: {
            nama: true,
          },
        },
        reservations: {
          select: {
            status: true,
          },
        },
      },
      orderBy: { nomor: 'asc' },
    })

    const snapshots: ExistingRoomSnapshot[] = rooms.map((r) => ({
      nomor: r.nomor,
      roomTypeName: r.roomType.nama,
      status: r.status,
      aktif: r.aktif,
      totalReservations: r.reservations.length,
      activeReservations: r.reservations.filter((res) =>
        ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN'].includes(res.status)
      ).length,
    }))

    const report = buildRoomReconciliationReport(snapshots)

    console.log('=== HOTEL DIN.AR ROOM RECONCILIATION (DRY RUN — NO WRITES) ===')
    console.log(`Existing DB rooms   : ${snapshots.length}`)
    console.log(`Exact matches       : ${report.matches.length}`)
    console.log(`Type mismatches     : ${report.typeMismatches.length}`)
    console.log(`Missing target rooms: ${report.missing.length}`)
    console.log(`Extra DB rooms      : ${report.extras.length}`)
    console.log(`Rooms w/ bookings   : ${report.roomsWithReservations.length}`)
    console.log(JSON.stringify(report, null, 2))
  } finally {
    await prisma.$disconnect()
  }
}

runDryRun().catch((err) => {
  console.error('Dry-run room reconciliation failed:', err instanceof Error ? err.message : err)
  process.exit(1)
})
