-- Data Script 03 (DOWN / Rollback): Delete initial back-dated RoomTypeTariff seed rows

BEGIN;

DELETE FROM "RoomTypeTariff"
WHERE "id" IN ('rtt-initial-vip', 'rtt-initial-standar', 'rtt-initial-ekonomi');

COMMIT;
