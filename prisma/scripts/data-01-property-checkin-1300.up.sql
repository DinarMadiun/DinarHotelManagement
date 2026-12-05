-- Data Script 01 (UP): Update Property standard check-in time from '14:00' to '13:00' (WIB)
-- Status: NOT RUN. Execute only after backup and partner approval.

BEGIN;

UPDATE "Property"
SET
  "jamCheckIn" = '13:00',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "jamCheckIn" = '14:00';

COMMIT;
