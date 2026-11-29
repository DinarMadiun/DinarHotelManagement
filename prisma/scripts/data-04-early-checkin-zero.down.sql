-- Data Script 04 (DOWN / Rollback): Restore Property.earlyCheckInFeePerHour to 10000 if needed

BEGIN;

UPDATE "Property"
SET
  "earlyCheckInFeePerHour" = 10000,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "earlyCheckInFeePerHour" = 0;

COMMIT;
