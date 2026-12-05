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
import {
  formatRupiah,
  formatTanggalWaktuWib,
  terbilangRupiah,
} from '@/lib/format'
import { formatBukuTamuDisplay } from '@/lib/sequence-number'
import { extractWibWallClock } from '@/lib/wib-time'
import { resolvePropertyName } from '@/lib/property-branding'
import { formatPaymentMethodLabel } from '@/lib/cash-basis'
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
        namaPenandatangan: true,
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
          orderBy: { room: { nomor: 'asc' } },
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
            diskonNominal: true,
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
  const reservations = (receipt.reservations as Array<{
    id: string
    kodeBooking: string
    tanggalCheckIn: Date
    tanggalCheckOut: Date
    status: string
    actualCheckIn: Date | null
    actualCheckOut: Date | null
    diskonNominal: number | null
    room: { nomor: string; roomType?: { nama: string } } | null
    folio: {
      totalCharge: number
      totalPayment: number
      balance: number
      charges: Array<{ id: string; kategori: string; deskripsi: string; total: number }>
      payments: Array<{ id: string; metode: string; nominal: number }>
    } | null
  }>).sort((a, b) =>
    (a.room?.nomor ?? '').localeCompare(b.room?.nomor ?? '', 'id-ID', { numeric: true })
  )
  const safePropertyName = resolvePropertyName(
    typeof safeProperty.nama === 'string' ? safeProperty.nama : null
  )
  const signerName =
    typeof safeProperty.namaPenandatangan === 'string'
      ? safeProperty.namaPenandatangan.trim()
      : ''
  const totalCharge = Math.round(
    reservations.reduce((sum, reservation) => sum + Math.round(reservation.folio?.totalCharge ?? 0), 0)
  )
  const totalPaid = Math.round(
    reservations.reduce((sum, reservation) => sum + Math.round(reservation.folio?.totalPayment ?? 0), 0)
  )
  const totalDue = Math.round(totalCharge - totalPaid)
  const paymentMethods = Array.from(
    new Set(
      reservations.flatMap((reservation) =>
        (reservation.folio?.payments ?? []).map((payment) => payment.metode)
      )
    )
  )
  function scheduledWibTime(date: Date, hhmm: string): Date {
    const dateStr = extractWibWallClock(date).dateStr
    return new Date(`${dateStr}T${hhmm}:00+07:00`)
  }

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-6 text-slate-900 print:max-w-none">
      <div className="flex justify-end print:hidden">
        <PrintButton />
      </div>
      <header className="border-b border-slate-300 pb-4 text-center">
        <h1 className="text-2xl font-bold">{safePropertyName}</h1>
        <p>{String(safeProperty.alamat ?? '')}</p>
        <p>Telepon: {String(safeProperty.telepon ?? '-')}</p>
        <p className="mt-2 text-sm">
          Check-in {String(safeProperty.jamCheckIn ?? '')} WIB · Check-out{' '}
          {String(safeProperty.jamCheckOut ?? '')} WIB · Late check-out{' '}
          {Number(safeProperty.lateCheckOutPct ?? 10)}%
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold">Kuitansi Tamu</h2>
        <p>Nama: {String(safeGuest.nama ?? '-')}</p>
        <p>
          Buku Tamu No.:{' '}
          {formatBukuTamuDisplay(
            typeof safeVisit.nomorBukuTamu === 'number' ? safeVisit.nomorBukuTamu : null
          )}
        </p>
        <p>Alamat: {String(safeGuest.alamat ?? '-')}</p>
        <p>
          Kamar: {reservations.map((reservation) => reservation.room?.nomor ?? '-').join(', ')}
        </p>
      </section>

      {reservations.map((reservation) => (
        <section key={reservation.id} className="space-y-3 border-t border-slate-200 pt-4">
          <div>
            <h3 className="font-semibold">
              Kamar {reservation.room?.nomor ?? '-'} · {reservation.kodeBooking}
            </h3>
            <p className="text-sm text-slate-600">
              Check-in WIB:{' '}
              {formatTanggalWaktuWib(
                reservation.actualCheckIn ??
                  scheduledWibTime(reservation.tanggalCheckIn, String(safeProperty.jamCheckIn ?? '14:00'))
              )}
              {' · '}Check-out WIB:{' '}
              {formatTanggalWaktuWib(
                reservation.actualCheckOut ??
                  scheduledWibTime(reservation.tanggalCheckOut, String(safeProperty.jamCheckOut ?? '12:00'))
              )}
            </p>
            {reservation.diskonNominal && reservation.diskonNominal > 0 && (
              <p className="text-sm text-rose-700">
                Potongan harga: -{formatRupiah(reservation.diskonNominal)} (sudah diperhitungkan pada biaya kamar)
              </p>
            )}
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
                    <td className="py-2">
                      {charge.deskripsi}
                      {charge.kategori === 'LATE_CHECKOUT' ? ' · Late check-out' : ''}
                    </td>
                    <td className="py-2 text-right">{formatRupiah(charge.total)}</td>
                  </tr>
                ))}
                {(reservation.folio?.payments ?? []).map((payment) => (
                  <tr key={payment.id} className="border-b text-emerald-700">
                    <td className="py-2">Pembayaran · {formatPaymentMethodLabel(payment.metode)}</td>
                    <td className="py-2 text-right">-{formatRupiah(payment.nominal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      <section className="space-y-2 border-t border-slate-300 pt-4">
        <dl className="ml-auto grid max-w-sm grid-cols-2 gap-2 text-sm">
          <dt>Total tagihan</dt>
          <dd className="text-right">{formatRupiah(totalCharge)}</dd>
          <dt>Total terbayar</dt>
          <dd className="text-right">{formatRupiah(totalPaid)}</dd>
          <dt className="font-semibold">Sisa tagihan</dt>
          <dd className="text-right font-semibold">{formatRupiah(totalDue)}</dd>
          <dt>Metode pembayaran</dt>
          <dd className="text-right">
            {paymentMethods.length
              ? paymentMethods.map((method) => formatPaymentMethodLabel(method)).join(', ')
              : '-'}
          </dd>
        </dl>
        <p className="text-right text-sm italic">
          Terbilang: {terbilangRupiah(totalCharge)}
        </p>
        {signerName && (
          <div className="pt-8 flex justify-end">
            <div className="text-center text-sm min-w-48">
              <p className="text-slate-600">Hormat kami,</p>
              <div className="h-14" />
              <p className="font-semibold border-t border-slate-300 pt-1">{signerName}</p>
            </div>
          </div>
        )}
      </section>
    </main>
  )
}
