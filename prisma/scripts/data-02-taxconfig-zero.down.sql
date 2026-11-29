-- Data Script 02 (DOWN / Rollback): Deactivate 0% TaxConfig row (never DELETE) and re-activate the most recent prior TaxConfig row

BEGIN;

UPDATE "TaxConfig"
SET
  "aktif" = false,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = 'taxconfig-dinar-zero-20261129';

UPDATE "TaxConfig"
SET
  "aktif" = true,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = (
  SELECT "id"
  FROM "TaxConfig"
  WHERE "id" <> 'taxconfig-dinar-zero-20261129'
  ORDER BY "berlakuSejak" DESC
  LIMIT 1
);

COMMIT;
