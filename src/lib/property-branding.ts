import { prisma } from './prisma'

export const DEFAULT_PROPERTY_NAME = 'Hotel Din.Ar'

export function resolvePropertyName(rawName: string | null | undefined): string {
  const trimmed = typeof rawName === 'string' ? rawName.trim() : ''
  return trimmed || DEFAULT_PROPERTY_NAME
}

export async function getPropertyDisplayName(): Promise<string> {
  try {
    const property = await prisma.property.findFirst({
      select: { nama: true },
    })
    return resolvePropertyName(property?.nama)
  } catch {
    return DEFAULT_PROPERTY_NAME
  }
}
