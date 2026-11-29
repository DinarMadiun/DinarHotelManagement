# Runbook: Milestone `M2` Scratch & Restored-Backup Verification (`B2`)

Status: **Documentation & Verification Runbook (Nothing Run Yet)**

> [!IMPORTANT]
> - This project applies database schema changes via **versioned raw SQL (`migration.sql` / `rollback.sql`) ONLY**. **NEVER run `prisma migrate deploy` or `prisma db push`** against staging or production.
> - `migration.sql` is **NOT idempotent** — never execute it twice without running `rollback.sql` in between.
> - Every CLI/SQL runner script in `M2` MUST refuse to execute unless `CONFIRM_DB_HOST` exactly equals the parsed hostname of `DIRECT_URL` / `DATABASE_URL` (preventing accidental execution against production).

---

## 1. Safety Host-Guard Pattern (`CONFIRM_DB_HOST`)

Before running any command below, set `DIRECT_URL` / `DATABASE_URL` to your **disposable scratch or restored-backup PostgreSQL instance** and export `CONFIRM_DB_HOST`:

```powershell
# Example for local disposable Postgres container on localhost:54329
$env:DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54329/dinar_m2_scratch"
$env:DIRECT_URL   = "postgresql://postgres:postgres@127.0.0.1:54329/dinar_m2_scratch"
$env:CONFIRM_DB_HOST = "127.0.0.1"
```

All M2 helper scripts (`scripts/reconcile-rooms-dry-run.ts` and `scripts/run-verify-m2.ts` when added in M2 code approval) enforce:

```ts
const parsedHost = new URL(process.env.DIRECT_URL || process.env.DATABASE_URL || '').hostname
if (!process.env.CONFIRM_DB_HOST || parsedHost !== process.env.CONFIRM_DB_HOST) {
  throw new Error(
    `Refusing to connect: target host "${parsedHost}" does not match CONFIRM_DB_HOST="${process.env.CONFIRM_DB_HOST ?? ''}"`
  )
}
```

---

## 2. Phase A — Empty Scratch PostgreSQL & Schema Drift Check

Verifies that `master` baseline + `migration.sql` matches the target `prisma/schema.prisma` with zero drift.

1. **Create two empty local databases** (`dinar_m2_baseline` and `dinar_m2_scratch`) on disposable local PostgreSQL (`127.0.0.1`).
2. **Load `master` baseline DDL into `dinar_m2_scratch`:**
   ```powershell
   git -C "d:\Sistem Manajemen Hotel\hotel-app" show master:prisma/schema.prisma > "$env:TEMP\master.schema.prisma"
   pnpm --dir "d:\Sistem Manajemen Hotel\hotel-app" exec prisma migrate diff `
     --from-empty `
     --to-schema-datamodel "$env:TEMP\master.schema.prisma" `
     --script > "$env:TEMP\baseline_master.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "$env:TEMP\baseline_master.sql"
   ```
3. **Apply `migration.sql` to `dinar_m2_scratch`:**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql"
   ```
4. **Check Prisma schema drift (`prisma migrate diff`):**
   ```powershell
   pnpm --dir "d:\Sistem Manajemen Hotel\hotel-app" exec prisma migrate diff `
     --from-url "$env:DIRECT_URL" `
     --to-schema-datamodel "d:\Sistem Manajemen Hotel\hotel-app\prisma\schema.prisma" `
     --exit-code
   ```
   - **Expected:** Exit code `0` (`No difference detected`), except for PostgreSQL partial `WHERE` index expressions and `CHECK` constraints that Prisma's PSL does not represent (verify via `verify-m2.sql` below).

---

## 3. Phase B — Restored Backup Copy, Row Counts, Data Scripts, Rollback & Re-Apply

1. **Restore backup into disposable `dinar_m2_restored` DB** (never point at live Supabase host!).
2. **Capture pre-migration row counts & invariants (`pre_counts.txt`):**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -v expected_host="$env:CONFIRM_DB_HOST" -f scripts/verify-m2.sql > pre_counts.txt
   ```
3. **Apply `migration.sql` once:**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -v expected_host="$env:CONFIRM_DB_HOST" -f scripts/verify-m2.sql > post_ddl_counts.txt
   ```
   - **Expected:** Every existing table has **identical row count** to `pre_counts.txt`; all 9 new tables have `0` rows; existing `DailyClose` rows have `calcVersion = 'LEGACY_UTC_V1'`.
4. **Apply `data-01` .. `data-05` in order:**
   - `data-01-property-checkin-1300.up.sql`
   - `data-02-taxconfig-zero.up.sql`
   - `data-03-initial-room-type-tariffs.up.sql` *(Note: **expected to abort with `RAISE EXCEPTION`** if the backup still has un-reconciled `RoomType` names like `'Standard'`/`'Deluxe'`/`'Suite'` instead of exact `'VIP'`/`'Standar'`/`'Ekonomi'`! Verify this guard fires cleanly when un-reconciled, and inserts `3` rows once `RoomType` names match).*
   - `data-04-early-checkin-zero.up.sql`
   - `data-05-property-cutoff-0000.up.sql`
5. **Run read-only 21-room reconciliation dry-run:**
   ```powershell
   pnpm --dir "d:\Sistem Manajemen Hotel\hotel-app" exec tsx scripts/reconcile-rooms-dry-run.ts
   ```
6. **Reverse data scripts (`data-05..01.down.sql`) and run `rollback.sql`:**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/scripts/data-05-property-cutoff-0000.down.sql
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/scripts/data-04-early-checkin-zero.down.sql
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/scripts/data-03-initial-room-type-tariffs.down.sql
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/scripts/data-02-taxconfig-zero.down.sql
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/scripts/data-01-property-checkin-1300.down.sql
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/migrations/20261129000000_hotel_dinar_m2/rollback.sql
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -v expected_host="$env:CONFIRM_DB_HOST" -f scripts/verify-m2.sql > post_rollback_counts.txt
   ```
   - **Expected:** `post_rollback_counts.txt` matches `pre_counts.txt` across all baseline tables *(note: `TaxConfig` has `+1` deactivated row `'taxconfig-dinar-zero-20261129'` because `data-02.down.sql` deactivates instead of deleting per `D5`)*.
7. **Re-apply `migration.sql` cleanly** and run `verify-m2.sql` one final time to confirm clean re-application after rollback.

---

## 4. Read-Only Verification SQL (`scripts/verify-m2.sql` Specification)

```sql
-- Read-only M2 verification & row-count snapshot (writes NOTHING)
-- Run with: psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -v expected_host="$CONFIRM_DB_HOST" -f scripts/verify-m2.sql

\if :{?expected_host}
\else
  \warn 'ERROR: Pass -v expected_host=<CONFIRM_DB_HOST>'
  \q 1
\endif

SELECT set_config('dinar.expected_host', :'expected_host', false);

DO $$
DECLARE
  v_expected TEXT := current_setting('dinar.expected_host', true);
  v_actual   TEXT := COALESCE(inet_server_addr()::text, 'local-socket');
BEGIN
  IF v_expected IS NULL OR btrim(v_expected) = '' THEN
    RAISE EXCEPTION 'CONFIRM_DB_HOST (expected_host) must be non-empty';
  END IF;
  RAISE NOTICE 'Connected server address=% (operator confirmed expected_host=%)', v_actual, v_expected;
END $$;

-- 1. Deterministic row counts across all public tables (no PII selected)
SELECT
  relname AS table_name,
  (xpath('/row/cnt/text()', query_to_xml(format('SELECT COUNT(*) AS cnt FROM public.%I', relname), false, true, '')))[1]::text::bigint AS exact_row_count
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY relname;

-- 2. Verify M2 tables, partial unique indexes, and CHECK constraints when applied
SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'Kunjungan_bukuTamuPeriode_nomorBukuTamu_key',
    'ImportBatch_fileHash_sheetName_idx',
    'Payment_paymentGroupId_idx',
    'LoginAttemptLog_attemptedUsername_createdAt_idx',
    'FinancialUnlockSession_userId_expiresAt_idx'
  )
ORDER BY indexname;

SELECT conrelid::regclass::text AS table_name, conname
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
  AND conname LIKE '%_check'
ORDER BY table_name, conname;
```
