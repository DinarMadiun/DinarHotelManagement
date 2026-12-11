-- Rollback for 20261210000000_guest_soft_delete
-- WARNING: soft-deleted guests become visible again in Data Tamu after rollback.

BEGIN;

DROP INDEX IF EXISTS "Guest_deletedAt_idx";

ALTER TABLE "Guest" DROP COLUMN IF EXISTS "deletedAt";

COMMIT;
