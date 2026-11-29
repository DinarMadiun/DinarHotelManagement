-- Hotel Din.Ar — Milestone M2 Schema Rollback (PostgreSQL)
-- Reverses prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql completely.

BEGIN;

-- 1. Drop Invoice partial/lookup indexes and table
DROP INDEX IF EXISTS "Invoice_folioId_idx";
DROP INDEX IF EXISTS "Invoice_reservationId_idx";
DROP INDEX IF EXISTS "Invoice_folioId_issued_key";
DROP INDEX IF EXISTS "Invoice_reservationId_issued_key";
DROP TABLE IF EXISTS "Invoice";

-- 2. Drop InvoiceCounter table
DROP TABLE IF EXISTS "InvoiceCounter";

-- 3. Drop RoomTypeTariff index and table
DROP INDEX IF EXISTS "RoomTypeTariff_roomTypeId_berlakuSejak_idx";
DROP TABLE IF EXISTS "RoomTypeTariff";

-- 4. Drop Property constraints and additive columns
ALTER TABLE "Property"
  DROP CONSTRAINT IF EXISTS "Property_lateCheckOutPct_check",
  DROP CONSTRAINT IF EXISTS "Property_lateCheckOutMode_check",
  DROP CONSTRAINT IF EXISTS "Property_earlyCheckInFeePerHour_check",
  DROP CONSTRAINT IF EXISTS "Property_maxGuestsPerRoom_check",
  DROP CONSTRAINT IF EXISTS "Property_over2RateMode_check";

ALTER TABLE "Property"
  DROP COLUMN IF EXISTS "invoiceNumberPrefix",
  DROP COLUMN IF EXISTS "requireAddressForAllGuests",
  DROP COLUMN IF EXISTS "lateCheckOutPct",
  DROP COLUMN IF EXISTS "lateCheckOutMode",
  DROP COLUMN IF EXISTS "earlyCheckInFeePerHour",
  DROP COLUMN IF EXISTS "maxGuestsPerRoom",
  DROP COLUMN IF EXISTS "childrenCountTowardOver2",
  DROP COLUMN IF EXISTS "over2RateMode",
  DROP COLUMN IF EXISTS "namaPenandatangan",
  DROP COLUMN IF EXISTS "rekeningTransfer";

COMMIT;
