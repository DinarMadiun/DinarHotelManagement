-- Data Script 03 (UP): Insert back-dated initial RoomTypeTariff rows (2000-01-01 00:00 WIB)
-- Documented matching rule (D5):
--   Matches ONLY active RoomType rows ("aktif" = true) whose case-insensitive trimmed name
--   lower(btrim("nama")) equals 'vip', 'standar', or 'ekonomi' (note: English 'standard' with
--   trailing 'd' intentionally does NOT match 'standar' until RoomType names are reconciled).
--   Reports matched counts via RAISE NOTICE and aborts with RAISE EXCEPTION unless
--   EXACTLY 3 active rows match (1 'vip', 1 'standar', 1 'ekonomi').
--   Does NOT insert, update, or delete any Room or RoomType rows.
-- Status: NOT RUN. Execute only after room-type reconciliation and partner approval.

BEGIN;

DO $$
DECLARE
  v_total_matched INTEGER;
  v_vip_count     INTEGER;
  v_standar_count INTEGER;
  v_ekonomi_count INTEGER;
  v_upserted      INTEGER;
BEGIN
  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE lower(btrim(rt."nama")) = 'vip'),
    COUNT(*) FILTER (WHERE lower(btrim(rt."nama")) = 'standar'),
    COUNT(*) FILTER (WHERE lower(btrim(rt."nama")) = 'ekonomi')
  INTO
    v_total_matched,
    v_vip_count,
    v_standar_count,
    v_ekonomi_count
  FROM "RoomType" rt
  WHERE rt."aktif" = true
    AND lower(btrim(rt."nama")) IN ('vip', 'standar', 'ekonomi');

  RAISE NOTICE 'data-03 RoomType match report: total=% (vip=%, standar=%, ekonomi=%)',
    v_total_matched, v_vip_count, v_standar_count, v_ekonomi_count;

  IF v_total_matched <> 3
     OR v_vip_count <> 1
     OR v_standar_count <> 1
     OR v_ekonomi_count <> 1 THEN
    RAISE EXCEPTION
      'data-03 aborted: expected exactly 3 active RoomType rows (1 VIP, 1 Standar, 1 Ekonomi by lower(btrim(nama))), but matched total=% (vip=%, standar=%, ekonomi=%). Reconcile RoomType rows first.',
      v_total_matched, v_vip_count, v_standar_count, v_ekonomi_count;
  END IF;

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
  WHERE rt."aktif" = true
    AND lower(btrim(rt."nama")) IN ('vip', 'standar', 'ekonomi')
  ON CONFLICT ("roomTypeId", "berlakuSejak") DO NOTHING;

  GET DIAGNOSTICS v_upserted = ROW_COUNT;
  RAISE NOTICE 'data-03 inserted % initial RoomTypeTariff row(s).', v_upserted;
END $$;

COMMIT;
