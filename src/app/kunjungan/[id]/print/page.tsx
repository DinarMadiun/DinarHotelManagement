import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { getCurrentUser } from '@/lib/auth'
import { can } from '@/lib/permissions'
import {
  FINANCIAL_UNLOCK_COOKIE,
  isFinancialUnlocked,
} from '@/lib/financial-unlock'
import { projectVisitReceipt } from '@/lib/financial-fields'
import { formatRupiah, formatTanggalPendek } from '@/lib/format'
import PrintButton from '@/components/PrintButton'

export default async function VisitPrintPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const user = await getCurrentUser()
  if (!user) redirect('/login')
  if (user.mustChangePassword) redirect('/ganti-password')
  if (!can(user, 'reservasi.read')) notFound()

  const cookieStore = await cookies()
  await isFinancialUnlocked(
    user,
    cookieStore.get(FINANCIAL_UNLOCK_COOKIE)?.value
  )

  const { id } = await params
  const [property, visit] = await Promise.all([
    prisma.property.findFirst({
      select: {
        nama: true,
        alamat: true,
        telepon: true,
        jamCheckIn: true,
        jamCheckOut: true,
        lateCheckOutPct: true,
      },
    }),
    prisma.kunjungan.findUnique({
      where: { id },
      select: {
        id: true,
        nomorBukuTamu: true,
        createdAt: true,
        catatan: true,
        guest: {
          select: {
            id: true,
            nama: true,
            telepon: true,
            email: true,
            kewarganegaraan: true,
            kotaAsal: true,
            alamat: true,
          },
        },
        reservations: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            kodeBooking: true,
            tanggalCheckIn: true,
            tanggalCheckOut: true,
            jumlahMalam: true,
            jumlahDewasa: true,
            jumlahAnak: true,
            status: true,
            actualCheckIn: true,
            actualCheckOut: true,
            tarifPerMalam: true,
            totalTarif: true,
            totalPajak: true,
            totalServiceCharge: true,
            totalKeseluruhan: true,
            lateCheckOut: true,
            biayaTambahan: true,
            room: { select: { nomor: true, roomType: { select: { nama: true } } } },
            folio: {
              select: {
                id: true,
                nomorFolio: true,
                totalCharge: true,
                totalPayment: true,
                balance: true,
                charges: {
                  where: { isVoid: false },
                  orderBy: { tanggal: 'asc' },
                  select: {
                    id: true,
                    tanggal: true,
                    kategori: true,
                    deskripsi: true,
                    nominal: true,
                    pajak: true,
                    serviceCharge: true,
                    total: true,
                  },
                },
                payments: {
                  where: { isVoid: false },
                  orderBy: { tanggal: 'asc' },
                  select: {
                    id: true,
                    tanggal: true,
                    metode: true,
                    nominal: true,
                  },
                },
              },
            },
          },
        },
      },
    }),
  ])

  if (!property || !visit) notFound()
  const receipt = projectVisitReceipt({
    property,
    guest: visit.guest,
    kunjungan: visit,
    reservations: visit.reservations,
  })

  function getRecord(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new TypeError('The projected visit receipt is invalid.')
    }
    return value as Record<string, unknown>
  }

  const safeProperty = getRecord(receipt.property)
  const safeGuest = getRecord(receipt.guest)
  const safeVisit = getRecord(receipt.kunjungan)
  const reservations = receipt.reservations as Array<{
    id: string
    kodeBooking: string
    tanggalCheckIn: Date
    tanggalCheckOut: Date
    status: string
    room: { nomor: string; roomType?: { nama: string } } | null
    folio: {
      totalCharge: number
      totalPayment: number
      balance: number
      charges: Array<{ id: string; deskripsi: string; total: number }>
      payments: Array<{ id: string; metode: string; nominal: number }>
    } | null
  }>

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6 text-slate-900">
      <div className="flex justify-end print:hidden">
        <PrintButton />
      </div>
      <header className="border-b border-slate-300 pb-4 text-center">
        <h1 className="text-2xl font-bold">{String(safeProperty.nama ?? '')}</h1>
        <p>{String(safeProperty.alamat ?? '')}</p>
        <p>Telepon: {String(safeProperty.telepon ?? '-')}</p>
        <p className="mt-2 text-sm">
          Check-in {String(safeProperty.jamCheckIn ?? '')} · Check-out{' '}
          {String(safeProperty.jamCheckOut ?? '')} · Late check-out{' '}
          {String(safeProperty.lateCheckOutPct ?? 0)}%
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold">Kuitansi Tamu</h2>
        <p>Nama: {String(safeGuest.nama ?? '-')}</p>
        <p>Nomor buku tamu: {String(safeVisit.nomorBukuTamu ?? '-')}</p>
        <p>
          Tanggal kunjungan:{' '}
          {formatTanggalPendek(String(safeVisit.createdAt ?? ''))}
        </p>
      </section>

      {reservations.map((reservation) => (
        <section key={reservation.id} className="space-y-3 border-t border-slate-200 pt-4">
          <div>
            <h3 className="font-semibold">
              Kamar {reservation.room?.nomor ?? '-'} · {reservation.kodeBooking}
            </h3>
            <p className="text-sm text-slate-600">
              {formatTanggalPendek(String(reservation.tanggalCheckIn))} –{' '}
              {formatTanggalPendek(String(reservation.tanggalCheckOut))} · {reservation.status}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="py-2">Rincian</th>
                  <th className="py-2 text-right">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {(reservation.folio?.charges ?? []).map((charge) => (
                  <tr key={charge.id} className="border-b">
                    <td className="py-2">{charge.deskripsi}</td>
                    <td className="py-2 text-right">{formatRupiah(charge.total)}</td>
                  </tr>
                ))}
                {(reservation.folio?.payments ?? []).map((payment) => (
                  <tr key={payment.id} className="border-b text-emerald-700">
                    <td className="py-2">Pembayaran · {payment.metode.replace(/_/g, ' ')}</td>
                    <td className="py-2 text-right">-{formatRupiah(payment.nominal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto grid max-w-sm grid-cols-2 gap-2 text-sm">
            <dt>Total tagihan</dt>
            <dd className="text-right">{formatRupiah(reservation.folio?.totalCharge ?? 0)}</dd>
            <dt>Total terbayar</dt>
            <dd className="text-right">{formatRupiah(reservation.folio?.totalPayment ?? 0)}</dd>
            <dt className="font-semibold">Sisa tagihan</dt>
            <dd className="text-right font-semibold">
              {formatRupiah(reservation.folio?.balance ?? 0)}
            </dd>
          </dl>
        </section>
      ))}
    </main>
  )
}
