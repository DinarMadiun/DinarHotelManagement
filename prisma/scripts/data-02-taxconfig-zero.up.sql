-- Data Script 02 (UP): Insert active 0% TaxConfig row and deactivate previous active row
-- Preserves previous active row's modeHarga (defaults to 'EXCLUSIVE' if none existed).
-- Does NOT modify historical Reservation, Folio, or FolioCharge rows.
-- Status: NOT RUN. Execute only after backup and partner approval.

BEGIN;

WITH previous_active AS (
  SELECT "modeHarga"
  FROM "TaxConfig"
  WHERE "aktif" = true
  ORDER BY "berlakuSejak" DESC
  LIMIT 1
),
deactivated AS (
  UPDATE "TaxConfig"
  SET
    "aktif" = false,
    "updatedAt" = CURRENT_TIMESTAMP
  WHERE "aktif" = true
    AND "id" <> 'taxconfig-dinar-zero-20261129'
  RETURNING "id"
)
INSERT INTO "TaxConfig" (
  "id",
  "pajakDaerahPct",
  "serviceChargePct",
  "modeHarga",
  "berlakuSejak",
  "aktif",
  "createdAt",
  "updatedAt"
)
VALUES (
  'taxconfig-dinar-zero-20261129',
  0.0,
  0.0,
  COALESCE((SELECT "modeHarga" FROM previous_active), 'EXCLUSIVE'),
  CURRENT_TIMESTAMP,
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO UPDATE
SET
  "pajakDaerahPct" = 0.0,
  "serviceChargePct" = 0.0,
  "aktif" = true,
  "updatedAt" = CURRENT_TIMESTAMP;

COMMIT;
