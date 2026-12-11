-- Hotel Din.Ar — Guest soft-delete (additive)
-- Adds Guest."deletedAt" so a guest with stay history can be hidden from Data Tamu
-- and guest search while Reservation / Kunjungan / Folio history stays intact.
-- Raw SQL workflow ONLY: NEVER mix with `prisma migrate deploy` or `prisma db push`.
-- Idempotent: safe to re-run.

BEGIN;

ALTER TABLE "Guest" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Guest_deletedAt_idx" ON "Guest"("deletedAt");

COMMIT;
