import { prisma } from './prisma'
import type { Prisma } from '@prisma/client'

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'VOID'
  | 'LOGIN'
  | 'CLOSE_DAY'
  | 'REOPEN_DAY'
  | 'APPROVE'
  | 'REJECT'
  | 'EXPORT'
  | 'UNLOCK'
  | 'FAIL'
  | 'EXPIRE'
  | 'WAIVE'

type AuditLogParams = {
  userId: string
  aksi: AuditAction
  entitas: string
  entitasId?: string
  dataBefore?: Record<string, unknown>
  dataAfter?: Record<string, unknown>
  keterangan?: string
}

function toAuditLogData(params: AuditLogParams) {
  return {
    userId: params.userId,
    aksi: params.aksi,
    entitas: params.entitas,
    entitasId: params.entitasId,
    dataBefore: params.dataBefore ? JSON.stringify(params.dataBefore) : null,
    dataAfter: params.dataAfter ? JSON.stringify(params.dataAfter) : null,
    keterangan: params.keterangan,
  }
}

export async function createAuditLog(params: AuditLogParams) {
  return prisma.auditLog.create({
    data: toAuditLogData(params),
  })
}

export async function createAuditLogInTransaction(
  tx: Prisma.TransactionClient,
  params: AuditLogParams
) {
  return tx.auditLog.create({
    data: toAuditLogData(params),
  })
}
