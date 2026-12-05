-- Remove only the M2B production-seed records.
-- Use scripts/m2b-seed.ps1 -Rollback; dry-run is the default.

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
  IF EXISTS (SELECT 1 FROM "Reservation" WHERE "roomId" IN (SELECT "id" FROM "Room" WHERE "id" LIKE 'm2b-room-%')) THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: seeded rooms have reservations.';
  END IF;
  IF EXISTS (SELECT 1 FROM "Expense" WHERE "categoryId" LIKE 'm2b-expense-%')
     OR EXISTS (SELECT 1 FROM "RecurringExpense" WHERE "categoryId" LIKE 'm2b-expense-%') THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: seeded expense categories are in use.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "RoomTypeTariff"
    WHERE "roomTypeId" IN ('m2b-roomtype-vip','m2b-roomtype-standar','m2b-roomtype-ekonomi')
      AND "id" NOT IN ('m2b-tariff-vip','m2b-tariff-standar','m2b-tariff-ekonomi')
  ) THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: room types have tariffs outside the seed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "RatePlan"
    WHERE "roomTypeId" IN ('m2b-roomtype-vip','m2b-roomtype-standar','m2b-roomtype-ekonomi')
  ) THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: a seeded room type is used by a rate plan.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "RoomTypeTariff"
    WHERE "id" IN ('m2b-tariff-vip','m2b-tariff-standar','m2b-tariff-ekonomi')
      AND ("berlakuSejak" <> TIMESTAMP '1999-12-31 17:00:00'
        OR ("id" = 'm2b-tariff-vip' AND ("roomTypeId" <> 'm2b-roomtype-vip' OR "tarifDasar" <> 180000 OR "tarifLebih2Tamu" <> 220000))
        OR ("id" = 'm2b-tariff-standar' AND ("roomTypeId" <> 'm2b-roomtype-standar' OR "tarifDasar" <> 100000 OR "tarifLebih2Tamu" <> 150000))
        OR ("id" = 'm2b-tariff-ekonomi' AND ("roomTypeId" <> 'm2b-roomtype-ekonomi' OR "tarifDasar" <> 80000 OR "tarifLebih2Tamu" <> 110000)))
  ) THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: a seeded tariff has been changed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES
      ('m2b-roomtype-vip','VIP', '["AC","TV","WiFi","Kamar Mandi Dalam","Kulkas","Balkon"]'),
      ('m2b-roomtype-standar','Standar', '["AC","TV","WiFi","Kamar Mandi Dalam"]'),
      ('m2b-roomtype-ekonomi','Ekonomi', '["AC","TV","WiFi","Kamar Mandi Dalam"]')
    ) AS expected("id","nama","fasilitas")
    LEFT JOIN "RoomType" rt ON rt."id" = expected."id"
    WHERE rt."id" IS NOT NULL AND (rt."nama" <> expected."nama"
      OR rt."kapasitas" <> 2 OR rt."fasilitas" <> expected."fasilitas" OR NOT rt."aktif")
  ) THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: a seeded room type has been changed.';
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
    JOIN "ExpenseCategory" category ON category."id" = expected."id"
    WHERE category."nama" <> expected."nama" OR category."departemen" <> expected."departemen"
      OR NOT category."aktif"
  ) THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: an expense category has been changed.';
  END IF;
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
    RAISE EXCEPTION 'Cannot roll back M2B seed: property settings have been changed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "TaxConfig"
    WHERE "id" = 'm2b-taxconfig-zero'
      AND ("pajakDaerahPct" <> 0 OR "serviceChargePct" <> 0 OR NOT "aktif"
        OR "modeHarga" <> 'EXCLUSIVE' OR "berlakuSejak" <> TIMESTAMP '1999-12-31 17:00:00')
  ) THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: tax configuration has been changed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "Room"
    WHERE "id" LIKE 'm2b-room-%'
      AND ("nomor" NOT IN ('01','02','03','04','05','06','07','08','09','10','11','12A','12','14','15','16','17','18','19','20','21'))
  ) THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed: a seeded room has been changed.';
  END IF;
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
    RAISE EXCEPTION 'Cannot roll back M2B seed: a seeded room mapping or status has been changed.';
  END IF;
  IF EXISTS (SELECT 1 FROM "Guest")
     OR EXISTS (SELECT 1 FROM "Reservation")
     OR EXISTS (SELECT 1 FROM "Folio")
     OR EXISTS (SELECT 1 FROM "FolioCharge")
     OR EXISTS (SELECT 1 FROM "Payment")
     OR EXISTS (SELECT 1 FROM "Expense")
     OR EXISTS (SELECT 1 FROM "RecurringExpense")
     OR EXISTS (SELECT 1 FROM "DailyClose") THEN
    RAISE EXCEPTION 'Cannot roll back M2B seed after operational data exists.';
  END IF;
END $$;

SELECT 'Room' AS seeded_entity, COUNT(*) AS rollback_count FROM "Room" WHERE "id" LIKE 'm2b-room-%'
UNION ALL SELECT 'RoomTypeTariff', COUNT(*) FROM "RoomTypeTariff" WHERE "id" IN ('m2b-tariff-vip','m2b-tariff-standar','m2b-tariff-ekonomi')
UNION ALL SELECT 'RoomType', COUNT(*) FROM "RoomType" WHERE "id" IN ('m2b-roomtype-vip','m2b-roomtype-standar','m2b-roomtype-ekonomi')
UNION ALL SELECT 'TaxConfig', COUNT(*) FROM "TaxConfig" WHERE "id" = 'm2b-taxconfig-zero'
UNION ALL SELECT 'ExpenseCategory', COUNT(*) FROM "ExpenseCategory" WHERE "id" LIKE 'm2b-expense-%'
UNION ALL SELECT 'Property', COUNT(*) FROM "Property" WHERE "id" = 'm2b-property'
ORDER BY seeded_entity;

DELETE FROM "Room" WHERE "id" LIKE 'm2b-room-%';
DELETE FROM "RoomTypeTariff" WHERE "id" IN ('m2b-tariff-vip','m2b-tariff-standar','m2b-tariff-ekonomi');
DELETE FROM "RoomType" WHERE "id" IN ('m2b-roomtype-vip','m2b-roomtype-standar','m2b-roomtype-ekonomi');
DELETE FROM "TaxConfig" WHERE "id" = 'm2b-taxconfig-zero';
DELETE FROM "ExpenseCategory" WHERE "id" LIKE 'm2b-expense-%';
DELETE FROM "Property" WHERE "id" = 'm2b-property';

\if :apply
  COMMIT;
  \echo 'Production seed rollback applied.'
\else
  ROLLBACK;
  \echo 'Rollback dry-run complete; transaction rolled back.'
\endif
