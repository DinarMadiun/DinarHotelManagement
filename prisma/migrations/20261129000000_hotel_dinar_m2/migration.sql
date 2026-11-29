-- Hotel Din.Ar — Milestone M2 Additive Schema Migration (PostgreSQL, Brief v3 + A1–A6 & D3–D6 Revisions)
-- Status: NOT RUN against any database. Test on a restored backup copy first and apply only after partner approval.
-- IMPORTANT (NON-IDEMPOTENT): Do NOT run this migration twice against the same database.
-- All TIMESTAMP(3) columns store UTC instants (evaluated in Asia/Jakarta WIB in application logic).
-- Zero PostgreSQL ENUM types are created or altered; all status/mode columns use TEXT + CHECK constraints.

BEGIN;

-- 1. Additive settings & open-rule columns on Property + align cutOffHariBisnis default to '00:00' (A4, D6, R4, R5, R6)
ALTER TABLE "Property"
  ALTER COLUMN "cutOffHariBisnis" SET DEFAULT '00:00',
  ADD COLUMN "rekeningTransfer" TEXT,
  ADD COLUMN "namaPenandatangan" TEXT,
  ADD COLUMN "over2RateMode" TEXT NOT NULL DEFAULT 'REPLACEMENT',
  ADD COLUMN "childrenCountTowardOver2" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "maxGuestsPerRoom" INTEGER,
  ADD COLUMN "earlyCheckInFeePerHour" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "lateCheckOutMode" TEXT NOT NULL DEFAULT 'FLAT_PCT',
  ADD COLUMN "lateCheckOutPct" DOUBLE PRECISION NOT NULL DEFAULT 10,
  ADD COLUMN "lateCheckOutGraceMinutes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lateCheckOutFullNightAfterHour" TEXT,
  ADD COLUMN "requireAddressForAllGuests" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "invoiceNumberPrefix" TEXT NOT NULL DEFAULT 'BP',
  ADD COLUMN "bukuTamuPrefix" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "bukuTamuZeroPad" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "bukuTamuResetPeriod" TEXT NOT NULL DEFAULT 'YEARLY',
  ADD COLUMN "bukuTamuStartingNumber" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "Property"
  ADD CONSTRAINT "Property_over2RateMode_check"
    CHECK ("over2RateMode" IN ('REPLACEMENT', 'SURCHARGE')),
  ADD CONSTRAINT "Property_maxGuestsPerRoom_check"
    CHECK ("maxGuestsPerRoom" IS NULL OR "maxGuestsPerRoom" >= 1),
  ADD CONSTRAINT "Property_earlyCheckInFeePerHour_check"
    CHECK ("earlyCheckInFeePerHour" >= 0),
  ADD CONSTRAINT "Property_lateCheckOutMode_check"
    CHECK ("lateCheckOutMode" IN ('FLAT_PCT', 'HOURLY_PCT')),
  ADD CONSTRAINT "Property_lateCheckOutPct_check"
    CHECK ("lateCheckOutPct" >= 0),
  ADD CONSTRAINT "Property_lateCheckOutGraceMinutes_check"
    CHECK ("lateCheckOutGraceMinutes" >= 0),
  ADD CONSTRAINT "Property_bukuTamuZeroPad_check"
    CHECK ("bukuTamuZeroPad" >= 0 AND "bukuTamuZeroPad" <= 12),
  ADD CONSTRAINT "Property_bukuTamuResetPeriod_check"
    CHECK ("bukuTamuResetPeriod" IN ('YEARLY', 'MONTHLY', 'NEVER')),
  ADD CONSTRAINT "Property_bukuTamuStartingNumber_check"
    CHECK ("bukuTamuStartingNumber" >= 1);

-- 2. Additive visit entity "Kunjungan" for 1..N room stays sharing ONE integer Buku Tamu No. & ONE UTAMA receipt (A1, A5, D3, D4)
CREATE TABLE "Kunjungan" (
  "id" TEXT NOT NULL,
  "guestId" TEXT NOT NULL,
  "nomorBukuTamu" INTEGER,
  "bukuTamuPeriode" TEXT,
  "catatan" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Kunjungan_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Kunjungan_nomorBukuTamu_positive_check"
    CHECK ("nomorBukuTamu" IS NULL OR "nomorBukuTamu" >= 1),
  CONSTRAINT "Kunjungan_guestId_fkey"
    FOREIGN KEY ("guestId") REFERENCES "Guest"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Kunjungan_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "Kunjungan_guestId_idx"
  ON "Kunjungan"("guestId");

-- Partial UNIQUE per period where integer nomorBukuTamu is not null (supports manual override & yearly/monthly/never reset)
CREATE UNIQUE INDEX "Kunjungan_bukuTamuPeriode_nomorBukuTamu_key"
  ON "Kunjungan"(COALESCE("bukuTamuPeriode", 'ALL'), "nomorBukuTamu")
  WHERE "nomorBukuTamu" IS NOT NULL;

-- 3. Additive columns on Reservation: nullable kunjunganId FK (A1, D4) & Late Check-Out Waiver audit fields (C2)
ALTER TABLE "Reservation"
  ADD COLUMN "kunjunganId" TEXT,
  ADD COLUMN "lateCheckOutWaivedFee" DOUBLE PRECISION,
  ADD COLUMN "lateCheckOutWaivedReason" TEXT,
  ADD COLUMN "lateCheckOutWaivedAt" TIMESTAMP(3),
  ADD COLUMN "lateCheckOutWaivedById" TEXT;

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_kunjunganId_fkey"
    FOREIGN KEY ("kunjunganId") REFERENCES "Kunjungan"("id")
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

-- 4. Additive paymentGroupId on Payment for multi-room Folio allocations (D3: e.g. 80.000 + 80.000 = 160.000)
ALTER TABLE "Payment"
  ADD COLUMN "paymentGroupId" TEXT;

CREATE INDEX "Payment_paymentGroupId_idx"
  ON "Payment"("paymentGroupId");

-- 5. Additive calculation-version marker on DailyClose so closed legacy rows are never recomputed or mixed silently (D6)
ALTER TABLE "DailyClose"
  ADD COLUMN "calcVersion" TEXT NOT NULL DEFAULT 'LEGACY_UTC_V1',
  ADD COLUMN "cutOffJam" TEXT;

ALTER TABLE "DailyClose"
  ADD CONSTRAINT "DailyClose_calcVersion_check"
    CHECK ("calcVersion" IN ('LEGACY_UTC_V1', 'WIB_CASH_V2'));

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

-- 7. Generic row-locked sequential counter table (shared by INVOICE, BUKU_TAMU, and future non-staying visitors)
CREATE TABLE "SequenceCounter" (
  "counterKey" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "lastValue" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SequenceCounter_pkey" PRIMARY KEY ("counterKey", "periodKey"),
  CONSTRAINT "SequenceCounter_lastValue_check" CHECK ("lastValue" >= 0)
);

-- 8. Immutable Invoice table: UTAMA unique per visit (kunjunganId) & reservation; TAMBAHAN unique per paymentId (A1, A2, D3, R5, R6)
CREATE TABLE "Invoice" (
  "id" TEXT NOT NULL,
  "nomorInvoice" TEXT NOT NULL,
  "periodeUrutan" TEXT NOT NULL,
  "nomorUrut" INTEGER NOT NULL,
  "jenis" TEXT NOT NULL DEFAULT 'UTAMA',
  "status" TEXT NOT NULL DEFAULT 'ISSUED',
  "tanggalTerbit" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "kunjunganId" TEXT NOT NULL,
  "reservationId" TEXT,
  "folioId" TEXT NOT NULL,
  "paymentId" TEXT,
  "snapshotJson" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "voidReason" TEXT,
  "voidedAt" TIMESTAMP(3),
  "voidedById" TEXT,
  "replacesInvoiceId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Invoice_nomorInvoice_key" UNIQUE ("nomorInvoice"),
  CONSTRAINT "Invoice_periodeUrutan_nomorUrut_key" UNIQUE ("periodeUrutan", "nomorUrut"),
  CONSTRAINT "Invoice_replacesInvoiceId_key" UNIQUE ("replacesInvoiceId"),
  CONSTRAINT "Invoice_jenis_check" CHECK ("jenis" IN ('UTAMA', 'TAMBAHAN')),
  CONSTRAINT "Invoice_tambahan_requires_paymentId_check"
    CHECK ("jenis" = 'UTAMA' OR "paymentId" IS NOT NULL),
  CONSTRAINT "Invoice_status_check" CHECK ("status" IN ('ISSUED', 'VOID')),
  CONSTRAINT "Invoice_void_fields_check" CHECK (
    ("status" = 'ISSUED' AND "voidReason" IS NULL AND "voidedAt" IS NULL AND "voidedById" IS NULL)
    OR
    ("status" = 'VOID' AND "voidReason" IS NOT NULL AND length(btrim("voidReason")) > 0 AND "voidedAt" IS NOT NULL AND "voidedById" IS NOT NULL)
  ),
  CONSTRAINT "Invoice_kunjunganId_fkey"
    FOREIGN KEY ("kunjunganId") REFERENCES "Kunjungan"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_reservationId_fkey"
    FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_folioId_fkey"
    FOREIGN KEY ("folioId") REFERENCES "Folio"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_paymentId_fkey"
    FOREIGN KEY ("paymentId") REFERENCES "Payment"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_voidedById_fkey"
    FOREIGN KEY ("voidedById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_replacesInvoiceId_fkey"
    FOREIGN KEY ("replacesInvoiceId") REFERENCES "Invoice"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
);

-- UTAMA: at most ONE active ISSUED UTAMA receipt per visit (kunjunganId) and per reservation
CREATE UNIQUE INDEX "Invoice_kunjunganId_utama_issued_key"
  ON "Invoice"("kunjunganId")
  WHERE "status" = 'ISSUED' AND "jenis" = 'UTAMA';

CREATE UNIQUE INDEX "Invoice_reservationId_utama_issued_key"
  ON "Invoice"("reservationId")
  WHERE "status" = 'ISSUED' AND "jenis" = 'UTAMA' AND "reservationId" IS NOT NULL;

-- TAMBAHAN: at most ONE active ISSUED TAMBAHAN receipt per paymentId (allows multiple TAMBAHAN receipts on one stay)
CREATE UNIQUE INDEX "Invoice_paymentId_tambahan_issued_key"
  ON "Invoice"("paymentId")
  WHERE "status" = 'ISSUED' AND "jenis" = 'TAMBAHAN';

CREATE INDEX "Invoice_kunjunganId_idx"
  ON "Invoice"("kunjunganId");

CREATE INDEX "Invoice_reservationId_idx"
  ON "Invoice"("reservationId");

CREATE INDEX "Invoice_folioId_idx"
  ON "Invoice"("folioId");

CREATE INDEX "Invoice_paymentId_idx"
  ON "Invoice"("paymentId");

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
