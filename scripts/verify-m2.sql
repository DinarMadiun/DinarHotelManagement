-- Hotel Din.Ar — Read-Only M2 Verification & Row-Count Snapshot (B2, Item 8)
-- Status: NOT RUN automatically. Writes NOTHING to the database.
-- Usage:
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -v confirm_db_host="$CONFIRM_DB_HOST" -f scripts/verify-m2.sql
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

-- 1. Deterministic exact row counts across every table in schema public (zero PII selected)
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

-- 2. Verify M2 partial & lookup indexes when M2 migration is applied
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

-- 3. Verify M2 CHECK constraints when M2 migration is applied
SELECT
  conrelid::regclass::text AS table_name,
  conname AS constraint_name,
  pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND contype = 'c'
ORDER BY table_name, constraint_name;

ROLLBACK;
