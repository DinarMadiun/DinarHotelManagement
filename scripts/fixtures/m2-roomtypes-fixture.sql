-- M2 room fixture for isolated scratch databases only; never use as a migration or production seed.

\if :{?confirm_db_host}
\else
  \echo 'ERROR: Missing required confirm_db_host.'
  \q 1
\endif

SELECT (
  btrim(:'confirm_db_host') <> ''
  AND btrim(:'HOST') <> ''
  AND btrim(:'confirm_db_host') = btrim(:'HOST')
  AND position('scratch' IN lower(current_database())) > 0
) AS fixture_guard_ok
\gset

\if :fixture_guard_ok
  \echo 'Scratch host and database guard passed.'
\else
  \echo 'ERROR: Fixture requires matching CONFIRM_DB_HOST and a database name containing scratch.'
  \q 1
\endif

BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "RoomType"
    WHERE lower(btrim("nama")) IN ('vip', 'standar', 'ekonomi')
      AND "id" NOT IN ('m2-fixture-roomtype-vip', 'm2-fixture-roomtype-standar', 'm2-fixture-roomtype-ekonomi')
  ) THEN
    RAISE EXCEPTION 'Fixture found target room types with other IDs; use a clean scratch database.';
  END IF;
END $$;

INSERT INTO "RoomType" ("id", "nama", "kapasitas", "fasilitas", "deskripsi", "aktif", "createdAt", "updatedAt")
VALUES
  ('m2-fixture-roomtype-vip', 'VIP', 2, '["AC","TV","WiFi","Kamar Mandi Dalam","Kulkas","Balkon"]', 'M2 scratch fixture', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2-fixture-roomtype-standar', 'Standar', 2, '["AC","TV","WiFi","Kamar Mandi Dalam"]', 'M2 scratch fixture', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2-fixture-roomtype-ekonomi', 'Ekonomi', 2, '["AC","TV","WiFi","Kamar Mandi Dalam"]', 'M2 scratch fixture', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('m2-fixture-roomtype-vip','VIP'),
      ('m2-fixture-roomtype-standar','Standar'),
      ('m2-fixture-roomtype-ekonomi','Ekonomi')
    ) AS expected("id","nama")
    LEFT JOIN "RoomType" rt ON rt."id" = expected."id"
    WHERE rt."id" IS NULL OR rt."nama" <> expected."nama"
  ) THEN
    RAISE EXCEPTION 'Fixture room-type IDs already exist with different values.';
  END IF;
END $$;

INSERT INTO "Room" ("id", "nomor", "roomTypeId", "status", "aktif", "createdAt", "updatedAt")
SELECT
  'm2-fixture-room-' || rooms."nomor",
  rooms."nomor",
  rooms."roomTypeId",
  'TERSEDIA',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (VALUES
  ('01','m2-fixture-roomtype-vip'),('02','m2-fixture-roomtype-vip'),('03','m2-fixture-roomtype-vip'),
  ('04','m2-fixture-roomtype-vip'),('05','m2-fixture-roomtype-vip'),('06','m2-fixture-roomtype-vip'),
  ('07','m2-fixture-roomtype-vip'),('08','m2-fixture-roomtype-vip'),('09','m2-fixture-roomtype-vip'),
  ('10','m2-fixture-roomtype-vip'),('11','m2-fixture-roomtype-ekonomi'),('12A','m2-fixture-roomtype-ekonomi'),
  ('12','m2-fixture-roomtype-ekonomi'),('14','m2-fixture-roomtype-ekonomi'),('15','m2-fixture-roomtype-ekonomi'),
  ('16','m2-fixture-roomtype-ekonomi'),('17','m2-fixture-roomtype-ekonomi'),('18','m2-fixture-roomtype-standar'),
  ('19','m2-fixture-roomtype-standar'),('20','m2-fixture-roomtype-standar'),('21','m2-fixture-roomtype-standar')
) AS rooms("nomor","roomTypeId")
ON CONFLICT ("nomor") DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('01','m2-fixture-roomtype-vip'),('02','m2-fixture-roomtype-vip'),('03','m2-fixture-roomtype-vip'),
      ('04','m2-fixture-roomtype-vip'),('05','m2-fixture-roomtype-vip'),('06','m2-fixture-roomtype-vip'),
      ('07','m2-fixture-roomtype-vip'),('08','m2-fixture-roomtype-vip'),('09','m2-fixture-roomtype-vip'),
      ('10','m2-fixture-roomtype-vip'),('11','m2-fixture-roomtype-ekonomi'),('12A','m2-fixture-roomtype-ekonomi'),
      ('12','m2-fixture-roomtype-ekonomi'),('14','m2-fixture-roomtype-ekonomi'),('15','m2-fixture-roomtype-ekonomi'),
      ('16','m2-fixture-roomtype-ekonomi'),('17','m2-fixture-roomtype-ekonomi'),('18','m2-fixture-roomtype-standar'),
      ('19','m2-fixture-roomtype-standar'),('20','m2-fixture-roomtype-standar'),('21','m2-fixture-roomtype-standar')
    ) AS expected("nomor","roomTypeId")
    JOIN "Room" room ON room."nomor" = expected."nomor"
    WHERE room."roomTypeId" <> expected."roomTypeId"
  ) THEN
    RAISE EXCEPTION 'Fixture found a room number assigned to a different type; use a clean scratch database.';
  END IF;
END $$;

COMMIT;

SELECT rt."nama" AS room_type, COUNT(room."id") AS room_count
FROM "RoomType" rt
LEFT JOIN "Room" room ON room."roomTypeId" = rt."id"
WHERE rt."id" IN ('m2-fixture-roomtype-vip','m2-fixture-roomtype-standar','m2-fixture-roomtype-ekonomi')
GROUP BY rt."nama"
ORDER BY rt."nama";
