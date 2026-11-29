# Runbook: Milestone `M2` Scratch & Restored-Backup Verification (`B2`, `Item 8`)

Status: **Ready for Operator Scratch & Restored-Copy Execution (Nothing Run Against Any DB Yet)**

> [!IMPORTANT]
> - This project applies database schema changes via **versioned raw SQL (`migration.sql` / `rollback.sql`) ONLY**. **NEVER run `prisma migrate deploy` or `prisma db push`** against staging or production.
> - `migration.sql` is **NOT idempotent** — never execute it twice without running `rollback.sql` in between.
> - Every CLI/SQL verification script (`scripts/verify-m2.sql`, `scripts/reconcile-rooms-dry-run.ts`, `scripts/rotate-encryption-key.ts`) **refuses to run unless `CONFIRM_DB_HOST` exactly matches the target database hostname**.

---

## 1. Environment Setup & Host Guard (`CONFIRM_DB_HOST`)

Point `DATABASE_URL` and `DIRECT_URL` **exclusively** to your local disposable scratch or restored-backup PostgreSQL instance, and set `CONFIRM_DB_HOST` to that exact hostname:

```powershell
# Example: disposable local PostgreSQL on 127.0.0.1:54329
$env:DATABASE_URL    = "postgresql://postgres:postgres@127.0.0.1:54329/dinar_m2_scratch"
$env:DIRECT_URL      = "postgresql://postgres:postgres@127.0.0.1:54329/dinar_m2_scratch"
$env:CONFIRM_DB_HOST = "127.0.0.1"
```

---

## 2. Phase A — Empty Scratch PostgreSQL & `prisma migrate diff` Drift Check

1. **Create an empty scratch database** (`dinar_m2_scratch`) on disposable local PostgreSQL (`127.0.0.1`).
2. **Generate and apply the `master` baseline DDL onto `dinar_m2_scratch`:**
   ```powershell
   git -C "d:\Sistem Manajemen Hotel\hotel-app" show master:prisma/schema.prisma > "$env:TEMP\master.schema.prisma"
   pnpm --dir "d:\Sistem Manajemen Hotel\hotel-app" exec prisma migrate diff `
     --from-empty `
     --to-schema-datamodel "$env:TEMP\master.schema.prisma" `
     --script > "$env:TEMP\baseline_master.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "$env:TEMP\baseline_master.sql"
   ```
3. **Apply `migration.sql` once:**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 `
     -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql"
   ```
4. **Run `prisma migrate diff` for schema drift:**
   ```powershell
   pnpm --dir "d:\Sistem Manajemen Hotel\hotel-app" exec prisma migrate diff `
     --from-url "$env:DIRECT_URL" `
     --to-schema-datamodel "d:\Sistem Manajemen Hotel\hotel-app\prisma\schema.prisma" `
     --script
   ```
   - **Expected:** Zero table or column differences (only PostgreSQL-specific partial `WHERE` index predicates such as `"Kunjungan_bukuTamuPeriode_nomorBukuTamu_key"` and `CHECK` constraints, which Prisma PSL does not model, may appear; verify all 16 M2 indexes and 20 `CHECK` constraints via `scripts/verify-m2.sql` in Step 5).
5. **Run read-only `scripts/verify-m2.sql`:**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -v confirm_db_host="$env:CONFIRM_DB_HOST" `
     -f "d:\Sistem Manajemen Hotel\hotel-app\scripts\verify-m2.sql"
   ```

---

## 3. Phase B — Restored Backup Copy, Row Counts, Data Scripts, Rollback & Re-Apply

1. **Restore your backup into a disposable local database** (`dinar_m2_restored`) and update `$env:DATABASE_URL` / `$env:DIRECT_URL` (`$env:CONFIRM_DB_HOST = "127.0.0.1"`).
2. **Snapshot pre-migration row counts (`pre_counts.txt`):**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -v confirm_db_host="$env:CONFIRM_DB_HOST" `
     -f "d:\Sistem Manajemen Hotel\hotel-app\scripts\verify-m2.sql" > "$env:TEMP\pre_counts.txt"
   ```
3. **Apply `migration.sql` once and compare row counts (`post_ddl_counts.txt`):**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 `
     -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -v confirm_db_host="$env:CONFIRM_DB_HOST" `
     -f "d:\Sistem Manajemen Hotel\hotel-app\scripts\verify-m2.sql" > "$env:TEMP\post_ddl_counts.txt"
   ```
   - **Expected:** Every baseline table has the **exact same row count** as `pre_counts.txt`; all 9 new M2 tables (`FinancialSecurityConfig`, `FinancialUnlockSession`, `ImportBatch`, `ImportMappingTemplate`, `Kunjungan`, `LoginAttemptLog`, `LoginThrottle`, `RoomTypeTariff`, `SequenceCounter`) have `0` rows; all 16 M2 indexes and 20 `CHECK` constraints are present.
4. **Run data scripts in order (`data-01` .. `data-05`):**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-01-property-checkin-1300.up.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-02-taxconfig-zero.up.sql"
   # NOTE: data-03 WILL abort with RAISE EXCEPTION if RoomType rows are still named
   # 'Standard'/'Deluxe'/'Suite' instead of active 'VIP'/'Standar'/'Ekonomi' (expected D5 guard!).
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-03-initial-room-type-tariffs.up.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-04-early-checkin-zero.up.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-05-property-cutoff-0000.up.sql"
   ```
5. **Run read-only room reconciliation dry-run (`CONFIRM_DB_HOST` enforced):**
   ```powershell
   pnpm --dir "d:\Sistem Manajemen Hotel\hotel-app" exec tsx scripts/reconcile-rooms-dry-run.ts
   ```
6. **Roll back data scripts in reverse order + run `rollback.sql`, then compare row counts:**
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-05-property-cutoff-0000.down.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-04-early-checkin-zero.down.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-03-initial-room-type-tariffs.down.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-02-taxconfig-zero.down.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-01-property-checkin-1300.down.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 `
     -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\rollback.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -v confirm_db_host="$env:CONFIRM_DB_HOST" `
     -f "d:\Sistem Manajemen Hotel\hotel-app\scripts\verify-m2.sql" > "$env:TEMP\post_rollback_counts.txt"
   ```
   - **Expected:** All 9 M2 tables are gone; baseline row counts match `pre_counts.txt` (`TaxConfig` has `+1` deactivated row `'taxconfig-dinar-zero-20261129'` per `D5` non-deletion rule).
7. **Re-apply `migration.sql` once** and run `scripts/verify-m2.sql` to confirm clean re-application after rollback:
   ```powershell
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 `
     -f "d:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql"
   psql "$env:DIRECT_URL" -v ON_ERROR_STOP=1 -v confirm_db_host="$env:CONFIRM_DB_HOST" `
     -f "d:\Sistem Manajemen Hotel\hotel-app\scripts\verify-m2.sql"
   ```
