-- Hotel Din.Ar — Read-Only M2 Verification & Row-Count Snapshot (B2, Item 8)
-- Status: NOT RUN automatically. Writes NOTHING to the database.
-- Usage:
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -v confirm_db_host="$CONFIRM_DB_HOST" -f scripts/verify-m2.sql
--
-- Expected M2 objects from migration.sql. Keep these aligned with the static checker.
\set expected_m2_index_count 17
\set expected_m2_check_count 24
\set expected_m2_add_column_count 34
--
-- Host guard:
--   Refuses to execute unless -v confirm_db_host=<hostname> is passed AND matches psql's :HOST!

\if :{?confirm_db_host}
\else
  \echo 'ERROR: Missing required -v confirm_db_host=<CONFIRM_DB_HOST> variable.'
  \q 1
\endif

SELECT (
  btrim(:'confirm_db_host') <> ''
  AND btrim(:'HOST') <> ''
  AND btrim(:'confirm_db_host') = btrim(:'HOST')
) AS host_guard_ok
\gset

\if :host_guard_ok
  \echo 'Host guard passed: psql host matches CONFIRM_DB_HOST.'
\else
  \echo 'ERROR: psql host is empty or does not match CONFIRM_DB_HOST.'
  \q 1
\endif

BEGIN TRANSACTION READ ONLY;

-- 1. Fail if any M2 additive column is missing.
WITH expected_columns(table_name, column_name) AS (
  VALUES
    ('DailyClose', 'calcVersion'),
    ('DailyClose', 'cutOffJam'),
    ('DailyClose', 'kasDiharapkan'),
    ('DailyClose', 'kasFisikHitung'),
    ('DailyClose', 'selisihKas'),
    ('DailyClose', 'catatanSetoran'),
    ('Folio', 'importBatchId'),
    ('FolioCharge', 'importBatchId'),
    ('Guest', 'importBatchId'),
    ('Guest', 'tamuLangganan'),
    ('Payment', 'paymentGroupId'),
    ('Payment', 'importBatchId'),
    ('Property', 'rekeningTransfer'),
    ('Property', 'namaPenandatangan'),
    ('Property', 'over2RateMode'),
    ('Property', 'childrenCountTowardOver2'),
    ('Property', 'maxGuestsPerRoom'),
    ('Property', 'earlyCheckInFeePerHour'),
    ('Property', 'lateCheckOutPct'),
    ('Property', 'requireAddressForAllGuests'),
    ('Property', 'bukuTamuPrefix'),
    ('Property', 'bukuTamuZeroPad'),
    ('Property', 'bukuTamuResetPeriod'),
    ('Property', 'bukuTamuStartingNumber'),
    ('Property', 'setoranRumusMode'),
    ('Property', 'kasAwalSetoran'),
    ('Reservation', 'kunjunganId'),
    ('Reservation', 'importBatchId'),
    ('Reservation', 'lateCheckOutWaivedFee'),
    ('Reservation', 'lateCheckOutWaivedReason'),
    ('Reservation', 'lateCheckOutWaivedAt'),
    ('Reservation', 'lateCheckOutWaivedById'),
    ('User', 'mustChangePassword'),
    ('User', 'sessionVersion')
)
SELECT COUNT(*) = :expected_m2_add_column_count AS m2_add_column_count_ok
FROM expected_columns expected
JOIN information_schema.columns actual
  ON actual.table_schema = 'public'
  AND actual.table_name = expected.table_name
  AND actual.column_name = expected.column_name
\gset

\if :m2_add_column_count_ok
  \echo 'M2 additive column count passed.'
\else
  \echo 'ERROR: M2 additive column count differs from the expected count.'
  \q 1
\endif

-- 2. Fail if the reviewed M2 index/check inventory is incomplete.
SELECT COUNT(*) = :expected_m2_index_count AS m2_index_count_ok
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'ImportBatch_fileHash_sheetName_idx',
    'Kunjungan_guestId_idx',
    'Kunjungan_importBatchId_idx',
    'Kunjungan_bukuTamuPeriode_nomorBukuTamu_key',
    'Guest_importBatchId_idx',
    'Reservation_kunjunganId_idx',
    'Reservation_importBatchId_idx',
    'Folio_importBatchId_idx',
    'FolioCharge_importBatchId_idx',
    'Payment_paymentGroupId_idx',
    'Payment_importBatchId_idx',
    'RoomTypeTariff_roomTypeId_berlakuSejak_idx',
    'LoginAttemptLog_createdAt_idx',
    'LoginAttemptLog_userId_createdAt_idx',
    'LoginAttemptLog_unknownUsernameHash_createdAt_idx',
    'LoginThrottle_updatedAt_idx',
    'FinancialUnlockSession_userId_expiresAt_idx'
  )
\gset

\if :m2_index_count_ok
  \echo 'M2 index count passed.'
\else
  \echo 'ERROR: M2 index count differs from the expected count.'
  \q 1
\endif

SELECT COUNT(*) = :expected_m2_check_count AS m2_check_count_ok
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND contype = 'c'
  AND conname IN (
    'Property_over2RateMode_check',
    'Property_maxGuestsPerRoom_check',
    'Property_earlyCheckInFeePerHour_check',
    'Property_lateCheckOutPct_check',
    'Property_bukuTamuZeroPad_check',
    'Property_bukuTamuResetPeriod_check',
    'Property_bukuTamuStartingNumber_check',
    'Property_setoranRumusMode_check',
    'Property_kasAwalSetoran_check',
    'ImportMappingTemplate_headerRowIndex_check',
    'ImportBatch_counts_nonnegative_check',
    'ImportBatch_status_check',
    'ImportBatch_rollback_fields_check',
    'Kunjungan_nomorBukuTamu_positive_check',
    'Reservation_lateCheckOutWaived_check',
    'DailyClose_calcVersion_check',
    'DailyClose_setoran_consistency_check',
    'RoomTypeTariff_rates_nonnegative_check',
    'SequenceCounter_lastValue_check',
    'LoginThrottle_scopeType_check',
    'LoginThrottle_failedCount_check',
    'LoginAttemptLog_unknown_no_verbatim_check',
    'FinancialSecurityConfig_singleton_check',
    'FinancialSecurityConfig_failedAttempts_check'
  )
\gset

\if :m2_check_count_ok
  \echo 'M2 CHECK constraint count passed.'
\else
  \echo 'ERROR: M2 CHECK constraint count differs from the expected count.'
  \q 1
\endif

-- 3. Deterministic exact row counts across every table in schema public (zero PII selected)
SELECT
  c.relname AS table_name,
  (
    xpath(
      '/row/cnt/text()',
      query_to_xml(format('SELECT COUNT(*) AS cnt FROM public.%I', c.relname), false, true, '')
    )
  )[1]::text::bigint AS exact_row_count
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY c.relname;

-- 4. Verify M2 partial & lookup indexes when M2 migration is applied
SELECT
  indexname,
  tablename,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'ImportBatch_fileHash_sheetName_idx',
    'Kunjungan_guestId_idx',
    'Kunjungan_importBatchId_idx',
    'Kunjungan_bukuTamuPeriode_nomorBukuTamu_key',
    'Guest_importBatchId_idx',
    'Reservation_kunjunganId_idx',
    'Reservation_importBatchId_idx',
    'Folio_importBatchId_idx',
    'FolioCharge_importBatchId_idx',
    'Payment_paymentGroupId_idx',
    'Payment_importBatchId_idx',
    'RoomTypeTariff_roomTypeId_berlakuSejak_idx',
    'LoginAttemptLog_createdAt_idx',
    'LoginAttemptLog_userId_createdAt_idx',
    'LoginAttemptLog_unknownUsernameHash_createdAt_idx',
    'LoginThrottle_updatedAt_idx',
    'FinancialUnlockSession_userId_expiresAt_idx'
  )
ORDER BY indexname;

-- 5. Verify M2 CHECK constraints when M2 migration is applied
SELECT
  conrelid::regclass::text AS table_name,
  conname AS constraint_name,
  pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND contype = 'c'
ORDER BY table_name, constraint_name;

ROLLBACK;
