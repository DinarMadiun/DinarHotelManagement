# M2 Fresh-Build Rehearsal & Optional Legacy Restore

Status: **Files only. Do not execute against any database until the operator explicitly starts the rehearsal.**

> [!IMPORTANT]
> - Use a **fresh PowerShell session**. Set variables manually; **do not load `.env.vercel`**.
> - This branch's M0 login code requires the M2 schema (`User.mustChangePassword`; the current M2 schema also includes `User.sessionVersion`). **M0 as implemented on this branch is no longer deployable without the M2 migration. Never deploy this branch against the old/pre-M2 database.** If an M0-only release is needed first, deploy the earlier M0 artifact that does not select these columns.
> - `psql` must be installed and available on `PATH` for actual SQL applies below (or use an equivalent guarded `docker exec` workflow); `-DryRun` and the offline guard tests do not invoke it.
> - Every raw SQL file, including generated baseline DDL and read-only `verify-m2.sql`, must run through `scripts/m2-apply.ps1`; the M2B production seed uses its own guarded `scripts/m2b-seed.ps1` wrapper. The wrappers check the host, require typed database confirmation, and pass `ON_ERROR_STOP`.
> - `scripts/m2-apply.ps1` requires `DIRECT_URL` and `DATABASE_URL` to resolve to the same host, port, and database name. It only accepts database names containing `scratch` or `restored`, allows only local hosts by default, and permanently refuses Supabase, Neon, and Vercel hosts even with `-AllowRemote`.
> - `m2-apply.ps1` rejects libpq target overrides (`PGHOST`, `PGHOSTADDR`, `PGDATABASE`, `PGSERVICE`, `PGSERVICEFILE`) and URL query parameters other than `sslmode` and `connect_timeout`. For a real apply, it passes the password to the `psql` child process through `PGPASSWORD`; the password is not placed on the command line.
> - **Never run `prisma db push`**: it omits PostgreSQL `CHECK` constraints and partial indexes. Use the reviewed raw SQL workflow only; never run `prisma migrate deploy`.
> - `migration.sql` is **not idempotent**. Run it once per fresh database. Use `rollback.sql` only for an intentional disposable rehearsal rollback.
> - The M2B production seed must **not** be applied until the owner confirms the corrected room mapping. Do not proceed past that gate before approval.
> - Static inventory from the files (no DB connection): 27 Prisma models, 9 M2 `CREATE TABLE`s containing 72 columns, 34 `ADD COLUMN`s (106 column definitions across both operations), 17 indexes, and 54 named constraints including 24 `CHECK`s. The 17 indexes include the partial unique `Kunjungan_bukuTamuPeriode_nomorBukuTamu_key` and `LoginThrottle_updatedAt_idx` (migration line 291).
> - Count reconciliation: the old 31-column tally omitted `User.mustChangePassword`; the later 32-column tally included it, and `User.sessionVersion` brought the total to 33. The approved `Guest.tamuLangganan` opt-in column brings the count to 34. The old 16-index tally omitted `LoginThrottle_updatedAt_idx` (line 291), not the Kunjungan partial index. The old 20-CHECK tally used a superseded migration inventory: six old constraints were removed (`Property_lateCheckOutMode_check`, `Property_lateCheckOutGraceMinutes_check`, `Invoice_jenis_check`, `Invoice_tambahan_requires_paymentId_check`, `Invoice_status_check`, `Invoice_void_fields_check`) and ten current constraints were added (`Property_setoranRumusMode_check`, `Property_kasAwalSetoran_check`, `ImportMappingTemplate_headerRowIndex_check`, `ImportBatch_counts_nonnegative_check`, `ImportBatch_status_check`, `ImportBatch_rollback_fields_check`, `DailyClose_setoran_consistency_check`, `LoginThrottle_scopeType_check`, `LoginThrottle_failedCount_check`, `LoginAttemptLog_unknown_no_verbatim_check`). Net count: 20 - 6 + 10 = 24. Use 34 / 17 / 24.

## 1. Fresh PowerShell Session & Target Guard

Open a fresh PowerShell session and change to the application directory:

```powershell
Set-Location "D:\Sistem Manajemen Hotel\hotel-app"
```

Point both application and direct URLs at the same disposable scratch database. The parsed host, port, and database name in both URLs must match. `CONFIRM_DB_HOST` must exactly match the canonical host string printed by the wrapper; for example, `localhost` is not equal to `127.0.0.1`. For IPv6 loopback, use `::1`.

```powershell
$env:DATABASE_URL    = "postgresql://postgres:postgres@127.0.0.1:54329/dinar_m2_scratch"
$env:DIRECT_URL      = "postgresql://postgres:postgres@127.0.0.1:54329/dinar_m2_scratch"
$env:CONFIRM_DB_HOST = "127.0.0.1"
```

Use `-DryRun` first to validate both URLs and the target without invoking `psql` or connecting to a database:

```powershell
.\scripts\m2-apply.ps1 `
  -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql" `
  -DryRun
```

By default, the wrapper allows only `localhost`, `127.0.0.1`, and `::1`. `-AllowRemote` permits other non-protected hosts; it never permits Supabase, Neon, or Vercel hosts. The wrapper prints the host and database name. It asks for the exact database name before every SQL write. Never copy a production URL into this session.

The host comparison uses the host parsed from the URL (canonicalized for IP addresses); type that exact printed host into `CONFIRM_DB_HOST`. Do not set any of `PGHOST`, `PGHOSTADDR`, `PGDATABASE`, `PGSERVICE`, or `PGSERVICEFILE` in the session. URL query strings may contain only `sslmode` and `connect_timeout`; target-overriding parameters such as `host`, `hostaddr`, `dbname`, `service`, `port`, `user`, and `options` are refused.

Run the offline process-isolated guard tests at any time; they use dummy URLs, invoke only `-DryRun`, and do not call `psql` or access a database:

```powershell
.\scripts\test-m2-apply-guards.ps1
```

## Dev database build (local-only)

Use only a new, empty local scratch database. This branch's M0 login code requires the M2 schema, so the app must not be booted against the old/pre-M2 database. Set `DATABASE_URL`, `DIRECT_URL`, and `CONFIRM_DB_HOST` as described in §1; run `-DryRun` and verify the printed host/database before applying anything.

Windows PowerShell's `>` redirection writes UTF-16, which can make Prisma-generated SQL unreadable to `psql`. Use `Out-File -Encoding ascii` for the checked-in ASCII master schema and generated SQL. All raw SQL files—including the baseline, migration, and read-only verification script—must go through `m2-apply.ps1`; do not call `psql` directly.

1. Generate baseline DDL from the `master` schema and apply it through the wrapper:

   ```powershell
   git -C "D:\Sistem Manajemen Hotel\hotel-app" show master:prisma/schema.prisma |
     Out-File -FilePath "$env:TEMP\master.schema.prisma" -Encoding ascii

   pnpm --dir "D:\Sistem Manajemen Hotel\hotel-app" exec prisma migrate diff `
     --from-empty `
     --to-schema-datamodel "$env:TEMP\master.schema.prisma" `
     --script |
     Out-File -FilePath "$env:TEMP\baseline_master.sql" -Encoding ascii

   .\scripts\m2-apply.ps1 -SqlFile "$env:TEMP\baseline_master.sql"
   ```

2. Apply the M2 migration once, through the same wrapper:

   ```powershell
   .\scripts\m2-apply.ps1 `
     -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql"
   ```

3. Run the local development seed, not the M2B production seed:

   ```powershell
   pnpm --dir "D:\Sistem Manajemen Hotel\hotel-app" exec tsx prisma/seed.ts
   ```

   `prisma/seed.ts` statically type-checks against the current M2 Prisma client and its upsert fields exist in the schema. `User.mustChangePassword` and `User.sessionVersion` are omitted intentionally because their M2 defaults are `false` and `0`. The seed creates development/demo accounts and master data; use it only in a disposable local database, never in production.

4. Run `verify-m2.sql` through the wrapper. `m2-apply.ps1` supplies `confirm_db_host` from the validated target and enables `ON_ERROR_STOP`:

   ```powershell
   .\scripts\m2-apply.ps1 `
     -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\scripts\verify-m2.sql"
   ```

5. Boot the app against that same scratch database and smoke-test login/password change, dashboard, and room list:

   ```powershell
   pnpm --dir "D:\Sistem Manajemen Hotel\hotel-app" dev
   ```

   This is a local-only rehearsal. It does not complete the production Phase A gate or authorize deployment.

Application/Prisma environment variable names (the `.env.example` template contains names only):

- Required for the current app/schema: `DATABASE_URL`, `NEXTAUTH_SECRET`, `ENCRYPTION_KEY`.
- Required for Prisma direct operations and guarded database scripts: `DIRECT_URL`.
- Required when the unknown-username HMAC login path is enabled: `LOGIN_ATTEMPT_HMAC_SECRET`.
- Optional: `SEED_DEFAULT_PASSWORD_HASH` (override for the known seed-password detector); `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and `SUPABASE_PUBLISHABLE_KEY` (only for Supabase storage/client operations).
- `CONFIRM_DB_HOST` is an operator-only guard variable, not an app secret. Do not print it or any connection URL when reporting rehearsal results.

## 2. Phase A — Fresh Build Rehearsal (Required for Option B)

Run this on an **empty scratch database**. This rehearsal covers the master baseline DDL, `migration.sql`, the M2B production seed, `verify-m2.sql`, app boot, and a smoke test. The seed apply step remains blocked until the owner confirms the room mapping.

### Static file check (no DB)

Run the source-only checker before any database rehearsal:

```powershell
pnpm exec tsx scripts/check-m2-static.ts
```

Expected counts: 27 models, 9 created tables, 34 added columns, 17 indexes, 54 named constraints, and 24 named CHECK constraints. Expected M2 added columns: 34; expected M2 indexes: 17; expected M2 CHECK constraints: 24. It checks migration/rollback object coverage, Prisma declarations, and the 34 added-column, 17-index, and 24-CHECK inventories and expected-count constants in `verify-m2.sql`. Prisma does not model CHECK constraints or the one partial unique index; the checker reports those separately.

The 34 `ADD COLUMN` clauses by table are: `DailyClose` 6 (`calcVersion`, `cutOffJam`, `kasDiharapkan`, `kasFisikHitung`, `selisihKas`, `catatanSetoran`); `Folio` 1 (`importBatchId`); `FolioCharge` 1 (`importBatchId`); `Guest` 2 (`importBatchId`, `tamuLangganan`); `Payment` 2 (`paymentGroupId`, `importBatchId`); `Property` 14 (`rekeningTransfer`, `namaPenandatangan`, `over2RateMode`, `childrenCountTowardOver2`, `maxGuestsPerRoom`, `earlyCheckInFeePerHour`, `lateCheckOutPct`, `requireAddressForAllGuests`, `bukuTamuPrefix`, `bukuTamuZeroPad`, `bukuTamuResetPeriod`, `bukuTamuStartingNumber`, `setoranRumusMode`, `kasAwalSetoran`); `Reservation` 6 (`kunjunganId`, `importBatchId`, `lateCheckOutWaivedFee`, `lateCheckOutWaivedReason`, `lateCheckOutWaivedAt`, `lateCheckOutWaivedById`); and `User` 2 (`mustChangePassword`, `sessionVersion`). Total: 6+1+1+2+2+14+6+2 = 34. The earlier 31-column tally omitted `mustChangePassword`; the later 32 tally included it, and `sessionVersion` brought the total to 33. `Guest.tamuLangganan` is the approved 34th addition. Separately, the 9 new tables define 72 columns. Together the migration contains 106 column definitions (72 in `CREATE TABLE`, 34 in `ADD COLUMN`).

For an existing local M2 scratch database, the guarded development-only SQL pair is `prisma/scripts/dev-add-tamu-langganan.up.sql` and `.down.sql`. They require matching confirmed host/database values and a database name containing `scratch`; do not run them as part of this static check or against any other database.

1. Create an empty local disposable PostgreSQL database named `dinar_m2_scratch`.
2. Generate and apply the master baseline DDL through the guarded wrapper:

   ```powershell
   git -C "D:\Sistem Manajemen Hotel\hotel-app" show master:prisma/schema.prisma |
     Out-File -FilePath "$env:TEMP\master.schema.prisma" -Encoding ascii
   pnpm --dir "D:\Sistem Manajemen Hotel\hotel-app" exec prisma migrate diff `
     --from-empty `
     --to-schema-datamodel "$env:TEMP\master.schema.prisma" `
     --script |
     Out-File -FilePath "$env:TEMP\baseline_master.sql" -Encoding ascii
   .\scripts\m2-apply.ps1 -SqlFile "$env:TEMP\baseline_master.sql"
   ```

3. Apply the M2 schema migration **once**:

   ```powershell
   .\scripts\m2-apply.ps1 `
     -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql"
   ```

4. Preview the production seed (the transaction is rolled back by default):

   ```powershell
   .\scripts\m2b-seed.ps1
   ```

   Do not use `-Apply` until the owner confirms the mapping: VIP `01`–`10`; Ekonomi `11`, `12A`, `12`, `14`–`17`; Standar `18`–`21`; no room `13`. If the target is a protected remote host, pass `-AllowRemote` only after independently verifying the new production target. After approval, apply with:

   ```powershell
   .\scripts\m2b-seed.ps1 -Apply -ConfirmRoomMapping
   ```

   The production seed creates property settings (`DIN.AR`, check-in `13:00`, check-out `12:00`, business cut-off `00:00`, early check-in `0`, late check-out `10%`), zero tax/service charge, three room types and tariffs effective `2000-01-01 00:00 WIB`, the 21 rooms, and a trimmed expense-category list. It creates **no users or demo/operational data**. Create a test/staff account separately with `scripts/create-admin-account.ts`; the generated password is shown once and the account requires a password change.

5. Run the read-only verification script. Its host guard requires `-v confirm_db_host` and an exact match to psql's connected host. It asserts all 34 expected added columns, the 17 named M2 indexes, and the 24 named M2 CHECK constraints, then lists the index/constraint definitions. The host-guarded query verifies database state and does not modify it:

   ```powershell
   .\scripts\m2-apply.ps1 `
     -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\scripts\verify-m2.sql"
   ```

   Host-guard section from `scripts/verify-m2.sql`:

   ```sql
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
   ```

6. Boot the application against the same scratch database. If authenticated smoke tests need an account, create a temporary one separately:

   ```powershell
   pnpm --dir "D:\Sistem Manajemen Hotel\hotel-app" exec tsx scripts/create-admin-account.ts `
     --username rehearsal-admin --name "Rehearsal Admin" --apply
   ```

   If the host is remote, also pass `--allow-remote`. Type the exact database name when prompted; copy the one-time password from the terminal and test login/password-change plus the basic dashboard and room list. Do not create real guest or financial data during the rehearsal.
7. Compare generated schema to `schema.prisma` with `prisma migrate diff` and inspect the PostgreSQL-only `CHECK` constraints and partial indexes via `verify-m2.sql`.

The M2B production-seed rollback is separately guarded and dry-run by default:

```powershell
.\scripts\m2b-seed.ps1 -Rollback
```

Only for an approved fresh-database rollback, use `-Apply -Rollback -ConfirmRoomMapping` and type the exact database name. It refuses to delete seed rows after operational data or seed dependencies exist.

## 3. Phase B — Optional Restored Copy (Option A Only)

This phase is optional and is not part of the selected go-live path. Use only a disposable restored copy of the old dummy database. The database name must contain `restored`; all schema/data SQL including rollback must go through `scripts/m2-apply.ps1`.

1. Restore the backup to a disposable local database such as `dinar_m2_restored`; when testing the room fixture, use a test copy named `dinar_m2_restored_scratch`. Set `DATABASE_URL`, `DIRECT_URL`, and `CONFIRM_DB_HOST` for that target in a fresh PowerShell session.
2. Snapshot counts with the read-only guarded `verify-m2.sql`.
3. Apply `migration.sql` once through `m2-apply.ps1`; compare counts and verify indexes/checks.
4. To exercise legacy `data-01`–`data-05`, name the disposable restored copy `dinar_m2_restored_scratch` from the start, then use the scratch-only fixture on that same copy. The fixture is outside `prisma/migrations` and refuses database names without `scratch`.

   ```powershell
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\scripts\fixtures\m2-roomtypes-fixture.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-01-property-checkin-1300.up.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-02-taxconfig-zero.up.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-03-initial-room-type-tariffs.up.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-04-early-checkin-zero.up.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-05-property-cutoff-0000.up.sql"
   pnpm --dir "D:\Sistem Manajemen Hotel\hotel-app" exec tsx scripts/reconcile-rooms-dry-run.ts
   ```

   `data-01`–`data-05` remain **legacy / Option-A-only**. Do not run them in the Option-B fresh-build rehearsal or on production. Do not use the M2B production seed in this restored-copy test.
5. Roll back legacy data scripts in reverse order, then roll back the M2 schema only if the rehearsal requires it:

   ```powershell
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-05-property-cutoff-0000.down.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-04-early-checkin-zero.down.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-03-initial-room-type-tariffs.down.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-02-taxconfig-zero.down.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\scripts\data-01-property-checkin-1300.down.sql"
   .\scripts\m2-apply.ps1 -SqlFile "D:\Sistem Manajemen Hotel\hotel-app\prisma\migrations\20261129000000_hotel_dinar_m2\rollback.sql"
   ```

   `rollback.sql` drops M2 tables and data. Take a verified backup before applying it.

## 4. Stop Gate

Do not start M2A. Stop after the file review and fresh-build rehearsal instructions; await owner confirmation of the room mapping before any M2B production-seed apply.
