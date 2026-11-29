-- Hotel Din.Ar — Milestone M2 Additive Schema Migration (PostgreSQL)
-- Status: NOT RUN against live database. Apply only after backup verification and partner approval.
-- All timestamp columns are TIMESTAMP(3) storing UTC instants (evaluated in Asia/Jakarta WIB in application logic).

BEGIN;

-- 1. Additive settings & open-rule columns on Property (R4, R6)
ALTER TABLE "Property"
  ADD COLUMN IF NOT EXISTS "rekeningTransfer" TEXT,
  ADD COLUMN IF NOT EXISTS "namaPenandatangan" TEXT,
  ADD COLUMN IF NOT EXISTS "over2RateMode" TEXT NOT NULL DEFAULT 'REPLACEMENT',
  ADD COLUMN IF NOT EXISTS "childrenCountTowardOver2" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "maxGuestsPerRoom" INTEGER,
  ADD COLUMN IF NOT EXISTS "earlyCheckInFeePerHour" DOUBLE PRECISION NOT NULL DEFAULT 10000,
  ADD COLUMN IF NOT EXISTS "lateCheckOutMode" TEXT NOT NULL DEFAULT 'FLAT_PCT',
  ADD COLUMN IF NOT EXISTS "lateCheckOutPct" DOUBLE PRECISION NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "requireAddressForAllGuests" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "invoiceNumberPrefix" TEXT NOT NULL DEFAULT 'BP';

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
    CHECK ("lateCheckOutPct" >= 0);

-- 2. Room-type level tariff table (single source of truth for stay pricing, R3)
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

-- 3. Row-locked sequential counter table for gap-free transactional invoice numbering (R5)
CREATE TABLE IF NOT EXISTS "InvoiceCounter" (
  "periodeUrutan" TEXT NOT NULL,
  "lastNomorUrut" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InvoiceCounter_pkey" PRIMARY KEY ("periodeUrutan"),
  CONSTRAINT "InvoiceCounter_lastNomorUrut_check" CHECK ("lastNomorUrut" >= 0)
);

-- 4. Immutable Invoice table with ISSUED/VOID lifecycle & partial unique indexes (R3, R5)
CREATE TABLE IF NOT EXISTS "Invoice" (
  "id" TEXT NOT NULL,
  "nomorInvoice" TEXT NOT NULL,
  "periodeUrutan" TEXT NOT NULL,
  "nomorUrut" INTEGER NOT NULL,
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

-- At most one ISSUED invoice per reservation and per folio; VOID rows are preserved permanently.
CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_reservationId_issued_key"
  ON "Invoice"("reservationId")
  WHERE "status" = 'ISSUED';

CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_folioId_issued_key"
  ON "Invoice"("folioId")
  WHERE "status" = 'ISSUED';

CREATE INDEX IF NOT EXISTS "Invoice_reservationId_idx"
  ON "Invoice"("reservationId");

CREATE INDEX IF NOT EXISTS "Invoice_folioId_idx"
  ON "Invoice"("folioId");

COMMIT;
