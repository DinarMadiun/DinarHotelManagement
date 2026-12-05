import { getPropertyDisplayName } from '@/lib/property-branding'
import LoginForm from '@/components/LoginForm'

export const dynamic = 'force-dynamic'

export default async function LoginPage() {
  const propertyName = await getPropertyDisplayName()
  return <LoginForm propertyName={propertyName} />
}
