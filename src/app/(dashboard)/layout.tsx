import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import DashboardShell from '@/components/DashboardShell'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const user = await getCurrentUser()
  if (!user) {
    redirect('/login')
  }
  if (user.mustChangePassword) {
    redirect('/ganti-password')
  }

  return <DashboardShell user={user}>{children}</DashboardShell>
}
