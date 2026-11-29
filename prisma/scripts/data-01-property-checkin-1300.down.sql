-- Data Script 01 (DOWN / Rollback): Restore Property standard check-in time from '13:00' back to '14:00'

BEGIN;

UPDATE "Property"
SET
  "jamCheckIn" = '14:00',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "jamCheckIn" = '13:00';

COMMIT;
