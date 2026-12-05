-- Data Script 05 (UP): Update Property.cutOffHariBisnis from '06:00' to '00:00' WIB (A4, M5.1)
-- Status: NOT RUN. Execute only after backup, partner approval, and alongside M5.1 WIB cut-off code release.

BEGIN;

UPDATE "Property"
SET
  "cutOffHariBisnis" = '00:00',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "cutOffHariBisnis" = '06:00';

COMMIT;
