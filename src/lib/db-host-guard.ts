/**
 * Enforces explicit target-host confirmation (CONFIRM_DB_HOST) for manual database scripts
 * so operator/dry-run CLI tools never run against an unintended host.
 */
export function assertConfirmedDbHost(
  env: Record<string, string | undefined> = process.env
): string {
  const connUrl = env.DIRECT_URL?.trim() || env.DATABASE_URL?.trim() || ''
  if (!connUrl) {
    throw new Error('DIRECT_URL or DATABASE_URL must be set in the environment.')
  }

  let targetHost: string
  try {
    targetHost = new URL(connUrl).hostname
  } catch {
    throw new Error('Failed to parse hostname from DIRECT_URL / DATABASE_URL.')
  }

  const confirmedHost = env.CONFIRM_DB_HOST?.trim() ?? ''
  if (!confirmedHost || confirmedHost !== targetHost) {
    throw new Error(
      `Refusing to connect: target DB host "${targetHost}" does not match CONFIRM_DB_HOST="${confirmedHost}".`
    )
  }

  return targetHost
}
