-- Data Script 05 (DOWN / Rollback): Restore Property.cutOffHariBisnis from '00:00' back to '06:00'

BEGIN;

UPDATE "Property"
SET
  "cutOffHariBisnis" = '06:00',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "cutOffHariBisnis" = '00:00';

COMMIT;
