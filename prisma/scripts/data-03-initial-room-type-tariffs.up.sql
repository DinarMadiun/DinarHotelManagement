-- Data Script 03 (UP): Insert back-dated initial RoomTypeTariff rows (2000-01-01 00:00 WIB)
-- Inserts tariffs ONLY for existing RoomType rows matching 'VIP', 'Standar', or 'Ekonomi' (case-insensitive).
-- Does NOT insert, update, or delete any Room or RoomType rows.
-- Status: NOT RUN. Execute only after room-type reconciliation and partner approval.

BEGIN;

-- 2000-01-01 00:00:00+07:00 (WIB) = 1999-12-31 17:00:00.000 UTC
INSERT INTO "RoomTypeTariff" (
  "id",
  "roomTypeId",
  "tarifDasar",
  "tarifLebih2Tamu",
  "berlakuSejak",
  "createdAt",
  "updatedAt"
)
SELECT
  'rtt-initial-' || lower(btrim(rt."nama")),
  rt."id",
  CASE lower(btrim(rt."nama"))
    WHEN 'vip' THEN 180000
    WHEN 'standar' THEN 100000
    WHEN 'ekonomi' THEN 80000
  END,
  CASE lower(btrim(rt."nama"))
    WHEN 'vip' THEN 220000
    WHEN 'standar' THEN 150000
    WHEN 'ekonomi' THEN 110000
  END,
  TIMESTAMP '1999-12-31 17:00:00.000',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "RoomType" rt
WHERE lower(btrim(rt."nama")) IN ('vip', 'standar', 'ekonomi')
ON CONFLICT ("roomTypeId", "berlakuSejak") DO NOTHING;

COMMIT;
