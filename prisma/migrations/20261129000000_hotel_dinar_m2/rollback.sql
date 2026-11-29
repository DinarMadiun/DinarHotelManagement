-- Hotel Din.Ar — Milestone M2 Schema Rollback (PostgreSQL, Brief v3 + Q1 & Additions)
-- Reverses prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql completely.

BEGIN;

-- 1. Drop FinancialUnlockSession and FinancialSecurityConfig tables
DROP INDEX IF EXISTS "FinancialUnlockSession_userId_expiresAt_idx";
DROP TABLE IF EXISTS "FinancialUnlockSession";
DROP TABLE IF EXISTS "FinancialSecurityConfig";

-- 2. Drop Invoice partial/lookup indexes and table
DROP INDEX IF EXISTS "Invoice_folioId_idx";
DROP INDEX IF EXISTS "Invoice_reservationId_idx";
DROP INDEX IF EXISTS "Invoice_folioId_jenis_issued_key";
DROP INDEX IF EXISTS "Invoice_reservationId_jenis_issued_key";
DROP TABLE IF EXISTS "Invoice";

-- 3. Drop generic SequenceCounter table
DROP TABLE IF EXISTS "SequenceCounter";

-- 4. Drop RoomTypeTariff index and table
DROP INDEX IF EXISTS "RoomTypeTariff_roomTypeId_berlakuSejak_idx";
DROP TABLE IF EXISTS "RoomTypeTariff";

-- 5. Drop Reservation partial unique index, constraints, and additive columns
DROP INDEX IF EXISTS "Reservation_bukuTamuPeriode_nomorBukuTamu_key";

ALTER TABLE "Reservation"
  DROP CONSTRAINT IF EXISTS "Reservation_lateCheckOutWaivedById_fkey",
  DROP CONSTRAINT IF EXISTS "Reservation_lateCheckOutWaived_check";

ALTER TABLE "Reservation"
  DROP COLUMN IF EXISTS "lateCheckOutWaivedById",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedAt",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedReason",
  DROP COLUMN IF EXISTS "lateCheckOutWaivedFee",
  DROP COLUMN IF EXISTS "bukuTamuPeriode",
  DROP COLUMN IF EXISTS "nomorBukuTamu";

-- 6. Drop Property constraints and additive columns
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
