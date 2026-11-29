-- Data Script 02 (DOWN / Rollback): Remove 0% TaxConfig row and re-activate the most recent prior TaxConfig row

BEGIN;

DELETE FROM "TaxConfig"
WHERE "id" = 'taxconfig-dinar-zero-20261129';

UPDATE "TaxConfig"
SET
  "aktif" = true,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" = (
  SELECT "id"
  FROM "TaxConfig"
  ORDER BY "berlakuSejak" DESC
  LIMIT 1
);

COMMIT;
