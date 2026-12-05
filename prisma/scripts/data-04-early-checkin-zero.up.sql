-- Data Script 04 (UP): Ensure Property.earlyCheckInFeePerHour is 0 (OFF per Brief v3 R4/R6c)
-- Status: NOT RUN. Execute after M2 schema migration, backup, and partner approval.

BEGIN;

UPDATE "Property"
SET
  "earlyCheckInFeePerHour" = 0,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "earlyCheckInFeePerHour" <> 0;

COMMIT;
