# Hotel Din.Ar — Stage 2 Audit Update

Audit date: 2026-12-04 (targeted M2A/M6 refresh; broad static review dated 2026-12-02)
Scope: Brief v3 and Consolidated Work Order, with a targeted refresh of the current APOA/export, print, and M2A lint status.
Mode: documentation and source review only. No database connection, `psql`, DB-backed verification, or seed was run. Findings outside the explicitly refreshed rows retain the earlier review basis and were not re-audited in this pass.

## Executive summary

- M0/M1 work and much of the M2 file work are present. M2 remains unverified against a scratch database; M2B remains gated on owner room-mapping confirmation.
- M2A source implementation and Group 6 documentation/source checks are complete, but this is not database-backed or production acceptance. No database was accessed for this refresh.
- The APOA/WNA CSV has been removed. Nationality/WNA fields and counts remain, foreign-guest reporting is manual through the official APOA portal, and report downloads are authenticated, key-gated JSON attachments.
- The 10 dashboard effect errors and 3 dependency warnings reported after Group 5 are fixed; ESLint across M2A-touched source files passes. This targeted refresh does not re-audit the other findings retained from the December 2 review.
- Group 6 verification passed: 91 unit tests, `tsc --noEmit`, ESLint on M2A-touched source files, `pnpm build` with dummy non-database environment values, and `git diff --check`. No database connection was made.
- No P0 finding was identified from the static review. P1 findings below are release blockers; do not use this build with live guest or financial data until the required milestones and gates pass.

The row-by-row evidence and statuses are in [REQUIREMENTS-CHECK.md](./REQUIREMENTS-CHECK.md).

## 1. Audit method and boundaries

Reviewed all-branch Git history and current tracked-file status; `docs/DECISIONS.md`, `docs/RUNBOOK-M2-TEST.md`, the M0-M7 plan, `prisma/schema.prisma`, migration/rollback and data SQL, scripts, `src/`, tests under `src/lib/__tests__/`, `package.json`, `vercel.json`, `.gitignore`, README, and the root checklist template. The repo has 24 API route modules, 10 dashboard pages, and no `"use server"` actions. Stage 2 adds a source-only static schema-to-SQL checker and a tiny-fixture unit test.

Commands run (no DB connection):

- `pnpm run lint`
- `pnpm run test`
- `pnpm exec prisma validate`
- `pnpm exec prisma generate`
- `pnpm run build`
- Git history/status and static `rg`/file inventories
- `pnpm exec tsx scripts/check-m2-static.ts`
- `pnpm exec vitest run scripts/__tests__/check-m2-static.test.ts`

No Prisma migration/diff, DB script, SQL verification script, DB-backed test, or runtime app was run. `verify-m2.sql` was not run because it connects to a database. The successful build cited below was from the accepted Stage 1 audit; no deployment state was inferred. Local environment-file contents were not inspected.

## 2. Validation output

| Command | Result |
| --- | --- |
| `pnpm run lint` | **Failed:** `13 errors, 2 warnings` (`15 problems` total), all in existing UI files (`react-hooks/set-state-in-effect` plus missing hook dependencies); the checker and fixture test pass targeted ESLint. |
| `pnpm run test` | **Passed:** `11` test files, `51` tests. |
| `pnpm exec prisma validate` | **Passed:** `The schema at prisma\schema.prisma is valid`. |
| `pnpm exec prisma generate` | **Passed:** Prisma Client v5.22.0 generated. |
| `pnpm run build` | First attempt stopped in `prisma generate` with a Windows `EPERM` rename of the Prisma query-engine DLL. A standalone `prisma generate` then succeeded; the retry **passed**: compilation, TypeScript, static page generation (`31/31`), and build traces completed. Next reported the middleware convention deprecation. |
| `pnpm exec tsx scripts/check-m2-static.ts` | **Passed:** 27 Prisma models, 9 M2 tables with 72 declared columns, 33 `ADD COLUMN`s (105 column definitions total), 17 indexes, and 54 named constraints / 24 CHECK constraints; no rollback gaps or unexpected schema drift. `verify-m2.sql` asserts the 33 added columns and the named 17-index / 24-CHECK inventories. |
| `pnpm exec vitest run scripts/__tests__/check-m2-static.test.ts` | **Passed:** 5 focused tests on a tiny fixture, including the three required rollback/index/comment mutation failures and missing expected-count constants. |
| `pnpm exec eslint scripts/check-m2-static.ts scripts/__tests__/check-m2-static.test.ts` | **Passed:** no findings in the changed checker or fixture test. |

Lint baseline findings, all in existing UI files:

| File | Errors / warnings |
| --- | --- |
| `src/app/(dashboard)/folio/page.tsx:91,95` | 2 errors; missing dependency warning at 92 |
| `src/app/(dashboard)/kamar/page.tsx:156` | 1 error |
| `src/app/(dashboard)/laporan/page.tsx:78` | 1 error |
| `src/app/(dashboard)/pengeluaran/page.tsx:210` | 1 error |
| `src/app/(dashboard)/reservasi/page.tsx:303,310,390` | 3 errors |
| `src/app/(dashboard)/tamu/page.tsx:82` | 1 error; missing dependency warning at 83 |
| `src/app/(dashboard)/tarif/page.tsx:203` | 1 error |
| `src/app/(dashboard)/tutup-hari/page.tsx:74` | 1 error |
| `src/app/(dashboard)/users/page.tsx:189,194` | 2 errors |

## 3. P0/P1 findings

### P0

None identified by this static, no-database review. This is not a production security certification.

### P1 - ranked

1. **Financial unlock is not enforced on the server.** `FinancialSecurityConfig` and `FinancialUnlockSession` are schema-only scaffolding (`prisma/schema.prisma:406-425`). No unlock route/session validator or financial permission helper is wired. Examples of currently exposed protected data include expense lists/categories/recurring expenses/petty-cash balances (`src/app/api/pengeluaran/route.ts:65-134`), complete DailyClose data (`src/app/api/tutup-hari/route.ts:20-75,288-352`), and report metrics (`src/app/api/laporan/route.ts:74-82`). These routes use legacy role permissions, not the separate financial key. The print-view boolean in `src/lib/visit-folio.ts:476-499` is an in-memory helper, not server authorization for a user-facing print endpoint.
2. **Cash-day boundary and version do not meet the cash-book requirement.** `getDayBounds()` creates UTC midnight bounds (`src/lib/daily-metrics.ts:62-63`); the payment query sums amounts without a method breakdown (`:166-177,224`). New close writes do not set `calcVersion` (`src/app/api/tutup-hari/route.ts:288-344`), while the schema default is `LEGACY_UTC_V1` (`prisma/schema.prisma:533`). Thus static code does not establish WIB business-day bucketing, `uangMasuk` per method, or `WIB_CASH_V2` for new closes.
3. **Historical credential/database exposure remains a release concern.** S3/S7 are historical exposure findings, not new code defects. Prior public history included the seed-password commit and `prisma/dev.db`; only file/commit subjects are recorded and no credential or personal data is reproduced. Mitigate with GL1 (build a fresh database and do not reuse the historical DB), GL2 (rotate deployment secrets and affected account credentials; remove old environment values), and S8 (make the repository private and re-check the Vercel Git integration). Deactivate unused seed accounts.
4. **Spreadsheet formula injection — no current CSV/XLSX export.** The APOA/WNA guest CSV and its UI were removed in M2A; nationality/WNA fields and counts remain. Daily and monthly report downloads are JSON attachments at `/api/exports/daily` and `/api/exports/monthly`, not CSV/XLSX. There is no current spreadsheet formula-injection finding; any future CSV/XLSX exporter must neutralize formula prefixes before release.
5. **Public login has no throttling or failed-login audit.** `POST /api/auth/login` is public and returns on unknown/inactive users or bad passwords before audit logging (`src/app/api/auth/login/route.ts:11-47`). `LoginThrottle`, `LoginAttemptLog`, the HMAC helper, and purge CLI exist, but the login handler does not use them (`prisma/schema.prisma:61-88`; `src/lib/unknown-username-hash.ts`; `scripts/purge-login-retention.ts`).
6. **Out-of-scope operations and legacy roles remain in the user-facing product.** The sidebar includes reports, property setup, and role-based links (`src/components/DashboardShell.tsx:31-40`); reservation UI exposes tape chart, OTA commissions, Extra Bed, and Early Check-In (`src/app/(dashboard)/reservasi/page.tsx:716-774,1371-1515`); folio payment includes card, OTA, and deposit options (`src/app/(dashboard)/folio/page.tsx:375-381`); report UI includes occupancy, ADR, RevPAR, accrual/USALI (`src/app/(dashboard)/laporan/page.tsx:171-300`). The root redirects to `/laporan` (`src/app/page.tsx:5-13`).

## 4. Static checks

### Legacy roles and mapping

`rg` found **59** references across **12** files. `src/lib/auth.ts:11,141-175` has a legacy `ROLE_PERMISSIONS` table and `hasPermission`, but it is not the required single mapping to one working role. Roles are still embedded in:

- `src/middleware.ts:16-20,154`
- `src/components/DashboardShell.tsx:31-40,114`
- `src/app/login/page.tsx:39-46`
- `src/app/ganti-password/page.tsx:47-49`
- `src/app/api/users/route.ts:7,64` and `src/app/api/users/[id]/route.ts:7,62`
- `src/app/api/pengeluaran/route.ts:391-393`
- `src/app/(dashboard)/pengeluaran/page.tsx:25,161-163`
- `src/app/(dashboard)/users/page.tsx:17,45-48,83-89,138,229`
- The M0/security tests also contain role names.

There is no `src/lib/permissions.ts`, no `can()` default-deny entry point, and role names/badges/selectors remain in UI.

### API route authorization, unlock, and returned fields

All non-public data routes below use `authorizeApi(...)` (which resolves a current DB user and rejects inactive users) or `getCurrentUser()`, unless noted. This is legacy role/permission authorization; **the financial unlock check is absent on every listed route**. `/api/auth/login` is intentionally public. `/api/auth/logout` is passed through JWT middleware but its handler only clears the cookie. The middleware itself does not query `User.aktif`; server layouts and protected handlers do.

| Route / methods | Auth check | Financial unlock on server | Fields/data returned |
| --- | --- | --- | --- |
| `GET /api/audit` | `audit.read` (`api/audit/route.ts:7`) | No | Audit log rows |
| `POST /api/auth/change-password` | `authorizeApi`; forced-change allowed (`api/auth/change-password/route.ts:14`) | No | Success and user/session response |
| `POST /api/auth/login` | Public; checks account `aktif` (`api/auth/login/route.ts:11-47`) | No | User identity and legacy role |
| `POST /api/auth/logout` | JWT middleware; handler clears cookie (`api/auth/logout/route.ts:3-6`) | No | Success flag |
| `GET /api/auth/me` | `getCurrentUser()` / DB-active check (`api/auth/me/route.ts:5-9`) | No | Current user identity and role |
| `GET /api/folio` | `folio.read` (`api/folio/route.ts:7`) | No | Folios, masked guest identity, charges, payments, balances |
| `GET /api/folio/[id]` | `folio.read` (`api/folio/[id]/route.ts:10`) | No | Folio, reservation, charges, payments, balances |
| `POST/PUT /api/folio/[id]/charge` | `folio.write` / `folio.void` (`api/folio/[id]/charge/route.ts:12,105`) | No | Charge and updated folio amounts |
| `POST/PUT /api/folio/[id]/payment` | `folio.write` / `folio.void` (`api/folio/[id]/payment/route.ts:11,91`) | No | Payment/method and updated folio amounts |
| `GET/POST /api/kamar` | `kamar.read` / `kamar.write` (`api/kamar/route.ts:20,69`) | No | Room types, rooms, status and availability |
| `PUT /api/kamar/[id]` | `kamar.write` (`api/kamar/[id]/route.ts:23`) | No | Updated room/type |
| `GET /api/laporan` | `laporan.read`; profits additionally gated by legacy `laporan.laba` (`api/laporan/route.ts:74-82`) | No | Daily/period metrics, expenses/USALI and role-filtered profit |
| `GET/POST /api/pengeluaran` | `pengeluaran.read` / `pengeluaran.write` (`api/pengeluaran/route.ts:65,147`) | No | Expense lists, categories, recurring expenses, petty cash and totals; POST writes categories/expenses/recurring/petty cash |
| `PUT /api/pengeluaran/[id]` | `pengeluaran.approve` (`api/pengeluaran/[id]/route.ts:17`) | No | Updated expense |
| `GET/PUT /api/properti` | Authenticated only for GET; `properti.write` for PUT (`api/properti/route.ts:10,32`) | No | Property, tax configuration/history |
| `GET/POST /api/reservasi` | `reservasi.read` / `reservasi.write` (`api/reservasi/route.ts:19,121`) | No | Reservations, guest/room/folio and amounts |
| `GET/PUT /api/reservasi/[id]` | `reservasi.read` / `reservasi.write` (`api/reservasi/[id]/route.ts:20,59`) | No | Reservation and related stay/payment data |
| `GET/POST /api/tamu` | `tamu.read` / `tamu.write` (`api/tamu/route.ts:59,101`) | No | Guest PII; identity numbers are masked on GET (`:93`) |
| `GET/PUT /api/tamu/[id]` | `tamu.read` / `tamu.write` (`api/tamu/[id]/route.ts:60,92`) | No | Guest and reservation data; identity number masked |
| `GET/POST /api/tarif` | `tarif.read` / `tarif.write` (`api/tarif/route.ts:27,188`) | No | Rate plans, calendar overrides and room types |
| `PUT/DELETE /api/tarif/[id]` | `tarif.write` (`api/tarif/[id]/route.ts:10,111`) | No | Updated/deactivated rate plan |
| `GET/POST /api/tutup-hari` | `tutup-hari.read` / `tutup-hari.write`; reopen also checks `tutup-hari.reopen` (`api/tutup-hari/route.ts:21,91,113`) | No | Full DailyClose financial fields, live metrics and pending checkout guest/folio data |
| `GET/POST /api/users` | `users.read` / `*` (`api/users/route.ts:22,38`) | No | User accounts, active status, roles |
| `PUT /api/users/[id]` | `*` (`api/users/[id]/route.ts:25`) | No | Updated user and role/status |

There are no server actions. All 10 dashboard pages are protected by `src/app/(dashboard)/layout.tsx:10-17`; `/` redirects authenticated users to `/laporan`. No dashboard page validates a financial unlock server-side.

| Page | Auth check | Financial unlock | Notable data/view |
| --- | --- | --- | --- |
| `/` | `getCurrentUser()` (`app/page.tsx:5`) | No | Redirects to `/laporan` |
| `/login` | Public | No | Login; retains role-based post-login redirects |
| `/ganti-password` | Middleware exception while password change is required | No | Password-change form |
| `/reservasi` | Dashboard layout | No | Guest/reservation details, tape chart, OTA and extra-bed controls |
| `/folio` | Dashboard layout | No | Individual charges/payments and balances; visit receipts link to the authenticated server print page |
| `/kamar` | Dashboard layout | No | Room inventory/status |
| `/tamu` | Dashboard layout | No | Guest details, nationality/WNA fields and counts; APOA reporting is manual through the official portal; no CSV export |
| `/tarif` | Dashboard layout | No | Rate plans/calendar and pricing |
| `/pengeluaran` | Dashboard layout | No | Expenses, recurring expenses and petty cash |
| `/tutup-hari` | Dashboard layout | No | Daily financial metrics and close history |
| `/laporan` | Dashboard layout | No | Server-filtered operational/financial reports; locked state omits financial print/export controls |
| `/properti` | Dashboard layout plus legacy role middleware | No | Property and tax settings |
| `/users` | Dashboard layout plus legacy role middleware | No | Accounts, roles and audit history |

### Exports, CSV, and print

| Output | Location | Format and included data | Server-side authorization |
| --- | --- | --- | --- |
| APOA/WNA guest CSV | Removed from `src/app/(dashboard)/tamu/page.tsx` | No file is generated; guest nationality/WNA fields and counts remain in the app | Not applicable; reporting is manual through the official APOA portal |
| Daily report download | `src/app/api/exports/daily/route.ts` | JSON attachment with daily report data; no guest identity fields | Authenticated, `laporan.read`, valid unlock required; safe export audit event |
| Monthly report download | `src/app/api/exports/monthly/route.ts` | JSON attachment with monthly report data; no guest identity fields | Authenticated, `laporan.read`, valid unlock required; safe export audit event |
| Report print | `src/app/(dashboard)/laporan/page.tsx` | Locked view has no print button and contains only server-filtered operational fields | Uses the same server-filtered report response; financial print is only shown when unlocked |
| Visit receipt print | `src/app/kunjungan/[id]/print/page.tsx` | Authenticated individual stay receipt, due/paid amounts, charged stay lines and safe property header; no identity number, waiver history, or aggregate financial report | Server validates authentication and permission; safe individual receipt remains available while locked |

### Security checks

- `NEXTAUTH_SECRET`: no fallback; `getJwtSecret()` throws if missing (`src/lib/auth.ts:25-34`), and middleware fails closed (`src/middleware.ts:95-105`). Tests cover missing/blank secret (`auth-m0.test.ts:18-50`). Deployment value/strength was not inspected.
- `ENCRYPTION_KEY`: no fallback; `src/lib/crypto.ts:6-9` throws if missing. Rotation CLI exists and is dry-run by default; not executed.
- Seed password: the local development seed contains the default-password setup (`prisma/seed.ts:41`); app-side detection uses a one-way digest in `src/lib/auth.ts:6-8,45-48`. Do not reproduce the password or digest.
- Demo buttons: none found on `/login` (`src/app/login/page.tsx:51-107`).
- `User.aktif`: checked during session resolution (`src/lib/auth.ts:67-86`); login checks it too (`api/auth/login/route.ts:30-38`). Protected API handlers use the resolver. Logout only clears a cookie and returns no protected data.
- Login throttling/failed-login logging: absent from login handler. `LoginThrottle`/`LoginAttemptLog` schema and SQL exist, plus an HMAC helper and purge script; login does not reference these models/helper. Failed logins return before `createAuditLog`; only successful login is audited.
- History/file hygiene: current Git index contains no `.env*` or `*.db`; `.gitignore:34,37-38` ignores local env/database files. Local env filenames exist but their contents were not read. Historical path scan found `prisma/dev.db` in commits with subjects `Development` and `konfigurasi vercel dan supabase` (2026-11-26), and the later `chore(repo): untrack prisma/dev.db and ignore local sqlite database files` commit (2026-11-29). `docs/DECISIONS.md` section 2 records the historical seed-password exposure in `prisma/seed.ts`, commit subject `Development` (2026-11-26), while the repository was public. No `.env` path appeared in the history path scan. Treat S3/S7 as history exposures; apply GL1 fresh DB, GL2 rotation/deactivation, and S8 private-repo verification. Only filenames and commit subjects are recorded here.
- Automatic migration: `package.json` build/postinstall run Prisma generate and Next build only; no migration command. `vercel.json` only selects a deployment region. Runbook §1 prohibits `prisma migrate deploy` and `prisma db push`.

### Scope, pricing, money, cash and branding

- **Scope leakage:** navigation still shows `/laporan`, `/properti`, and role-specific tools (`DashboardShell.tsx:31-40`). Tape chart, OTA channel/rate controls, extra bed, early check-in, and outdated payment options remain in visible forms. Occupancy/ADR/RevPAR/accrual and USALI remain in calculations/report UI. No evidence of non-staying visitor workflows was found.
- **Pricing:** `calculateStayPrice` and T5 expected-total tests do not exist. Current reservation pricing uses `RatePlan`/`RateCalendar` (`api/reservasi/route.ts:199-205`; `api/tarif/route.ts:101-134`). `RoomTypeTariff` model and effective-date uniqueness exist (`schema.prisma:137-149`); production seed declares the expected VIP/Standar/Ekonomi base and over-2 rates (`scripts/m2b-production-seed.sql:182-191`). That seed is not applied. Schema `TaxConfig` defaults are 10% (`schema.prisma:168-170`) while the production seed sets zero; the production path has no pricing test proving no tax lines.
- **Cash:** daily metrics use UTC day bounds and do not honor a WIB `cutOffHariBisnis` (`daily-metrics.ts:62-63`). Payment aggregation selects only nominal, excludes `DIBAYAR_OTA`, and does not return per-method totals (`:166-177,224`). New day closes do not explicitly set `calcVersion`, leaving schema default `LEGACY_UTC_V1` (`schema.prisma:533`; `api/tutup-hari/route.ts:288-344`). Setoran form/calculation is not wired.
- **Money:** Prisma `Float` maps the monetary fields to PostgreSQL `DOUBLE PRECISION`. The SQL migration documents whole-Rupiah storage and `Math.round` boundary rules (`migration.sql:5-9`); DECISIONS.md §1.2 specifies input/percentage/sum/write rounding and anchor remainder allocation. Allocation tests cover odd Rp 100.001 (`visit-folio.test.ts:72`). The audit did not establish the M3 pricing boundary rules across all current paths.
- **Branding/language/format:** property settings exist but title, login, header and visit-print helper are not consistently sourced from them (`src/app/layout.tsx:5-6`; `login/page.tsx:60`; `DashboardShell.tsx:68,101`; `visit-folio.ts:507`). Leftover generic/placeholder text includes “Hotel Nusantara” (`prisma/seed.ts:15`) and a property placeholder (`properti/page.tsx:339`). Most UI is Indonesian, with English dashboard/export labels. Six `Intl.DateTimeFormat` calls omit `timeZone: "Asia/Jakarta"`: `src/lib/format.ts` (`formatTanggal`, `formatTanggalPendek`), `src/app/(dashboard)/users/page.tsx` (`formatJam`), `src/app/(dashboard)/reservasi/page.tsx` (`labelHari`, `labelTgl`), and `src/app/(dashboard)/properti/page.tsx` (`formatWaktu`). The current APOA CSV filename derives from UTC `toISOString()` but the export is approved for removal in M2A; every retained export/print date must use an explicit WIB policy. Two `toLocaleDateString` calls already pass the Jakarta timezone (`src/lib/daily-metrics.ts:51`; `src/app/(dashboard)/pengeluaran/page.tsx:94`).
- **Go-live/environment:** production seed is separate and creates no users; admin creation is a separate guarded script. Current app/build still includes local seed and generic labels. Deployment environment separation, configured secret values, repository privacy, Vercel integration, hosting/network restriction, backup restore, fresh DB state and production labels were not verified. Vercel config only specifies a region.

### M2 SQL static cross-check

The Stage 2 `scripts/check-m2-static.ts` reads the schema, migration, rollback, verifier, and runbook without connecting to a database. `scripts/verify-m2.sql` remains DB-dependent and was not run. The checker reports:

| Structural count | Count |
| --- | ---: |
| Prisma models | 27 |
| `CREATE TABLE` in M2 migration | 9 |
| Columns in `CREATE TABLE`s | 72 |
| `ADD COLUMN` clauses | 33 |
| Total migration column definitions | 105 |
| Named constraints (primary, unique, foreign-key and CHECK) | 54 |
| `CHECK` constraints (not modeled by Prisma) | 24 |
| `CREATE INDEX` / `CREATE UNIQUE INDEX` | 17 |
| `verify-m2.sql` added-column names | 33 |
| `verify-m2.sql` index names | 17 |
| `verify-m2.sql` named CHECK constraints / expected count | 24 / 24 |
| Runbook expected M2 added columns / indexes / CHECK constraints | 33 / 17 / 24 |

The earlier 31-column count omitted `User.mustChangePassword`; the later count of 32 included it; this pass adds `User.sessionVersion`, bringing `ADD COLUMN` to 33 and total column definitions to 105. The prior 16-index count omitted `LoginThrottle_updatedAt_idx` (migration line 291). The partial unique Kunjungan index is also among the 17 but was not the missing count. The old 20-CHECK tally came from a superseded migration: six constraints were removed (`Property_lateCheckOutMode_check`, `Property_lateCheckOutGraceMinutes_check`, `Invoice_jenis_check`, `Invoice_tambahan_requires_paymentId_check`, `Invoice_status_check`, `Invoice_void_fields_check`) and ten were added (`Property_setoranRumusMode_check`, `Property_kasAwalSetoran_check`, `ImportMappingTemplate_headerRowIndex_check`, `ImportBatch_counts_nonnegative_check`, `ImportBatch_status_check`, `ImportBatch_rollback_fields_check`, `DailyClose_setoran_consistency_check`, `LoginThrottle_scopeType_check`, `LoginThrottle_failedCount_check`, `LoginAttemptLog_unknown_no_verbatim_check`), for 20 - 6 + 10 = 24. All migration columns, ordinary indexes, and modelable constraints match Prisma; the known exceptions are the 24 CHECK constraints and one partial unique index. Migration/rollback object comparison reports no gaps. This is source consistency only, **not** evidence of database state; do the scratch DB comparison only after operator approval.

Checker stdout:

```text
M2 static schema-to-SQL check (no database connection)
Prisma models: 27
Migration CREATE TABLE: 9
Migration CREATE TABLE columns: 72
Migration ADD COLUMN: 33
Migration columns total: 105
Migration CREATE INDEX: 17
Migration named constraints: 54
Migration CHECK constraints (not modeled by Prisma): 24
Migration ADD COLUMN by table:
  DailyClose (6): calcVersion, cutOffJam, kasDiharapkan, kasFisikHitung, selisihKas, catatanSetoran
  Folio (1): importBatchId
  FolioCharge (1): importBatchId
  Guest (1): importBatchId
  Payment (2): paymentGroupId, importBatchId
  Property (14): rekeningTransfer, namaPenandatangan, over2RateMode, childrenCountTowardOver2, maxGuestsPerRoom, earlyCheckInFeePerHour, lateCheckOutPct, requireAddressForAllGuests, bukuTamuPrefix, bukuTamuZeroPad, bukuTamuResetPeriod, bukuTamuStartingNumber, setoranRumusMode, kasAwalSetoran
  Reservation (6): kunjunganId, importBatchId, lateCheckOutWaivedFee, lateCheckOutWaivedReason, lateCheckOutWaivedAt, lateCheckOutWaivedById
  User (2): mustChangePassword, sessionVersion
verify-m2.sql expected added columns: 33
verify-m2.sql expected index names: 17
verify-m2.sql expected CHECK constraints: 24
Runbook expected added columns / indexes / CHECK constraints: 33 / 17 / 24
Expected added-column / index / CHECK / runbook count agreement: pass / pass / pass / pass
Added-column inventory disagreement with verify-m2.sql: none
Migration objects missing from rollback: none
Rollback objects missing from migration: none
Migration columns not declared in Prisma: none
Migration indexes not declared in Prisma: none
Migration constraints not declared in Prisma (excluding CHECK): none
Known non-modeled CHECK constraints (24): DailyClose_calcVersion_check, DailyClose_setoran_consistency_check, FinancialSecurityConfig_failedAttempts_check, FinancialSecurityConfig_singleton_check, ImportBatch_counts_nonnegative_check, ImportBatch_rollback_fields_check, ImportBatch_status_check, ImportMappingTemplate_headerRowIndex_check, Kunjungan_nomorBukuTamu_positive_check, LoginAttemptLog_unknown_no_verbatim_check, LoginThrottle_failedCount_check, LoginThrottle_scopeType_check, Property_bukuTamuResetPeriod_check, Property_bukuTamuStartingNumber_check, Property_bukuTamuZeroPad_check, Property_earlyCheckInFeePerHour_check, Property_kasAwalSetoran_check, Property_lateCheckOutPct_check, Property_maxGuestsPerRoom_check, Property_over2RateMode_check, Property_setoranRumusMode_check, Reservation_lateCheckOutWaived_check, RoomTypeTariff_rates_nonnegative_check, SequenceCounter_lastValue_check
Known non-modeled partial indexes (1): Kunjungan_bukuTamuPeriode_nomorBukuTamu_key
Index inventory disagreement with verify-m2.sql: none
CHECK inventory disagreement with verify-m2.sql: none
```

## 5. Checklist status counts

Counts are over the **107** requirement rows in `REQUIREMENTS-CHECK.md`, including DB8 and the Stage 2/M2A checklist additions. Each row has one status.

| Status | Rows |
| --- | ---: |
| PASS | 15 |
| PARTIAL | 24 |
| FAIL | 10 |
| NOT STARTED | 40 |
| BLOCKED | 5 |
| UNCONFIRMED | 8 |
| NEEDS DB TEST | 5 |
| **Total** | **107** |

## 6. Items blocked on client decisions

- Confirm the 21-room mapping and provisional facilities before production seed apply (G5/GL9).
- Choose spreadsheet writer/reader approach at the required pre-M5/M7 decision gates; include real advisory/audit evidence if selecting a library.
- Confirm whether to adopt the M2A recommendation to remove pending approval for new expenses; no-key write-only expense entry is part of the stated M2A boundary.
- Confirm `RUMUS SETORAN`, optional opening cash, daily vs per-shift close, and whether the proposed no-key blind cash-count entry may proceed.
- Confirm business-day cut-off hour; `00:00` is a provisional default.
- Confirm room tariff mode for guests over two, whether children count, and any maximum guests.
- Confirm Buku Tamu number format, prefix/padding, starting value from the paper book, and reset period.
- Confirm hotel name spelling, phone area code, address requirement for all guests, signer name and bank text.
- Confirm RedDoorz payout/received-date flow, the legacy Excel column layout, `TF` and `REDODRZ` mappings, check-out column, the meaning of “15.17”, and non-staying-visitor definition.
- Decide local vs cloud hosting and the network restriction; decide parallel-run duration (seven days is only a proposal).
- Obtain the PBJT/tax answer from the accountant or local tax office.

These decisions are recorded as open/unconfirmed in `docs/DECISIONS.md` §§6-8. No decision was inferred during this audit.

## 7. Items requiring a database test

No DB test was run. Required operator-only checks:

| Item | Required evidence | Runbook step |
| --- | --- | --- |
| M2 scratch schema/migration verification (DB3) | Baseline, migration, verify, schema diff, rollback/reapply and counts on a disposable scratch DB | `docs/RUNBOOK-M2-TEST.md` §2 steps 1-7 |
| M2B fresh-build rehearsal / production-seed behavior (DB4/GL1) | Fresh schema, guarded seed preview/apply after room-map approval, verification and smoke test | `docs/RUNBOOK-M2-TEST.md` §2 steps 1-7; seed apply remains gated |
| Backup/restore (GL5) | Restore drill and assigned owner; no real data | Runbook §2 plus the operator backup/restore procedure |
| Real workbook reconciliation (GL6) | Offline/staging dry run only after M7; per-day/month totals and difference 0 | `docs/DECISIONS.md` §7(ii); not an M2 runbook action |
| DB concurrency for Buku Tamu number (TE4, PARTIAL) | Two concurrent requests against a disposable DB | Runbook §2 scratch-only setup; current `sequence-number.test.ts` concurrency test is in-memory and does not prove database concurrency. TE4 remains PARTIAL (not NEEDS DB TEST) because the in-memory test passes; the DB proof is still required. |

## 8. Milestone progress

Percentage = rows marked PASS divided by rows explicitly tagged to that milestone. “All” rows are not duplicated into each milestone denominator; M2B rows are grouped under M2. A milestone can have PASS file work while still awaiting its DB/operator gate.

| Milestone | PASS rows / tagged rows | PASS % |
| --- | ---: | ---: |
| M0 | 3 / 8 | 37.5% |
| M1 | 1 / 3 | 33.3% |
| M2 (including M2B) | 10 / 22 | 45.5% |
| M2A | 0 / 16 | 0% |
| M3 | 2 / 21 | 9.5% |
| M4 | 1 / 7 | 14.3% |
| M5 | 0 / 14 | 0% |
| M6 | 0 / 4 | 0% |
| M7 | 0 / 9 | 0% |
| GL | 0 / 15 | 0% |

M0 is **3/8 (37.5%) including** the two historical exposure rows S3/S7; excluding those two gives **3/6 (50%)**. The increase in its denominator includes GL13, whose live deployment state is unconfirmed by the operator.

## 9. Conflicts with the checklist

- **A1/A7/A5:** legacy roles remain outside one central mapping; no server financial-unlock validation or response field stripping.
- **A2:** `/` still redirects to `/laporan`; financial widgets remain visible.
- **A3-A4/S5:** key/login-throttle tables and helpers are not wired into routes; no unlock audit/revocation or failed-login record.
- **A8:** expense POST still has the legacy threshold/role-based pending-approval branch (`api/pengeluaran/route.ts:391-393`).
- **CC2/B4/SG1:** current folio form offers DEPOSIT/card/OTA/QRIS and omits REDDOORZ.
- **SG1/SG2:** hidden tape chart/OTA/extra-bed/early-check-in, occupancy, ADR, RevPAR and USALI still appear in the UI/calculations.
- **T2-T5:** existing reservation flow uses RatePlan/RateCalendar; `calculateStayPrice` and T5 tests are missing.
- **K1-K3/DB7:** UTC day bounds conflict with WIB cash-basis dates; new closes default to `LEGACY_UTC_V1`.
- **K6-K7:** daily CSV is client-side, monthly Excel export absent, and no formula sanitizer is used.
- **B6-B8/U2:** no authenticated visit receipt print route or `terbilangRupiah`; title/login/header/receipt names are hardcoded instead of consistently using property settings.
- **S3/S7:** seed-password and local database artifacts existed in public history; these are history exposures, not new code defects. Mitigate with GL1 fresh DB, GL2 rotation/deactivation, and S8 private-repository verification; current index is clean of `.env*` and `*.db`.
- **DB2/DB8:** source-only checker now passes with expected Prisma exceptions (24 CHECK constraints and one partial unique index); DB3 scratch verification remains unrun.

## 10. Recommended next order of work

1. Resolve the immediate client gates (room mapping/facilities, separate key behavior, cut-off/setoran decisions, hosting, spreadsheet choices and tax).
2. Keep the static checker green; complete the documented M2 scratch rehearsal only after operator approval and with the room-map gate respected.
3. Complete M2A before any live financial use: central role mapping, server financial-key validation and field filtering for every route/page/print/export, access matrix, session revocation, login throttling and failed-login logging.
4. Complete M3 pricing as a tariff-driven pure function, required T5 totals, date-boundary rules, check-in/payment wiring, late-fee charge/waive and audit cases.
5. Complete M4 settings-backed branding, `terbilangRupiah`, and an authenticated server-enforced visit receipt print view.
6. Complete M5 WIB cash-day bucketing, per-method totals, `WIB_CASH_V2`, counted cash/report, spreadsheet decision gate and sanitizer across every export; make lint green.
7. Complete M6 Indonesian staff/deployment/backup docs and document the dependency audit.
8. Complete M7 only after the reader decision; use synthetic test data, strict parsing limits, authorization, reconciliation and rollback tests before any real workbook dry run.
9. Run the operator DB/backup/restore checks, verify fresh deployment secrets and network access, confirm tax and room map, then conduct the agreed parallel run. Do not load real guest/financial data before all GL gates pass.

## 11. Commit scope

Stage 2 changes only `docs/REQUIREMENTS-CHECK.md`, `docs/AUDIT-REPORT.md`, `docs/RUNBOOK-M2-TEST.md`, `docs/M2A-PLAN.md`, `scripts/check-m2-static.ts`, and `scripts/__tests__/check-m2-static.test.ts`. No application source, schema, migration, database, DB-connecting script, configuration, or environment file was changed.
