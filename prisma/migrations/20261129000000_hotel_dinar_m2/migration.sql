-- Hotel Din.Ar — Milestone M2 Additive Schema Migration (PostgreSQL, Consolidated Work Order + Final Review)
-- Status: NOT RUN against any database. Test on an empty scratch DB and a restored backup copy first.
-- IMPORTANT (NON-IDEMPOTENT): Do NOT run this migration twice against the same database.
-- Raw SQL workflow ONLY: NEVER mix with `prisma migrate deploy` or `prisma db push`.
-- All TIMESTAMP(3) columns store UTC instants (evaluated in Asia/Jakarta WIB in application logic).
-- All DOUBLE PRECISION money columns store whole-Rupiah integers rounded at calculation/IO boundaries.
-- Zero PostgreSQL ENUM types are created or altered; all status/mode columns use TEXT + CHECK constraints.

BEGIN;

-- 1. Additive settings & open-rule columns on Property (A1, A2, A3, A4, D6, R4, R6)
ALTER TABLE "User"
  ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Property"
  ALTER COLUMN "cutOffHariBisnis" SET DEFAULT '00:00',
  ADD COLUMN "rekeningTransfer" TEXT,
  ADD COLUMN "namaPenandatangan" TEXT,
  ADD COLUMN "over2RateMode" TEXT NOT NULL DEFAULT 'REPLACEMENT',
  ADD COLUMN "childrenCountTowardOver2" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "maxGuestsPerRoom" INTEGER,
  ADD COLUMN "earlyCheckInFeePerHour" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "lateCheckOutPct" DOUBLE PRECISION NOT NULL DEFAULT 10,
  ADD COLUMN "requireAddressForAllGuests" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "bukuTamuPrefix" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "bukuTamuZeroPad" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "bukuTamuResetPeriod" TEXT NOT NULL DEFAULT 'YEARLY',
  ADD COLUMN "bukuTamuStartingNumber" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "setoranRumusMode" TEXT NOT NULL DEFAULT 'TUNAI_MIN_TUNAI_EXPENSE',
  ADD COLUMN "kasAwalSetoran" DOUBLE PRECISION NOT NULL DEFAULT 0;

ALTER TABLE "Property"
  ADD CONSTRAINT "Property_over2RateMode_check"
    CHECK ("over2RateMode" IN ('REPLACEMENT', 'SURCHARGE')),
  ADD CONSTRAINT "Property_maxGuestsPerRoom_check"
    CHECK ("maxGuestsPerRoom" IS NULL OR "maxGuestsPerRoom" >= 1),
  ADD CONSTRAINT "Property_earlyCheckInFeePerHour_check"
    CHECK ("earlyCheckInFeePerHour" >= 0),
  ADD CONSTRAINT "Property_lateCheckOutPct_check"
    CHECK ("lateCheckOutPct" >= 0),
  ADD CONSTRAINT "Property_bukuTamuZeroPad_check"
    CHECK ("bukuTamuZeroPad" >= 0 AND "bukuTamuZeroPad" <= 12),
  ADD CONSTRAINT "Property_bukuTamuResetPeriod_check"
    CHECK ("bukuTamuResetPeriod" IN ('YEARLY', 'MONTHLY', 'NEVER')),
  ADD CONSTRAINT "Property_bukuTamuStartingNumber_check"
    CHECK ("bukuTamuStartingNumber" >= 1),
  ADD CONSTRAINT "Property_setoranRumusMode_check"
    CHECK ("setoranRumusMode" IN ('TUNAI_MIN_TUNAI_EXPENSE', 'TUNAI_MIN_CASH_AND_PETTY_EXPENSE', 'TUNAI_GROSS')),
  ADD CONSTRAINT "Property_kasAwalSetoran_check"
    CHECK ("kasAwalSetoran" >= 0);

-- 2. Legacy Excel import tracking tables: ImportMappingTemplate & ImportBatch (C2a, C2d, Item 7)
CREATE TABLE "ImportMappingTemplate" (
  "id" TEXT NOT NULL,
  "nama" TEXT NOT NULL,
  "sheetName" TEXT,
  "headerRowIndex" INTEGER NOT NULL DEFAULT 1,
  "mappingJson" TEXT NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportMappingTemplate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ImportMappingTemplate_nama_key" UNIQUE ("nama"),
  CONSTRAINT "ImportMappingTemplate_headerRowIndex_check" CHECK ("headerRowIndex" >= 1),
  CONSTRAINT "ImportMappingTemplate_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "ImportBatch" (
  "id" TEXT NOT NULL,
  "fileHash" TEXT NOT NULL,
  "sheetName" TEXT NOT NULL,
  "mappingName" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "totalRowsRead" INTEGER NOT NULL DEFAULT 0,
  "importedRowCount" INTEGER NOT NULL DEFAULT 0,
  "skippedDuplicateCount" INTEGER NOT NULL DEFAULT 0,
  "needsReviewCount" INTEGER NOT NULL DEFAULT 0,
  "summaryJson" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'COMMITTED',
  "rolledBackAt" TIMESTAMP(3),
  "rolledBackById" TEXT,
  "rollbackReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ImportBatch_counts_nonnegative_check" CHECK (
    "totalRowsRead" >= 0
    AND "importedRowCount" >= 0
    AND "skippedDuplicateCount" >= 0
    AND "needsReviewCount" >= 0
  ),
  CONSTRAINT "ImportBatch_status_check" CHECK ("status" IN ('COMMITTED', 'ROLLED_BACK')),
  CONSTRAINT "ImportBatch_rollback_fields_check" CHECK (
    ("status" = 'COMMITTED' AND "rolledBackAt" IS NULL AND "rolledBackById" IS NULL AND "rollbackReason" IS NULL)
    OR
    ("status" = 'ROLLED_BACK' AND "rolledBackAt" IS NOT NULL AND "rolledBackById" IS NOT NULL AND "rollbackReason" IS NOT NULL AND length(btrim("rollbackReason")) > 0)
  ),
  CONSTRAINT "ImportBatch_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ImportBatch_rolledBackById_fkey"
    FOREIGN KEY ("rolledBackById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "ImportBatch_fileHash_sheetName_idx"
  ON "ImportBatch"("fileHash", "sheetName");

-- 3. Additive visit entity "Kunjungan" for 1..N room stays sharing ONE integer Buku Tamu No. & Visit Print View (A1, D3, D4, C2d)
CREATE TABLE "Kunjungan" (
  "id" TEXT NOT NULL,
  "guestId" TEXT NOT NULL,
  "nomorBukuTamu" INTEGER,
  "bukuTamuPeriode" TEXT,
  "catatan" TEXT,
  "importBatchId" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Kunjungan_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Kunjungan_nomorBukuTamu_positive_check"
    CHECK ("nomorBukuTamu" IS NULL OR "nomorBukuTamu" >= 1),
  CONSTRAINT "Kunjungan_guestId_fkey"
    FOREIGN KEY ("guestId") REFERENCES "Guest"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Kunjungan_importBatchId_fkey"
    FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Kunjungan_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "Kunjungan_guestId_idx"
  ON "Kunjungan"("guestId");

CREATE INDEX "Kunjungan_importBatchId_idx"
  ON "Kunjungan"("importBatchId");

CREATE UNIQUE INDEX "Kunjungan_bukuTamuPeriode_nomorBukuTamu_key"
  ON "Kunjungan"(COALESCE("bukuTamuPeriode", 'ALL'), "nomorBukuTamu")
  WHERE "nomorBukuTamu" IS NOT NULL;

-- 4. Additive columns on Guest, Reservation, Folio, FolioCharge, Payment (A1, C2, D3, C2d, Item 7)
ALTER TABLE "Guest"
  ADD COLUMN "importBatchId" TEXT,
  ADD COLUMN "tamuLangganan" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Guest"
  ADD CONSTRAINT "Guest_importBatchId_fkey"
    FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Guest_importBatchId_idx"
  ON "Guest"("importBatchId");

ALTER TABLE "Reservation"
  ADD COLUMN "kunjunganId" TEXT,
  ADD COLUMN "importBatchId" TEXT,
  ADD COLUMN "lateCheckOutWaivedFee" DOUBLE PRECISION,
  ADD COLUMN "lateCheckOutWaivedReason" TEXT,
  ADD COLUMN "lateCheckOutWaivedAt" TIMESTAMP(3),
  ADD COLUMN "lateCheckOutWaivedById" TEXT;

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_kunjunganId_fkey"
    FOREIGN KEY ("kunjunganId") REFERENCES "Kunjungan"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Reservation_importBatchId_fkey"
    FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Reservation_lateCheckOutWaived_check" CHECK (
    ("lateCheckOutWaivedFee" IS NULL AND "lateCheckOutWaivedReason" IS NULL AND "lateCheckOutWaivedAt" IS NULL AND "lateCheckOutWaivedById" IS NULL)
    OR
    ("lateCheckOutWaivedFee" IS NOT NULL AND "lateCheckOutWaivedFee" >= 0 AND "lateCheckOutWaivedReason" IS NOT NULL AND length(btrim("lateCheckOutWaivedReason")) > 0 AND "lateCheckOutWaivedAt" IS NOT NULL AND "lateCheckOutWaivedById" IS NOT NULL)
  ),
  ADD CONSTRAINT "Reservation_lateCheckOutWaivedById_fkey"
    FOREIGN KEY ("lateCheckOutWaivedById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Reservation_kunjunganId_idx"
  ON "Reservation"("kunjunganId");

CREATE INDEX "Reservation_importBatchId_idx"
  ON "Reservation"("importBatchId");

ALTER TABLE "Folio"
  ADD COLUMN "importBatchId" TEXT;

ALTER TABLE "Folio"
  ADD CONSTRAINT "Folio_importBatchId_fkey"
    FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Folio_importBatchId_idx"
  ON "Folio"("importBatchId");

ALTER TABLE "FolioCharge"
  ADD COLUMN "importBatchId" TEXT;

ALTER TABLE "FolioCharge"
  ADD CONSTRAINT "FolioCharge_importBatchId_fkey"
    FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "FolioCharge_importBatchId_idx"
  ON "FolioCharge"("importBatchId");

ALTER TABLE "Payment"
  ADD COLUMN "paymentGroupId" TEXT,
  ADD COLUMN "importBatchId" TEXT;

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_importBatchId_fkey"
    FOREIGN KEY ("importBatchId") REFERENCES "ImportBatch"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Payment_paymentGroupId_idx"
  ON "Payment"("paymentGroupId");

CREATE INDEX "Payment_importBatchId_idx"
  ON "Payment"("importBatchId");

-- 5. Additive columns on DailyClose: calcVersion (D6) + Setoran & Selisih Kas (A3, Item 6)
ALTER TABLE "DailyClose"
  ADD COLUMN "calcVersion" TEXT NOT NULL DEFAULT 'LEGACY_UTC_V1',
  ADD COLUMN "cutOffJam" TEXT,
  ADD COLUMN "kasDiharapkan" DOUBLE PRECISION,
  ADD COLUMN "kasFisikHitung" DOUBLE PRECISION,
  ADD COLUMN "selisihKas" DOUBLE PRECISION,
  ADD COLUMN "catatanSetoran" TEXT;

ALTER TABLE "DailyClose"
  ADD CONSTRAINT "DailyClose_calcVersion_check"
    CHECK ("calcVersion" IN ('LEGACY_UTC_V1', 'WIB_CASH_V2')),
  ADD CONSTRAINT "DailyClose_setoran_consistency_check" CHECK (
    ("kasFisikHitung" IS NULL AND "kasDiharapkan" IS NULL AND "selisihKas" IS NULL)
    OR
    ("kasFisikHitung" IS NOT NULL AND "kasFisikHitung" >= 0 AND "kasDiharapkan" IS NOT NULL AND "selisihKas" IS NOT NULL)
  );

-- 6. Room-type level tariff table (single source of truth for stay pricing, R3)
CREATE TABLE "RoomTypeTariff" (
  "id" TEXT NOT NULL,
  "roomTypeId" TEXT NOT NULL,
  "tarifDasar" DOUBLE PRECISION NOT NULL,
  "tarifLebih2Tamu" DOUBLE PRECISION NOT NULL,
  "berlakuSejak" TIMESTAMP(3) NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RoomTypeTariff_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RoomTypeTariff_roomTypeId_berlakuSejak_key"
    UNIQUE ("roomTypeId", "berlakuSejak"),
  CONSTRAINT "RoomTypeTariff_rates_nonnegative_check"
    CHECK ("tarifDasar" >= 0 AND "tarifLebih2Tamu" >= 0),
  CONSTRAINT "RoomTypeTariff_roomTypeId_fkey"
    FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RoomTypeTariff_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "RoomTypeTariff_roomTypeId_berlakuSejak_idx"
  ON "RoomTypeTariff"("roomTypeId", "berlakuSejak" DESC);

-- 7. Row-locked sequential counter table for BUKU_TAMU (A1: digital Invoice removed)
CREATE TABLE "SequenceCounter" (
  "counterKey" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "lastValue" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SequenceCounter_pkey" PRIMARY KEY ("counterKey", "periodKey"),
  CONSTRAINT "SequenceCounter_lastValue_check" CHECK ("lastValue" >= 0)
);

-- 8. Serverless DB login throttling & failed-login audit log (B3, Item 5: never stores unknown usernames verbatim)
CREATE TABLE "LoginThrottle" (
  "scopeKey" TEXT NOT NULL,
  "scopeType" TEXT NOT NULL,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "windowStartAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedUntil" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoginThrottle_pkey" PRIMARY KEY ("scopeKey"),
  CONSTRAINT "LoginThrottle_scopeType_check" CHECK ("scopeType" IN ('USERNAME', 'IP')),
  CONSTRAINT "LoginThrottle_failedCount_check" CHECK ("failedCount" >= 0)
);

CREATE INDEX "LoginThrottle_updatedAt_idx"
  ON "LoginThrottle"("updatedAt");

CREATE TABLE "LoginAttemptLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT,
  "matchedUsername" TEXT,
  "unknownUsernameHash" TEXT,
  "unknownUsernameLen" INTEGER,
  "success" BOOLEAN NOT NULL,
  "failureReason" TEXT,
  "ipAddress" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoginAttemptLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LoginAttemptLog_unknown_no_verbatim_check" CHECK (
    ("userId" IS NOT NULL AND "unknownUsernameHash" IS NULL AND "unknownUsernameLen" IS NULL)
    OR
    ("userId" IS NULL AND "matchedUsername" IS NULL AND "unknownUsernameHash" IS NOT NULL
      AND "unknownUsernameHash" ~ '^[0-9a-f]{64}$' AND "unknownUsernameLen" IS NOT NULL
      AND "unknownUsernameLen" >= 0)
  ),
  CONSTRAINT "LoginAttemptLog_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "LoginAttemptLog_createdAt_idx"
  ON "LoginAttemptLog"("createdAt" DESC);

CREATE INDEX "LoginAttemptLog_userId_createdAt_idx"
  ON "LoginAttemptLog"("userId", "createdAt" DESC);

CREATE INDEX "LoginAttemptLog_unknownUsernameHash_createdAt_idx"
  ON "LoginAttemptLog"("unknownUsernameHash", "createdAt" DESC);

-- 9. Singleton "Kunci Keuangan" configuration & server-validated 15-min unlock sessions (R8, C1)
CREATE TABLE "FinancialSecurityConfig" (
  "id" TEXT NOT NULL DEFAULT 'singleton',
  "keyHash" TEXT,
  "failedAttempts" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FinancialSecurityConfig_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinancialSecurityConfig_singleton_check" CHECK ("id" = 'singleton'),
  CONSTRAINT "FinancialSecurityConfig_failedAttempts_check" CHECK ("failedAttempts" >= 0),
  CONSTRAINT "FinancialSecurityConfig_updatedById_fkey"
    FOREIGN KEY ("updatedById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "FinancialUnlockSession" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "expiredAuditLoggedAt" TIMESTAMP(3),
  CONSTRAINT "FinancialUnlockSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "FinancialUnlockSession_tokenHash_key" UNIQUE ("tokenHash"),
  CONSTRAINT "FinancialUnlockSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "FinancialUnlockSession_userId_expiresAt_idx"
  ON "FinancialUnlockSession"("userId", "expiresAt" DESC);

COMMIT;
