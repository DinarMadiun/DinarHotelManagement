-- Hotel Din.Ar — Milestone M2 Schema Rollback (PostgreSQL, Brief v3 + A1–A6 & D3–D6 Revisions)
-- Reverses prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql completely.
-- WARNING (DATA LOSS): Running this rollback DROPS "Kunjungan" (including ALL filled
-- "nomorBukuTamu" and "bukuTamuPeriode" values!), "Invoice", "SequenceCounter",
-- "RoomTypeTariff", "FinancialUnlockSession", "FinancialSecurityConfig", and the additive
-- columns on "Reservation", "Payment", "DailyClose", and "Property".
-- Always take a full backup before running rollback.sql.

BEGIN;

-- 1. Drop FinancialUnlockSession and FinancialSecurityConfig tables
DROP INDEX IF EXISTS "FinancialUnlockSession_userId_expiresAt_idx";
DROP TABLE IF EXISTS "FinancialUnlockSession";
DROP TABLE IF EXISTS "FinancialSecurityConfig";

-- 2. Drop Invoice partial/lookup indexes and table
DROP INDEX IF EXISTS "Invoice_paymentId_idx";
DROP INDEX IF EXISTS "Invoice_folioId_idx";
DROP INDEX IF EXISTS "Invoice_reservationId_idx";
DROP INDEX IF EXISTS "Invoice_kunjunganId_idx";
DROP INDEX IF EXISTS "Invoice_paymentId_tambahan_issued_key";
DROP INDEX IF EXISTS "Invoice_reservationId_utama_issued_key";
DROP INDEX IF EXISTS "Invoice_kunjunganId_utama_issued_key";
DROP TABLE IF EXISTS "Invoice";

-- 3. Drop generic SequenceCounter table
DROP TABLE IF EXISTS "SequenceCounter";

-- 4. Drop RoomTypeTariff index and table
DROP INDEX IF EXISTS "RoomTypeTariff_roomTypeId_berlakuSejak_idx";
DROP TABLE IF EXISTS "RoomTypeTariff";

-- 5. Drop DailyClose calculation-version columns and constraint
ALTER TABLE "DailyClose"
  DROP CONSTRAINT IF EXISTS "DailyClose_calcVersion_check";

ALTER TABLE "DailyClose"
  DROP COLUMN IF EXISTS "cutOffJam",
  DROP COLUMN IF EXISTS "calcVersion";

-- 6. Drop Payment multi-room allocation group index and column
DROP INDEX IF EXISTS "Payment_paymentGroupId_idx";

ALTER TABLE "Payment"
  DROP COLUMN IF EXISTS "paymentGroupId";

-- 7. Drop Reservation lookup index, constraints, and additive columns (must precede dropping Kunjungan)
DROP INDEX IF EXISTS "Reservation_kunjunganId_idx";

ALTER TABLE "Reservation"
  DROP CONSTRAINT IF EXISTS "Reservation_kunjunganId_fkey",
  DROP CONSTRAINT IF EXISTS "Reservation_lateCheckOutWaivedById_fkey",
  DROP CONSTRAINT IF EXISTS "Reservation_lateCheckOutWaived_check";

ALTER TABLE "Reservation"
  DROP COLUMN IF EXISTS "lateCheckOutWaivedById",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedAt",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedReason",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedFee",
  DROP COLUMN IF EXISTS "kunjunganId";

-- 8. Drop Kunjungan indexes and table (WARNING: drops all filled nomorBukuTamu values)
DROP INDEX IF EXISTS "Kunjungan_bukuTamuPeriode_nomorBukuTamu_key";
DROP INDEX IF EXISTS "Kunjungan_guestId_idx";
DROP TABLE IF EXISTS "Kunjungan";

-- 9. Drop Property constraints, restore cutOffHariBisnis default to '06:00', and drop additive columns
ALTER TABLE "Property"
  DROP CONSTRAINT IF EXISTS "Property_bukuTamuStartingNumber_check",
  DROP CONSTRAINT IF EXISTS "Property_bukuTamuResetPeriod_check",
  DROP CONSTRAINT IF EXISTS "Property_bukuTamuZeroPad_check",
  DROP CONSTRAINT IF EXISTS "Property_lateCheckOutGraceMinutes_check",
  DROP CONSTRAINT IF EXISTS "Property_lateCheckOutPct_check",
  DROP CONSTRAINT IF EXISTS "Property_lateCheckOutMode_check",
  DROP CONSTRAINT IF EXISTS "Property_earlyCheckInFeePerHour_check",
  DROP CONSTRAINT IF EXISTS "Property_maxGuestsPerRoom_check",
  DROP CONSTRAINT IF EXISTS "Property_over2RateMode_check";

ALTER TABLE "Property"
  ALTER COLUMN "cutOffHariBisnis" SET DEFAULT '06:00',
  DROP COLUMN IF EXISTS "bukuTamuStartingNumber",
  DROP COLUMN IF EXISTS "bukuTamuResetPeriod",
  DROP COLUMN IF EXISTS "bukuTamuZeroPad",
  DROP COLUMN IF EXISTS "bukuTamuPrefix",
  DROP COLUMN IF EXISTS "invoiceNumberPrefix",
  DROP COLUMN IF EXISTS "requireAddressForAllGuests",
  DROP COLUMN IF EXISTS "lateCheckOutFullNightAfterHour",
  DROP COLUMN IF EXISTS "lateCheckOutGraceMinutes",
  DROP COLUMN IF EXISTS "lateCheckOutPct",
  DROP COLUMN IF EXISTS "lateCheckOutMode",
  DROP COLUMN IF EXISTS "earlyCheckInFeePerHour",
  DROP COLUMN IF EXISTS "maxGuestsPerRoom",
  DROP COLUMN IF EXISTS "childrenCountTowardOver2",
  DROP COLUMN IF EXISTS "over2RateMode",
  DROP COLUMN IF EXISTS "namaPenandatangan",
  DROP COLUMN IF EXISTS "rekeningTransfer";

COMMIT;
