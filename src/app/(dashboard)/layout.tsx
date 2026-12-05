import { redirect } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth'
import { getPropertyDisplayName } from '@/lib/property-branding'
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

  const propertyName = await getPropertyDisplayName()
  return (
    <DashboardShell user={user} propertyName={propertyName}>
      {children}
    </DashboardShell>
  )
}
