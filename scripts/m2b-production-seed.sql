-- M2B production seed. Use scripts/m2b-seed.ps1 only.
-- NOT TO BE APPLIED until the owner confirms the 21-room mapping.
-- Facility lists are provisional and must be reviewed with the owner as part of that confirmation.
-- Dry-run is the default: this transaction is rolled back unless apply=true.

\if :{?confirm_db_host}
\else
  \echo 'ERROR: Missing required confirm_db_host.'
  \q 1
\endif
\if :{?confirm_db_name}
\else
  \echo 'ERROR: Missing required confirm_db_name.'
  \q 1
\endif
\if :{?apply}
\else
  \echo 'ERROR: Missing required apply mode.'
  \q 1
\endif
\if :{?confirm_room_mapping}
\else
  \echo 'ERROR: Missing required room-mapping confirmation.'
  \q 1
\endif

\if :apply
  \if :confirm_room_mapping
  \else
    \echo 'ERROR: Production seed apply requires explicit owner room-mapping confirmation.'
    \q 1
  \endif
\endif

SELECT (
  btrim(:'confirm_db_host') <> ''
  AND btrim(:'HOST') <> ''
  AND btrim(:'confirm_db_host') = btrim(:'HOST')
  AND btrim(:'confirm_db_name') = current_database()
) AS seed_guard_ok
\gset

\if :seed_guard_ok
  \echo 'Host and database guard passed.'
\else
  \echo 'ERROR: psql host or database does not match the confirmed target.'
  \q 1
\endif

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Property" WHERE "id" <> 'm2b-property')
     OR EXISTS (SELECT 1 FROM "TaxConfig" WHERE "id" <> 'm2b-taxconfig-zero')
     OR EXISTS (SELECT 1 FROM "RoomType" WHERE "id" NOT IN ('m2b-roomtype-vip','m2b-roomtype-standar','m2b-roomtype-ekonomi'))
     OR EXISTS (SELECT 1 FROM "Room" WHERE "id" NOT IN (
       'm2b-room-01','m2b-room-02','m2b-room-03','m2b-room-04','m2b-room-05',
       'm2b-room-06','m2b-room-07','m2b-room-08','m2b-room-09','m2b-room-10',
       'm2b-room-11','m2b-room-12A','m2b-room-12','m2b-room-14','m2b-room-15',
       'm2b-room-16','m2b-room-17','m2b-room-18','m2b-room-19','m2b-room-20','m2b-room-21'
     ))
     OR EXISTS (SELECT 1 FROM "RoomTypeTariff" WHERE "id" NOT IN (
       'm2b-tariff-vip','m2b-tariff-standar','m2b-tariff-ekonomi'
     ))
     OR EXISTS (SELECT 1 FROM "ExpenseCategory" WHERE "id" NOT IN (
       'm2b-expense-utilities','m2b-expense-rooms','m2b-expense-maintenance',
       'm2b-expense-payroll','m2b-expense-fnb','m2b-expense-other'
     )) THEN
    RAISE EXCEPTION 'Production seed requires fresh master tables; unexpected property/tax/room/category rows exist.';
  END IF;

  IF EXISTS (SELECT 1 FROM "Guest")
     OR EXISTS (SELECT 1 FROM "Reservation")
     OR EXISTS (SELECT 1 FROM "Kunjungan")
     OR EXISTS (SELECT 1 FROM "Folio")
     OR EXISTS (SELECT 1 FROM "FolioCharge")
     OR EXISTS (SELECT 1 FROM "Payment")
     OR EXISTS (SELECT 1 FROM "Expense")
     OR EXISTS (SELECT 1 FROM "RecurringExpense")
     OR EXISTS (SELECT 1 FROM "PettyCash")
     OR EXISTS (SELECT 1 FROM "DailyClose") THEN
    RAISE EXCEPTION 'Production seed is only for a fresh database with no operational data.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "RoomType"
    WHERE lower(btrim("nama")) IN ('vip', 'standar', 'ekonomi')
      AND "id" NOT IN ('m2b-roomtype-vip', 'm2b-roomtype-standar', 'm2b-roomtype-ekonomi')
  ) THEN
    RAISE EXCEPTION 'Production seed found an existing target room type with a different ID; inspect the database before proceeding.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('01','m2b-roomtype-vip'),('02','m2b-roomtype-vip'),('03','m2b-roomtype-vip'),
      ('04','m2b-roomtype-vip'),('05','m2b-roomtype-vip'),('06','m2b-roomtype-vip'),
      ('07','m2b-roomtype-vip'),('08','m2b-roomtype-vip'),('09','m2b-roomtype-vip'),
      ('10','m2b-roomtype-vip'),('11','m2b-roomtype-ekonomi'),('12A','m2b-roomtype-ekonomi'),
      ('12','m2b-roomtype-ekonomi'),('14','m2b-roomtype-ekonomi'),('15','m2b-roomtype-ekonomi'),
      ('16','m2b-roomtype-ekonomi'),('17','m2b-roomtype-ekonomi'),('18','m2b-roomtype-standar'),
      ('19','m2b-roomtype-standar'),('20','m2b-roomtype-standar'),('21','m2b-roomtype-standar')
    ) AS expected("nomor", "roomTypeId")
    JOIN "Room" room ON room."nomor" = expected."nomor"
    WHERE room."roomTypeId" <> expected."roomTypeId"
  ) THEN
    RAISE EXCEPTION 'Production seed found an existing room assigned to a different type; inspect the database before proceeding.';
  END IF;
END $$;

INSERT INTO "Property" (
  "id", "nama", "zonaWaktu", "jamCheckIn", "jamCheckOut", "cutOffHariBisnis",
  "mataUang", "over2RateMode", "childrenCountTowardOver2", "earlyCheckInFeePerHour",
  "lateCheckOutPct", "requireAddressForAllGuests", "bukuTamuPrefix",
  "bukuTamuZeroPad", "bukuTamuResetPeriod", "bukuTamuStartingNumber",
  "setoranRumusMode", "kasAwalSetoran", "createdAt", "updatedAt"
) VALUES (
  'm2b-property', 'DIN.AR', 'Asia/Jakarta', '13:00', '12:00', '00:00',
  'IDR', 'REPLACEMENT', true, 0, 10, false, '', 0, 'YEARLY', 1,
  'TUNAI_MIN_TUNAI_EXPENSE', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "TaxConfig" (
  "id", "pajakDaerahPct", "serviceChargePct", "modeHarga", "berlakuSejak",
  "aktif", "createdAt", "updatedAt"
) VALUES (
  'm2b-taxconfig-zero', 0, 0, 'EXCLUSIVE', TIMESTAMP '1999-12-31 17:00:00',
  true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "RoomType" (
  "id", "nama", "kapasitas", "fasilitas", "deskripsi", "aktif", "createdAt", "updatedAt"
) VALUES
  ('m2b-roomtype-vip', 'VIP', 2, '["AC","TV","WiFi","Kamar Mandi Dalam","Kulkas","Balkon"]', 'Tipe kamar VIP', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2b-roomtype-standar', 'Standar', 2, '["AC","TV","WiFi","Kamar Mandi Dalam"]', 'Tipe kamar Standar', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2b-roomtype-ekonomi', 'Ekonomi', 2, '["AC","TV","WiFi","Kamar Mandi Dalam"]', 'Tipe kamar Ekonomi', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('m2b-roomtype-vip','VIP', '["AC","TV","WiFi","Kamar Mandi Dalam","Kulkas","Balkon"]'),
      ('m2b-roomtype-standar','Standar', '["AC","TV","WiFi","Kamar Mandi Dalam"]'),
      ('m2b-roomtype-ekonomi','Ekonomi', '["AC","TV","WiFi","Kamar Mandi Dalam"]')
    ) AS expected("id","nama","fasilitas")
    LEFT JOIN "RoomType" rt ON rt."id" = expected."id"
    WHERE rt."id" IS NULL OR rt."nama" <> expected."nama"
      OR rt."kapasitas" <> 2 OR rt."fasilitas" <> expected."fasilitas"
      OR NOT rt."aktif"
  ) THEN
    RAISE EXCEPTION 'A production-seed RoomType ID already exists with different values.';
  END IF;

END $$;

INSERT INTO "Room" ("id", "nomor", "lantai", "roomTypeId", "status", "aktif", "createdAt", "updatedAt")
SELECT
  'm2b-room-' || rooms."nomor",
  rooms."nomor",
  NULL,
  rooms."roomTypeId",
  'TERSEDIA',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (VALUES
  ('01','m2b-roomtype-vip'),('02','m2b-roomtype-vip'),('03','m2b-roomtype-vip'),
  ('04','m2b-roomtype-vip'),('05','m2b-roomtype-vip'),('06','m2b-roomtype-vip'),
  ('07','m2b-roomtype-vip'),('08','m2b-roomtype-vip'),('09','m2b-roomtype-vip'),
  ('10','m2b-roomtype-vip'),('11','m2b-roomtype-ekonomi'),('12A','m2b-roomtype-ekonomi'),
  ('12','m2b-roomtype-ekonomi'),('14','m2b-roomtype-ekonomi'),('15','m2b-roomtype-ekonomi'),
  ('16','m2b-roomtype-ekonomi'),('17','m2b-roomtype-ekonomi'),('18','m2b-roomtype-standar'),
  ('19','m2b-roomtype-standar'),('20','m2b-roomtype-standar'),('21','m2b-roomtype-standar')
) AS rooms("nomor","roomTypeId")
ON CONFLICT ("nomor") DO NOTHING;

INSERT INTO "RoomTypeTariff" (
  "id", "roomTypeId", "tarifDasar", "tarifLebih2Tamu", "berlakuSejak",
  "createdAt", "updatedAt"
)
SELECT expected."id", expected."roomTypeId", expected."tarifDasar", expected."tarifLebih2Tamu",
       TIMESTAMP '1999-12-31 17:00:00', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('m2b-tariff-vip','m2b-roomtype-vip',180000::double precision,220000::double precision),
  ('m2b-tariff-standar','m2b-roomtype-standar',100000::double precision,150000::double precision),
  ('m2b-tariff-ekonomi','m2b-roomtype-ekonomi',80000::double precision,110000::double precision)
) AS expected("id","roomTypeId","tarifDasar","tarifLebih2Tamu")
ON CONFLICT ("roomTypeId", "berlakuSejak") DO NOTHING;

INSERT INTO "ExpenseCategory" ("id", "nama", "departemen", "kodeUsali", "aktif", "createdAt", "updatedAt")
VALUES
  ('m2b-expense-utilities', 'Listrik, Air & Internet', 'TAK_TERDISTRIBUSI', 'UTIL', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2b-expense-rooms', 'Perlengkapan Kamar & Kebersihan', 'KAMAR', 'ROOMS', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2b-expense-maintenance', 'Perbaikan & Pemeliharaan', 'TAK_TERDISTRIBUSI', 'POM', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2b-expense-payroll', 'Gaji & Tunjangan', 'TAK_TERDISTRIBUSI', 'A&G', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2b-expense-fnb', 'Bahan Makanan & Minuman', 'FNB', 'F&B', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('m2b-expense-other', 'Lain-lain', 'TAK_TERDISTRIBUSI', 'OTHER', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('01','m2b-roomtype-vip'),('02','m2b-roomtype-vip'),('03','m2b-roomtype-vip'),
      ('04','m2b-roomtype-vip'),('05','m2b-roomtype-vip'),('06','m2b-roomtype-vip'),
      ('07','m2b-roomtype-vip'),('08','m2b-roomtype-vip'),('09','m2b-roomtype-vip'),
      ('10','m2b-roomtype-vip'),('11','m2b-roomtype-ekonomi'),('12A','m2b-roomtype-ekonomi'),
      ('12','m2b-roomtype-ekonomi'),('14','m2b-roomtype-ekonomi'),('15','m2b-roomtype-ekonomi'),
      ('16','m2b-roomtype-ekonomi'),('17','m2b-roomtype-ekonomi'),('18','m2b-roomtype-standar'),
      ('19','m2b-roomtype-standar'),('20','m2b-roomtype-standar'),('21','m2b-roomtype-standar')
    ) AS expected("nomor","roomTypeId")
    LEFT JOIN "Room" room ON room."nomor" = expected."nomor"
    WHERE room."id" IS NULL OR room."id" <> 'm2b-room-' || expected."nomor"
      OR room."roomTypeId" <> expected."roomTypeId" OR room."lantai" IS NOT NULL
      OR room."status" <> 'TERSEDIA' OR NOT room."aktif"
  ) THEN
    RAISE EXCEPTION 'A production-seed room is missing or differs from the requested room map.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('m2b-tariff-vip','m2b-roomtype-vip',180000::double precision,220000::double precision),
      ('m2b-tariff-standar','m2b-roomtype-standar',100000::double precision,150000::double precision),
      ('m2b-tariff-ekonomi','m2b-roomtype-ekonomi',80000::double precision,110000::double precision)
    ) AS expected("id","roomTypeId","tarifDasar","tarifLebih2Tamu")
    LEFT JOIN "RoomTypeTariff" tariff
      ON tariff."roomTypeId" = expected."roomTypeId"
      AND tariff."berlakuSejak" = TIMESTAMP '1999-12-31 17:00:00'
    WHERE tariff."id" IS NULL OR tariff."id" <> expected."id"
      OR (tariff."tarifDasar", tariff."tarifLebih2Tamu") IS DISTINCT FROM
         (expected."tarifDasar", expected."tarifLebih2Tamu")
  ) THEN
    RAISE EXCEPTION 'An initial production tariff conflicts with the requested seed values.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('m2b-expense-utilities','Listrik, Air & Internet','TAK_TERDISTRIBUSI'),
      ('m2b-expense-rooms','Perlengkapan Kamar & Kebersihan','KAMAR'),
      ('m2b-expense-maintenance','Perbaikan & Pemeliharaan','TAK_TERDISTRIBUSI'),
      ('m2b-expense-payroll','Gaji & Tunjangan','TAK_TERDISTRIBUSI'),
      ('m2b-expense-fnb','Bahan Makanan & Minuman','FNB'),
      ('m2b-expense-other','Lain-lain','TAK_TERDISTRIBUSI')
    ) AS expected("id","nama","departemen")
    LEFT JOIN "ExpenseCategory" category ON category."id" = expected."id"
    WHERE category."id" IS NULL OR category."nama" <> expected."nama"
      OR category."departemen" <> expected."departemen" OR NOT category."aktif"
  ) THEN
    RAISE EXCEPTION 'An expense category seed ID already exists with different values.';
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Property"
    WHERE "id" = 'm2b-property'
      AND ("nama" <> 'DIN.AR' OR "zonaWaktu" <> 'Asia/Jakarta' OR "jamCheckIn" <> '13:00'
        OR "jamCheckOut" <> '12:00' OR "cutOffHariBisnis" <> '00:00' OR "mataUang" <> 'IDR'
        OR "over2RateMode" <> 'REPLACEMENT' OR NOT "childrenCountTowardOver2"
        OR "earlyCheckInFeePerHour" <> 0 OR "lateCheckOutPct" <> 10
        OR "requireAddressForAllGuests" OR "bukuTamuPrefix" <> '' OR "bukuTamuZeroPad" <> 0
        OR "bukuTamuResetPeriod" <> 'YEARLY' OR "bukuTamuStartingNumber" <> 1
        OR "setoranRumusMode" <> 'TUNAI_MIN_TUNAI_EXPENSE' OR "kasAwalSetoran" <> 0)
  ) THEN
    RAISE EXCEPTION 'Existing default-property settings differ from the production seed; inspect before proceeding.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "TaxConfig"
    WHERE "id" = 'm2b-taxconfig-zero'
      AND ("pajakDaerahPct" <> 0 OR "serviceChargePct" <> 0 OR NOT "aktif"
        OR "modeHarga" <> 'EXCLUSIVE' OR "berlakuSejak" <> TIMESTAMP '1999-12-31 17:00:00')
  ) THEN
    RAISE EXCEPTION 'Existing production tax seed differs from the requested 0%% / 0%% configuration.';
  END IF;
END $$;

SELECT 'Property' AS seeded_entity, COUNT(*) AS seeded_count FROM "Property" WHERE "id" = 'm2b-property'
UNION ALL SELECT 'TaxConfig', COUNT(*) FROM "TaxConfig" WHERE "id" = 'm2b-taxconfig-zero'
UNION ALL SELECT 'RoomType', COUNT(*) FROM "RoomType" WHERE "id" IN ('m2b-roomtype-vip','m2b-roomtype-standar','m2b-roomtype-ekonomi')
UNION ALL SELECT 'Room', COUNT(*) FROM "Room" WHERE "id" LIKE 'm2b-room-%'
UNION ALL SELECT 'RoomTypeTariff', COUNT(*) FROM "RoomTypeTariff" WHERE "id" IN ('m2b-tariff-vip','m2b-tariff-standar','m2b-tariff-ekonomi')
UNION ALL SELECT 'ExpenseCategory', COUNT(*) FROM "ExpenseCategory" WHERE "id" LIKE 'm2b-expense-%'
ORDER BY seeded_entity;

\if :apply
  COMMIT;
  \echo 'Production seed applied.'
\else
  ROLLBACK;
  \echo 'Dry-run complete; transaction rolled back.'
\endif
