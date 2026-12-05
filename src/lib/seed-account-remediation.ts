import bcrypt from 'bcryptjs'
import { isKnownSeedDefaultPassword } from './auth'

export interface SeedRemediationUserRow {
  id: string
  username: string
  aktif: boolean
  passwordHash: string
}

export interface SeedRemediationStore {
  listUsers(): Promise<SeedRemediationUserRow[]>
  deactivateUsers(userIds: string[]): Promise<void>
}

export interface AuditSeedAccountsOptions {
  legacySeedPassword: string
  apply?: boolean
  keepUsernames?: string[]
  allowZeroActiveUsers?: boolean
}

export interface AuditSeedAccountsResult {
  mode: 'DRY_RUN' | 'APPLIED'
  totalActiveUsers: number
  matchedActiveUsernames: string[]
  keptActiveOnSeedPassword: string[]
  deactivatedUsernames: string[]
}

/**
 * Audits active User accounts whose passwordHash still matches the legacy seed password
 * via bcrypt.compare. Dry-run by default; never returns or logs passwords or hashes.
 */
export async function auditAndSecureSeedAccounts(
  store: SeedRemediationStore,
  options: AuditSeedAccountsOptions
): Promise<AuditSeedAccountsResult> {
  const candidate = options.legacySeedPassword ?? ''
  if (!candidate) {
    throw new Error('LEGACY_SEED_PASSWORD must be provided in the environment.')
  }

  const matchesSeedDigest = await isKnownSeedDefaultPassword(candidate)
  if (!matchesSeedDigest) {
    throw new Error('Provided LEGACY_SEED_PASSWORD does not match the known seed password digest.')
  }

  const keepSet = new Set(
    (options.keepUsernames ?? []).map((u) => u.trim()).filter((u) => u.length > 0)
  )

  const allUsers = await store.listUsers()
  const activeUsers = allUsers.filter((u) => u.aktif)

  const matchedUsers: SeedRemediationUserRow[] = []
  for (const user of activeUsers) {
    const stillDefault = await bcrypt.compare(candidate, user.passwordHash)
    if (stillDefault) {
      matchedUsers.push(user)
    }
  }

  const matchedActiveUsernames = matchedUsers.map((u) => u.username)
  const keptActiveOnSeedPassword = matchedUsers
    .filter((u) => keepSet.has(u.username))
    .map((u) => u.username)
  const targetsToDeactivate = matchedUsers.filter((u) => !keepSet.has(u.username))

  if (!options.apply) {
    return {
      mode: 'DRY_RUN',
      totalActiveUsers: activeUsers.length,
      matchedActiveUsernames,
      keptActiveOnSeedPassword,
      deactivatedUsernames: [],
    }
  }

  const remainingActiveCount = activeUsers.length - targetsToDeactivate.length
  if (remainingActiveCount <= 0 && !options.allowZeroActiveUsers) {
    throw new Error(
      'Aborted: deactivating all matched accounts would leave 0 active users. Rotate at least one admin password first or pass --keep <username> and change its password immediately.'
    )
  }

  if (targetsToDeactivate.length > 0) {
    await store.deactivateUsers(targetsToDeactivate.map((u) => u.id))
  }

  return {
    mode: 'APPLIED',
    totalActiveUsers: activeUsers.length,
    matchedActiveUsernames,
    keptActiveOnSeedPassword,
    deactivatedUsernames: targetsToDeactivate.map((u) => u.username),
  }
}
