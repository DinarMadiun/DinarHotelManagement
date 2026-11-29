# Hotel Din.Ar Extensions (`M0` – `M7`, Consolidated Work Order + Final M2 Review) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan milestone-by-milestone, stopping at the end of each milestone for partner approval. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix and extend the existing `hotel-app` into Hotel Din.Ar's PC-only operational & cash-book system across milestones `M0`, `M1`, `M2`, `M2A`, `M3`, `M4`, `M5`, `M6`, and `M7`, governed by [docs/DECISIONS.md](../../DECISIONS.md).

**Architecture:** Keep Next.js 16 App Router + Prisma 5 (PostgreSQL) + Tailwind v4 without moving/renaming existing files, using **raw SQL migrations (`migration.sql` + `rollback.sql`) ONLY** (never `prisma migrate deploy` or `prisma db push`). Defer digital `Invoice` (`A1`) in favor of a Visit Receipt Print View; round all `DOUBLE PRECISION` money values to whole Rupiah at boundaries (`Item 9`); present a verified spreadsheet library vs. CSV vs. custom comparison **before** `M5` and `M7` (`Item 1` — no custom `xlsx-oo.ts` written prematurely).

**Specs & Runbooks:** [docs/DECISIONS.md](../../DECISIONS.md) · [docs/RUNBOOK-M2-TEST.md](../../RUNBOOK-M2-TEST.md)

---

## Milestone M0 — P0 Security Hotfix (Complete — Commits `6de1dec`, `6aaa24a`)

- [x] **Task M0.1–M0.4:** Fail-closed `NEXTAUTH_SECRET`, forced seed-password change (`mustChangePassword` JWT claim), server/API `User.aktif` DB check, demo login buttons removed, and `scripts/secure-seed-accounts.ts`.

---

## Milestone M1 — `R1` Guest Address (Complete — Commits `a647cd2`, `4ebac47`, `ce10133`)

- [x] **Task M1.1–M1.3:** Single-line ≤200-char guest address validation, check-in enforcement, and `"Alamat"` across `/tamu`, `/reservasi`, and `/folio`.

---

## Milestone M2 — Scope-Trimmed Schema, SQL, Rollback, Key Rotation, `verify-m2.sql` & `B1` Tests (Files Complete — Awaiting Operator Runbook Test)

- [x] **Task M2.1 (`A1–A3`, `B3`, `C2d`, `Item 5`):** Updated `prisma/schema.prisma`, `migration.sql`, and `rollback.sql` (`Invoice` & alternative late-checkout modes removed; `Property.setoranRumusMode`/`kasAwalSetoran` & `DailyClose.kasDiharapkan`/`kasFisikHitung`/`selisihKas`/`catatanSetoran` added; `LoginThrottle` + safe `LoginAttemptLog` with `LoginAttemptLog_unknown_no_verbatim_check` added; `ImportMappingTemplate` + `ImportBatch` + nullable `importBatchId` added).
- [x] **Task M2.2 (`B2`, `Item 4`, `Item 8`):** Delivered fail-closed `src/lib/crypto.ts`, `src/lib/encryption-key-rotation.ts` + `scripts/rotate-encryption-key.ts` (dry-run default, transactional `--apply`, `CONFIRM_DB_HOST` guard), `scripts/verify-m2.sql` (read-only, `CONFIRM_DB_HOST` guard), and updated `scripts/reconcile-rooms-dry-run.ts` (`CONFIRM_DB_HOST` guard).
- [x] **Task M2.3 (TDD, `A1`, `B1`, `Items 6, 7, 9`):** Trimmed deferred invoice helpers from `src/lib/sequence-number.ts` and proved all `visit-folio` scenarios (`15 & 17 = 160.000`, `VIP 180.000 + Ekonomi 80.000 = 260.000`, odd `100.001` whole-Rupiah rounding, independent room check-out, atomic grouped payment void + `AuditLog`, single-room `10%` late fee hidden in print view without `"Kunci Keuangan"` & shown when unlocked, lazy `Kunjungan`, and exact `M7` batch rollback order preserving matched existing `Guest` rows).
- [x] **Task M2.4 (M2 safety review):** Added guarded SQL application, HMAC-SHA256 unknown-username hashing, `RESTRICT` on login-attempt users, 90-day login retention, and count/row-number-only ImportBatch summary support.
- [ ] **STOP GATE:** Partner runs [docs/RUNBOOK-M2-TEST.md](../../RUNBOOK-M2-TEST.md) and accepts M2. Git hygiene is already complete in commit `5ccc5c8`. Do not start M2A as part of this review.

## Milestone M2B — Fresh Production Seed (Awaiting Owner Room-Mapping Confirmation)

- [x] **Task M2B.1:** Added scratch-only guarded room fixture for the legacy data-script rehearsal; it creates the corrected 21-room mapping and three target room types outside `prisma/migrations`.
- [x] **Task M2B.2:** Added the dry-run-default, host-guarded production seed workflow and guarded rollback for property settings, zero tax, room types/facilities, 21 rooms, initial tariffs, and trimmed expense categories. It creates no users or demo rows and requires explicit `-ConfirmRoomMapping` for apply.
- [x] **Task M2B.3:** Added separate one-time admin account creation with a random password and `mustChangePassword`.
- [ ] **STOP GATE:** Do not apply the production seed until the owner confirms the room mapping and facilities. Complete the fresh-build rehearsal, then stop; do not start M2A.

---

## Milestone M2A — `R8` Single Role, DB Login Throttling, Expense Approval Simplification & `"Kunci Keuangan"` (`B3`, `B5`, `C1–C2`, `Items 3, 5, 6`)

- [ ] **Task M2A.1 (TDD, `B5`, `C1`):** Central `src/lib/permissions.ts` mapping all legacy `User.role` values in **one place only** to the single working role (`can()` default `DENY`; new users receive working role), plus `FinancialSecurityConfig` verifier, global lockout, 15-min `FinancialUnlockSession` validator, and session revocation on key change/reset, user deactivation, and logout.
- [ ] **Task M2A.2 (TDD, `B3`, `Item 5`):** Database-backed progressive login throttling (`LoginThrottle` per-IP via platform header `x-vercel-forwarded-for` / `cf-connecting-ip` & per-username; never raw `x-forwarded-for`), safe `LoginAttemptLog` (`matchedUsername` when `userId` exists; `unknownUsernameHash` + `unknownUsernameLen` when unknown — never verbatim), and developer unlock script `scripts/reset-login-throttle.ts`.
- [ ] **Task M2A.3 (`B5`, `C2`, `Items 3 & 6`):**
  - Remove all role selectors/badges/labels from UI; route `/` to `/reservasi` (zero financial widgets).
  - **Expense approval (`Item 3`):** Record new expenses immediately as `statusApproval = 'APPROVED'` (`approvedById = user.id`) in `POST /api/pengeluaran` (preserving `statusApproval` column, existing data, and `AuditLog`), while keeping `GET /api/pengeluaran` (list/totals) and `PUT /api/pengeluaran/[id]` (resolving any legacy `PENDING` row) gated behind `"Kunci Keuangan"`.
  - Add `scripts/set-kunci-keuangan.ts`, `scripts/reset-kunci-keuangan.ts`, and `/api/financial-key`.
  - **Field-level stripping when locked (`C2`, `Item 6`):** Strip `DailyClose` financial & setoran fields (`pendapatan*`, `laba*`, `totalBiaya`, `biaya*`, `komisiOta`, `posisiKas`, `kasDiharapkan`, `kasFisikHitung`, `selisihKas`, `catatanSetoran`), `Reservation.lateCheckOutWaived*`, and Visit Receipt Print View late-fee lines whenever `"Kunci Keuangan"` is not unlocked.
- [ ] **Task M2A.4 (TDD Matrix & `git grep` Gate):** Automated permission matrix tests covering every route/API × unlock/revocation states — **explicitly asserting absence of `DailyClose.kasDiharapkan / kasFisikHitung / selisihKas / catatanSetoran`, `Reservation.lateCheckOutWaived*`, and print-view late-fee lines when locked** — plus `git grep` check that legacy role names appear only in `src/lib/permissions.ts` and tests. Stop & report.

---

## Milestone M3 — `R4` Stay Price Pure Function, Arrival/Payment Date Rules & Check-In/Out Wiring (`A2`, `B4`, `Item 9`)

- [ ] **Task M3.1 (TDD, `A2`, `D7`, `Item 9`):** Pure whole-Rupiah `calculateStayPrice` in `src/lib/stay-pricing.ts` (`earlyCheckInFeePerHour = 0`, flat `10%` late check-out once after `12:00` WIB, `over2RateMode`, `childrenCountTowardOver2`), proving all 5 expected totals (`180000`, `300000`, `80000`, `110000`, `242000`).
- [ ] **Task M3.2 (`B4`, `D3`, `D4`):** Wire `RoomTypeTariff` UI/API, single/multi-room `Kunjungan` check-in + `BUKU_TAMU` assignment/override (`AuditLog`), grouped payment allocation + atomic grouped void, `PENYESUAIAN` charges, hide out-of-scope PMS views, and allow staff to set actual arrival datetime & payment date (`default = now()`) **bounded to the open WIB business day** with `AuditLog` (`dataBefore`/`dataAfter`).
- [ ] **Task M3.3 (`A1`, `A2`, `Item 6`):** Check-out flat `10%` late fee prompt: **CHARGE** (`FolioCharge` + `Payment #2`) or **WAIVE** (reason + `AuditLog` + `Reservation.lateCheckOutWaived*`). Stop & report.

---

## Milestone M4 — `R6` Settings, Terbilang (TDD) & Visit Receipt Print View (`A1`, `A2`, `Item 6`)

- [ ] **Task M4.1 (TDD):** `terbilangRupiah` proving all 6 required cases (`80000`, `110000`, `100000`, `1000`, `242000`, `1000000`).
- [ ] **Task M4.2 (`A2`, `A3`):** Key-gated `/properti` settings UI/API (hotel profile, bank text, `13:00`/`12:00` WIB, `cutOffHariBisnis`, `lateCheckOutPct = 10`, `over2RateMode`, `namaPenandatangan`, `nomorBukuTamu` settings, `setoranRumusMode`, `kasAwalSetoran`).
- [ ] **Task M4.3 (`A1`, `B1`, `Item 6`):** Visit Receipt Print View (hotel header, `Buku Tamu No.`, guest + address, room(s), WIB check-in/out, stay charges, total, `Terbilang Rp.`, payment method; late-fee lines hidden without `"Kunci Keuangan"` and shown when unlocked). Stop & report.

---

## Milestone M5 — `R7` WIB Cash, `"Setoran & Selisih Kas"`, Monthly Report & Export (`A3`, `C1`, `Item 1`)

- [ ] **Task M5.0 (STOP GATE — `Item 1` Spreadsheet Writer Comparison):** Before writing any `.xlsx` code, present the 3-way comparison (`Option a` pinned maintained library + real `npm audit` + official GHSA/NVD links vs `Option b` CSV UTF-8 `id-ID` locale vs `Option c` honest custom LOC/maintenance estimate) and wait for partner choice.
- [ ] **Task M5.1 (TDD, `A3`, `D6`, `Item 9`):** WIB `cutOffHariBisnis` boundaries (`28/10 04:00, 05:00, 07:15` WIB -> `28/10`; `27/10 23:10` WIB -> `27/10`; DoD cash test `180.000` & `270.000`), immutable `LEGACY_UTC_V1` vs `WIB_CASH_V2`, and `"Setoran & Selisih Kas"` calculator.
- [ ] **Task M5.2 (`A3`, `A4`, `Item 6`):** Update `/tutup-hari` (counted cash entry; `kasDiharapkan`/`selisihKas`/`labaKas` locked behind `"Kunci Keuangan"` + `AuditLog`) and locked Monthly Cash Report in `/laporan` (PNG/PDF export, zero guest PII).
- [ ] **Task M5.3 (TDD, `C1`):** Formula-injection sanitizer (`=`, `+`, `-`, `@`, `\t`, `\r`) applied to **all** CSV/Excel exports + approved Monthly (Must) & Daily (Should) Excel export (`403` when locked, zero PII, `AuditLog` `EXPORT`). Stop & report.

---

## Milestone M6 — Cleanup, Docs & Indonesian Staff Change List

- [ ] **Task M6.1–M6.2:** `README.md`, `CHANGELOG.md`, `PERUBAHAN-UNTUK-STAF.md` (Bahasa Indonesia), and full verification. Stop & report.

---

## Milestone M7 — `R9` Legacy Excel Book Import Wizard, Reconciliation & Batch Rollback (`C2`, `Items 1 & 7`)

- [ ] **Task M7.0 (STOP GATE — `Item 1` Spreadsheet Reader Confirmation):** Confirm approved reader (`Option a` pinned library vs `Option b` CSV UTF-8 workflow) with strict size/entry/ratio limits, macro & external-link rejection, and parse timeout.
- [ ] **Task M7.1 (TDD, `C2b`, `C2f`):** Configurable WIB date/Indonesian-month/amount/multi-room parser (cached values only, never logs cell contents, masks IDs in preview, routes ambiguous rows to `"Perlu Ditinjau"`).
- [x] **M7 privacy rule (TDD):** `ImportBatch.summaryJson` and every review list contain row numbers and counts only; never persist or display source cell contents. Focused test covers the count/row-only summary shape.
- [ ] **Task M7.2 (TDD, `C2c–C2e`, `Item 7`):** Transactional importer (`Guest` — **never setting `importBatchId` on matched existing guests**; `Kunjungan`, `Reservation`, `Folio`, `FolioCharge`, `Payment` on payment date; duplicate skip; pre/post-commit reconciliation `diff = 0`; `AuditLog` `IMPORT`) + conditional batch rollback executing exact delete order `FolioCharge -> Payment -> Folio -> Reservation -> Kunjungan -> Guest`.
- [ ] **Task M7.3 (`C2a`, `C2g`):** Key-gated `/impor-excel` wizard (`Upload -> Sheet/Header -> Map/Template -> Preview/Reconcile -> Commit`) + full synthetic test suite (`27/10 = 180.000`, `28/10 = 320.000`, duplicate skip, bad date review, `"=cmd"` neutralized, `403` locked, rollback allowed/blocked/existing-guest preserved, `5,000`-row perf). Stop & report before Go-Live Checklist.
