-- Hotel Din.Ar — Milestone M2 Schema Rollback (PostgreSQL, Consolidated Work Order + Final Review)
-- Reverses prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql completely.
-- WARNING (DATA LOSS): Running this rollback DROPS "Kunjungan" (including ALL filled
-- "nomorBukuTamu" and "bukuTamuPeriode" values!), "ImportBatch", "ImportMappingTemplate",
-- "SequenceCounter", "RoomTypeTariff", "LoginAttemptLog", "LoginThrottle",
-- "FinancialUnlockSession", "FinancialSecurityConfig", and the additive columns on
-- "Guest", "Reservation", "Folio", "FolioCharge", "Payment", "DailyClose", and "Property".
-- Always take a full backup before running rollback.sql.

BEGIN;

-- 1. Drop FinancialUnlockSession and FinancialSecurityConfig
DROP INDEX IF EXISTS "FinancialUnlockSession_userId_expiresAt_idx";
DROP TABLE IF EXISTS "FinancialUnlockSession";
DROP TABLE IF EXISTS "FinancialSecurityConfig";

-- 2. Drop LoginAttemptLog and LoginThrottle
DROP INDEX IF EXISTS "LoginThrottle_updatedAt_idx";
DROP INDEX IF EXISTS "LoginAttemptLog_unknownUsernameHash_createdAt_idx";
DROP INDEX IF EXISTS "LoginAttemptLog_userId_createdAt_idx";
DROP INDEX IF EXISTS "LoginAttemptLog_createdAt_idx";
DROP TABLE IF EXISTS "LoginAttemptLog";
DROP TABLE IF EXISTS "LoginThrottle";

-- 3. Drop SequenceCounter
DROP TABLE IF EXISTS "SequenceCounter";

-- 4. Drop RoomTypeTariff
DROP INDEX IF EXISTS "RoomTypeTariff_roomTypeId_berlakuSejak_idx";
DROP TABLE IF EXISTS "RoomTypeTariff";

-- 5. Drop DailyClose constraints and additive columns
ALTER TABLE "DailyClose"
  DROP CONSTRAINT IF EXISTS "DailyClose_setoran_consistency_check",
  DROP CONSTRAINT IF EXISTS "DailyClose_calcVersion_check";

ALTER TABLE "DailyClose"
  DROP COLUMN IF EXISTS "catatanSetoran",
  DROP COLUMN IF EXISTS "selisihKas",
  DROP COLUMN IF EXISTS "kasFisikHitung",
  DROP COLUMN IF EXISTS "kasDiharapkan",
  DROP COLUMN IF EXISTS "cutOffJam",
  DROP COLUMN IF EXISTS "calcVersion";

-- 6. Drop Payment, FolioCharge, Folio, Reservation, Guest additive indexes, FKs, and columns (must precede Kunjungan & ImportBatch)
DROP INDEX IF EXISTS "Payment_importBatchId_idx";
DROP INDEX IF EXISTS "Payment_paymentGroupId_idx";
ALTER TABLE "Payment"
  DROP CONSTRAINT IF EXISTS "Payment_importBatchId_fkey",
  DROP COLUMN IF EXISTS "importBatchId",
  DROP COLUMN IF EXISTS "paymentGroupId";

DROP INDEX IF EXISTS "FolioCharge_importBatchId_idx";
ALTER TABLE "FolioCharge"
  DROP CONSTRAINT IF EXISTS "FolioCharge_importBatchId_fkey",
  DROP COLUMN IF EXISTS "importBatchId";

DROP INDEX IF EXISTS "Folio_importBatchId_idx";
ALTER TABLE "Folio"
  DROP CONSTRAINT IF EXISTS "Folio_importBatchId_fkey",
  DROP COLUMN IF EXISTS "importBatchId";

DROP INDEX IF EXISTS "Reservation_importBatchId_idx";
DROP INDEX IF EXISTS "Reservation_kunjunganId_idx";
ALTER TABLE "Reservation"
  DROP CONSTRAINT IF EXISTS "Reservation_lateCheckOutWaivedById_fkey",
  DROP CONSTRAINT IF EXISTS "Reservation_lateCheckOutWaived_check",
  DROP CONSTRAINT IF EXISTS "Reservation_importBatchId_fkey",
  DROP CONSTRAINT IF EXISTS "Reservation_kunjunganId_fkey",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedById",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedAt",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedReason",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedFee",
  DROP COLUMN IF EXISTS "importBatchId",
  DROP COLUMN IF EXISTS "kunjunganId";

DROP INDEX IF EXISTS "Guest_importBatchId_idx";
ALTER TABLE "Guest"
  DROP CONSTRAINT IF EXISTS "Guest_importBatchId_fkey",
  DROP COLUMN IF EXISTS "tamuLangganan",
  DROP COLUMN IF EXISTS "importBatchId";

-- 7. Drop Kunjungan (WARNING: drops all filled nomorBukuTamu values)
DROP INDEX IF EXISTS "Kunjungan_bukuTamuPeriode_nomorBukuTamu_key";
DROP INDEX IF EXISTS "Kunjungan_importBatchId_idx";
DROP INDEX IF EXISTS "Kunjungan_guestId_idx";
DROP TABLE IF EXISTS "Kunjungan";

-- 8. Drop ImportBatch and ImportMappingTemplate
DROP INDEX IF EXISTS "ImportBatch_fileHash_sheetName_idx";
DROP TABLE IF EXISTS "ImportBatch";
DROP TABLE IF EXISTS "ImportMappingTemplate";

-- 9. Drop Property constraints, restore cutOffHariBisnis default to '06:00', and drop additive columns
ALTER TABLE "Property"
  DROP CONSTRAINT IF EXISTS "Property_kasAwalSetoran_check",
  DROP CONSTRAINT IF EXISTS "Property_setoranRumusMode_check",
  DROP CONSTRAINT IF EXISTS "Property_bukuTamuStartingNumber_check",
  DROP CONSTRAINT IF EXISTS "Property_bukuTamuResetPeriod_check",
  DROP CONSTRAINT IF EXISTS "Property_bukuTamuZeroPad_check",
  DROP CONSTRAINT IF EXISTS "Property_lateCheckOutPct_check",
  DROP CONSTRAINT IF EXISTS "Property_earlyCheckInFeePerHour_check",
  DROP CONSTRAINT IF EXISTS "Property_maxGuestsPerRoom_check",
  DROP CONSTRAINT IF EXISTS "Property_over2RateMode_check";

ALTER TABLE "Property"
  ALTER COLUMN "cutOffHariBisnis" SET DEFAULT '06:00',
  DROP COLUMN IF EXISTS "kasAwalSetoran",
  DROP COLUMN IF EXISTS "setoranRumusMode",
  DROP COLUMN IF EXISTS "bukuTamuStartingNumber",
  DROP COLUMN IF EXISTS "bukuTamuResetPeriod",
  DROP COLUMN IF EXISTS "bukuTamuZeroPad",
  DROP COLUMN IF EXISTS "bukuTamuPrefix",
  DROP COLUMN IF EXISTS "requireAddressForAllGuests",
  DROP COLUMN IF EXISTS "lateCheckOutPct",
  DROP COLUMN IF EXISTS "earlyCheckInFeePerHour",
  DROP COLUMN IF EXISTS "maxGuestsPerRoom",
  DROP COLUMN IF EXISTS "childrenCountTowardOver2",
  DROP COLUMN IF EXISTS "over2RateMode",
  DROP COLUMN IF EXISTS "namaPenandatangan",
  DROP COLUMN IF EXISTS "rekeningTransfer";

ALTER TABLE "User"
  DROP COLUMN IF EXISTS "sessionVersion",
  DROP COLUMN IF EXISTS "mustChangePassword";

COMMIT;
