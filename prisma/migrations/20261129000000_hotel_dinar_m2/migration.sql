-- Hotel Din.Ar — Milestone M2 Additive Schema Migration (PostgreSQL, Brief v3 + Q1 & Additions)
-- Status: NOT RUN against live database. Test on a restored backup copy first and apply only after approval.
-- All TIMESTAMP(3) columns store UTC instants (evaluated in Asia/Jakarta WIB in application logic).

BEGIN;

-- 1. Additive settings & open-rule columns on Property (R4, R5, R6)
ALTER TABLE "Property"
  ADD COLUMN IF NOT EXISTS "rekeningTransfer" TEXT,
  ADD COLUMN IF NOT EXISTS "namaPenandatangan" TEXT,
  ADD COLUMN IF NOT EXISTS "over2RateMode" TEXT NOT NULL DEFAULT 'REPLACEMENT',
  ADD COLUMN IF NOT EXISTS "childrenCountTowardOver2" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "maxGuestsPerRoom" INTEGER,
  ADD COLUMN IF NOT EXISTS "earlyCheckInFeePerHour" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lateCheckOutMode" TEXT NOT NULL DEFAULT 'FLAT_PCT',
  ADD COLUMN IF NOT EXISTS "lateCheckOutPct" DOUBLE PRECISION NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "lateCheckOutGraceMinutes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lateCheckOutFullNightAfterHour" TEXT,
  ADD COLUMN IF NOT EXISTS "requireAddressForAllGuests" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "invoiceNumberPrefix" TEXT NOT NULL DEFAULT 'BP',
  ADD COLUMN IF NOT EXISTS "bukuTamuPrefix" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "bukuTamuZeroPad" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "bukuTamuResetPeriod" TEXT NOT NULL DEFAULT 'YEARLY',
  ADD COLUMN IF NOT EXISTS "bukuTamuStartingNumber" INTEGER NOT NULL DEFAULT 1;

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

-- 2. Minimal additive columns on Reservation: Buku Tamu No. (Q1) & Late Check-Out Waiver (Addition 2)
ALTER TABLE "Reservation"
  ADD COLUMN IF NOT EXISTS "nomorBukuTamu" TEXT,
  ADD COLUMN IF NOT EXISTS "bukuTamuPeriode" TEXT,
  ADD COLUMN IF NOT EXISTS "lateCheckOutWaivedFee" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "lateCheckOutWaivedReason" TEXT,
  ADD COLUMN IF NOT EXISTS "lateCheckOutWaivedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lateCheckOutWaivedById" TEXT;

ALTER TABLE "Reservation"
  ADD CONSTRAINT "Reservation_lateCheckOutWaived_check" CHECK (
    ("lateCheckOutWaivedFee" IS NULL AND "lateCheckOutWaivedReason" IS NULL AND "lateCheckOutWaivedAt" IS NULL AND "lateCheckOutWaivedById" IS NULL)
    OR
    ("lateCheckOutWaivedFee" IS NOT NULL AND "lateCheckOutWaivedFee" >= 0 AND "lateCheckOutWaivedReason" IS NOT NULL AND length(btrim("lateCheckOutWaivedReason")) > 0 AND "lateCheckOutWaivedAt" IS NOT NULL AND "lateCheckOutWaivedById" IS NOT NULL)
  ),
  ADD CONSTRAINT "Reservation_lateCheckOutWaivedById_fkey"
    FOREIGN KEY ("lateCheckOutWaivedById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- Partial UNIQUE per period where nomorBukuTamu is not null (supports manual override & yearly/monthly reset)
CREATE UNIQUE INDEX IF NOT EXISTS "Reservation_bukuTamuPeriode_nomorBukuTamu_key"
  ON "Reservation"(COALESCE("bukuTamuPeriode", 'ALL'), "nomorBukuTamu")
  WHERE "nomorBukuTamu" IS NOT NULL;

-- 3. Room-type level tariff table (single source of truth for stay pricing, R3)
CREATE TABLE IF NOT EXISTS "RoomTypeTariff" (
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

CREATE INDEX IF NOT EXISTS "RoomTypeTariff_roomTypeId_berlakuSejak_idx"
  ON "RoomTypeTariff"("roomTypeId", "berlakuSejak" DESC);

-- 4. Generic row-locked sequential counter table (shared by INVOICE, BUKU_TAMU, and future non-staying visitors)
CREATE TABLE IF NOT EXISTS "SequenceCounter" (
  "counterKey" TEXT NOT NULL,
  "periodKey" TEXT NOT NULL,
  "lastValue" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SequenceCounter_pkey" PRIMARY KEY ("counterKey", "periodKey"),
  CONSTRAINT "SequenceCounter_lastValue_check" CHECK ("lastValue" >= 0)
);

-- 5. Immutable Invoice table with jenis ('UTAMA' | 'TAMBAHAN') & ISSUED/VOID lifecycle (R3, R5, R6)
CREATE TABLE IF NOT EXISTS "Invoice" (
  "id" TEXT NOT NULL,
  "nomorInvoice" TEXT NOT NULL,
  "periodeUrutan" TEXT NOT NULL,
  "nomorUrut" INTEGER NOT NULL,
  "jenis" TEXT NOT NULL DEFAULT 'UTAMA',
  "status" TEXT NOT NULL DEFAULT 'ISSUED',
  "tanggalTerbit" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reservationId" TEXT NOT NULL,
  "folioId" TEXT NOT NULL,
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
  CONSTRAINT "Invoice_status_check" CHECK ("status" IN ('ISSUED', 'VOID')),
  CONSTRAINT "Invoice_void_fields_check" CHECK (
    ("status" = 'ISSUED' AND "voidReason" IS NULL AND "voidedAt" IS NULL AND "voidedById" IS NULL)
    OR
    ("status" = 'VOID' AND "voidReason" IS NOT NULL AND length(btrim("voidReason")) > 0 AND "voidedAt" IS NOT NULL AND "voidedById" IS NOT NULL)
  ),
  CONSTRAINT "Invoice_reservationId_fkey"
    FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Invoice_folioId_fkey"
    FOREIGN KEY ("folioId") REFERENCES "Folio"("id")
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

-- At most one ISSUED invoice per (reservationId, jenis) and per (folioId, jenis):
-- UTAMA = check-in stay receipt; TAMBAHAN = post-check-in supplementary receipt (e.g. late check-out).
CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_reservationId_jenis_issued_key"
  ON "Invoice"("reservationId", "jenis")
  WHERE "status" = 'ISSUED';

CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_folioId_jenis_issued_key"
  ON "Invoice"("folioId", "jenis")
  WHERE "status" = 'ISSUED';

CREATE INDEX IF NOT EXISTS "Invoice_reservationId_idx"
  ON "Invoice"("reservationId");

CREATE INDEX IF NOT EXISTS "Invoice_folioId_idx"
  ON "Invoice"("folioId");

-- 6. Singleton "Kunci Keuangan" configuration & server-validated 15-min unlock sessions (R8)
CREATE TABLE IF NOT EXISTS "FinancialSecurityConfig" (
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

CREATE TABLE IF NOT EXISTS "FinancialUnlockSession" (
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

CREATE INDEX IF NOT EXISTS "FinancialUnlockSession_userId_expiresAt_idx"
  ON "FinancialUnlockSession"("userId", "expiresAt" DESC);

COMMIT;
