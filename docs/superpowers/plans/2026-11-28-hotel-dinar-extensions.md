# Hotel Din.Ar Extensions (`M0` – `M6`, Brief v3 + Q1 & A1–C2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan milestone-by-milestone, stopping at the end of each milestone for partner approval. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix and extend the existing `hotel-app` into Hotel Din.Ar's focused operational & cash-book system across milestones `M0`, `M1`, `M2`, `M2A`, `M3`, `M4`, `M5`, and `M6`, following Brief v3, Q1 (`Buku Tamu No.`), `A1–A6` (`Kunjungan` multi-room visits, `TAMBAHAN` per `paymentId`, integer `nomorBukuTamu`), `B1–B3` (`M0`), and `C1–C2` (`"Kunci Keuangan"` session revocation & field-level `lateCheckOutWaived*` stripping).

**Architecture:** Keep Next.js 16 App Router + Prisma 5 (PostgreSQL) + Tailwind v4 without moving/renaming existing files, using one database migration workflow only: versioned raw SQL (`migration.sql` + `rollback.sql`, non-idempotent — run once) paired with `schema.prisma` + `prisma generate`. Hide out-of-scope full-PMS screens (Tape Chart, `RateCalendar`, OTA commissions, deposits, accrual KPIs) without deleting code or columns, and validate all permissions and `"Kunci Keuangan"` sessions on the server.

**Tech Stack:** Next.js 16.4.6 (`--webpack`), React 19.3, TypeScript 5, Prisma 5.22 (PostgreSQL), Tailwind CSS 4, Vitest 5.1, `pnpm@11.20.0`.

**Spec:** Brief v3 + Q1 + `A1–C2` recorded in [docs/DECISIONS.md](../../DECISIONS.md).

## Global Constraints

- Do not recreate the project, change the stack, replace libraries, rename/move files, or rewrite working code.
- Database changes are additive and reversible only. Never drop, rename, or retype existing columns or data.
- Never delete rooms, users, reservations, or invoices (deactivate with flags; void with reason).
- **Database Gate:** Never run migrations or data scripts against a database holding real data; partner tests them on a restored backup copy first.
- UI text in Indonesian; code, comments, SQL comments, identifiers, and commit messages in English.
- Format: `"Rp 180.000"`, `dd/mm/yyyy`, 24-hour time, `Asia/Jakarta` (WIB).
- Never log or print guest personal data (name, address, ID number, phone) or any secret.

---

## Milestone M0 — P0 Security Hotfix (Complete — Zero DB Migration)

- [x] **Task M0.1 (TDD, `B1–B3`):** Fail-closed `NEXTAUTH_SECRET` helper (removes `'hotel-management-secret'` fallback in `src/lib/auth.ts` and `src/middleware.ts`), seeded-password detection via one-way bcrypt cost-12 digest (`isKnownSeedDefaultPassword`, zero plaintext default password in code, sets `mustChangePassword` JWT claim without a DB column), and server/API `User.aktif` DB verification (`resolveActiveSessionUser` / `getCurrentUser` / `authorizeApi` — Edge middleware stays Prisma-free; deactivated user gets `401` on the very next request).
- [x] **Task M0.2 (`B1`):** `/api/auth/change-password` + `/ganti-password` forced password-change flow (blocks all other routes/APIs with `403 PASSWORD_CHANGE_REQUIRED`; rejects reusing current or seeded password; writes `AuditLog` with zero passwords logged).
- [x] **Task M0.3:** Removed demo quick-fill buttons on `src/app/login/page.tsx`.
- [x] **Task M0.4:** Verified with `vitest`, `eslint`, and `pnpm run build`, and committed as standalone commit `6de1dec`.

---

## Milestone M1 — `R1` Guest Address (Complete)

- [x] **Task M1.1 (TDD):** `src/lib/guest-validation.ts` + `src/lib/__tests__/guest-validation.test.ts` (single-line ≤200 chars, `"-"` fallback).
- [x] **Task M1.2:** Guest & check-in API validation (`src/app/api/tamu/*`, `src/app/api/reservasi/*`).
- [x] **Task M1.3:** `"Alamat"` across `/tamu` (list, add/edit, detail, APOA CSV), `/reservasi` check-in modals, and `/folio` print header.

---

## Milestone M2 — `R2`, `R3`, `R6` Migration SQL, Schema, Rollback, Data Scripts & Dry Run (Files Only — Awaiting Restored-Copy Test Approval)

- [x] **Task M2.1 (`A1–A6`):** Additive `prisma/schema.prisma`, non-idempotent `prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql`, and `rollback.sql` (with explicit data-loss warning on `Kunjungan.nomorBukuTamu`):
  - `Property` settings (`cutOffHariBisnis DEFAULT '00:00'`, `earlyCheckInFeePerHour DEFAULT 0`, `lateCheckOutGraceMinutes DEFAULT 0`, `lateCheckOutFullNightAfterHour`, `bukuTamuPrefix DEFAULT ''`, `bukuTamuZeroPad DEFAULT 0`, `bukuTamuResetPeriod DEFAULT 'YEARLY'`, `bukuTamuStartingNumber DEFAULT 1`, etc.).
  - `Kunjungan` visit table (`id`, `guestId`, `nomorBukuTamu INTEGER`, `bukuTamuPeriode TEXT`) with partial unique index `ON (COALESCE("bukuTamuPeriode", 'ALL'), "nomorBukuTamu") WHERE "nomorBukuTamu" IS NOT NULL` so multi-room stays (`"15.17"`) share ONE `Buku Tamu No.` and ONE `UTAMA` receipt.
  - `Reservation` additive fields (`kunjunganId` nullable FK `-> Kunjungan.id`, plus `lateCheckOutWaived*` audit fields).
  - `RoomTypeTariff` (`UNIQUE (roomTypeId, berlakuSejak)`).
  - Generic `SequenceCounter` (`PRIMARY KEY (counterKey, periodKey)`; `bukuTamuStartingNumber` applied ONLY when a period's counter row is first inserted).
  - `Invoice` (`jenis: 'UTAMA' | 'TAMBAHAN'`, `status: 'ISSUED' | 'VOID'`, required `kunjunganId`, nullable `reservationId`, nullable `paymentId` required when `jenis = 'TAMBAHAN'`, partial unique indexes `UTAMA` per `kunjunganId` & `reservationId` `WHERE status = 'ISSUED'` and `TAMBAHAN` per `paymentId` `WHERE status = 'ISSUED'`).
  - Singleton `FinancialSecurityConfig` + server-validated `FinancialUnlockSession`.
- [x] **Task M2.2 (`A4`, `A6`):** Separate un-executed data scripts + rollbacks in `prisma/scripts/`:
  - `data-01-property-checkin-1300.up.sql` / `.down.sql`
  - `data-02-taxconfig-zero.up.sql` / `.down.sql`
  - `data-03-initial-room-type-tariffs.up.sql` / `.down.sql` (`2000-01-01` WIB)
  - `data-04-early-checkin-zero.up.sql` / `.down.sql`
  - `data-05-property-cutoff-0000.up.sql` / `.down.sql` (`'06:00' -> '00:00'` WIB)
- [x] **Task M2.3 (TDD):** Corrected 21-room dry-run mapping (`src/lib/room-reconciliation.ts` + `scripts/reconcile-rooms-dry-run.ts`), WIB boundary helpers (`src/lib/wib-time.ts`), and 2-room visit (`"15.17"`), multi-`TAMBAHAN` per `paymentId`, and integer `nomorBukuTamu` tests (`src/lib/invoice-number.ts`).
- [ ] **STOP GATE:** Partner reviews `A1–A6` report and tests M2 SQL/rollback/scripts on a restored backup copy.

---

## Milestone M2A — `R8` Single Role & Server-Validated `"Kunci Keuangan"` (`C1`, `C2`, Test-First)

- [ ] **Task M2A.1 (TDD, `C1`):** Central `ACCESS_CONFIG` + `can(user, permission, unlockState)` in `src/lib/permissions.ts` mapping all `User.role` values to the single combined operational role (new accounts default to it; default `DENY`), plus `FinancialSecurityConfig` salted-hash verifier, global rate-limiter with temporary lockout (`failedAttempts`, `lockedUntil` — noted as global in `DECISIONS.md`), 15-minute `FinancialUnlockSession` validator, and session revocation helper (`revokeFinancialUnlockSessions`) triggered on:
  1. `"Kunci Keuangan"` change or reset,
  2. user deactivation (`PATCH /api/users/[id]` when `aktif = false`), and
  3. user logout (`POST /api/auth/logout`).
- [ ] **Task M2A.2 (`C1`):** Admin CLI script (`scripts/set-kunci-keuangan.ts` — initializes key when unset; no default value) & developer reset CLI script (`scripts/reset-kunci-keuangan.ts` — revokes all active `FinancialUnlockSession` rows), plus `/api/financial-key` (`POST` unlock, `PUT` change requiring old key + revoking all active sessions, `DELETE` lock) writing `AuditLog` (`UNLOCK`, `FAIL`, `EXPIRE`, `CHANGE_KEY`) with zero secrets logged, and updating `/api/auth/logout` & `/api/users/[id]` to revoke sessions.
- [ ] **Task M2A.3 (`C2`):** Server enforcement & field-level response filtering across every page, API route, export, CSV, PDF, and print view:
  - Locked behind `"Kunci Keuangan"`: expense lists/totals (`GET /api/pengeluaran`), `RecurringExpense`, `PettyCash` history/balance, `ExpenseCategory` management, `labaKas`/`posisiKas`, `/laporan` (monthly report), waived late check-outs, `/tarif` & `/properti` edits, `/users`, reopening a closed day, `/api/audit`.
  - **Field-Level Response Stripping When Locked (`C2`):**
    - Strip `DailyClose` financial fields (`pendapatan*`, `laba*`, `totalBiaya`, `biaya*`, `komisiOta`, `posisiKas`) from `/api/tutup-hari` and any embedded payload.
    - Strip **all `Reservation.lateCheckOutWaived*` fields** (`lateCheckOutWaivedFee`, `lateCheckOutWaivedReason`, `lateCheckOutWaivedAt`, `lateCheckOutWaivedById`, `lateCheckOutWaivedBy`) from **every** API response (`/api/reservasi`, `/api/reservasi/[id]`, `/api/folio`, `/api/folio/[id]`, `/api/laporan`, `/api/tutup-hari`) when `"Kunci Keuangan"` is not unlocked.
  - Visible/allowed without the key: reservations, check-in/out, guest register, payments/invoices, write-only expense/petty-cash entry (configurable in `ACCESS_CONFIG`), and limited `DailyClose` (`kamarTersedia`, `kamarTerjual`, `okupansi`, `uangMasuk` per method).
  - Default `/` landing route directs to operational register (`/reservasi`), removing financial widgets from unlocked views.
- [ ] **Task M2A.4 (TDD Matrix, `C1`, `C2`):** Automated permission matrix tests covering every route & API endpoint × `{unauthenticated, no key, valid key, expired key, revoked-on-logout/deactivation/key-change}` + global rate-limit lockout + **field-absence assertions on both `DailyClose` financial fields AND `Reservation.lateCheckOutWaived*` fields** when locked. Stop & report.

---

## Milestone M3 — `R4` Stay Price Pure Function, Multi-Room `Kunjungan` & Check-In/Check-Out Wiring (Test-First)

- [ ] **Task M3.1 (TDD):** Pure `calculateStayPrice` in `src/lib/stay-pricing.ts` + `src/lib/__tests__/stay-pricing.test.ts` proving all 5 Brief v3 expected cases (`180000`, `300000`, `80000`, `110000`, `242000`), dawn arrivals (`04:00–07:15` WIB = base rate), grace minutes, and full-night-after-hour cases.
- [ ] **Task M3.2 (`A1`, `A5`):** Wire `RoomTypeTariff` management (`/api/tarif`, `/tarif/page.tsx` — hiding `RateCalendar` & multi-channel forms), create/link `Kunjungan` on single-room and multi-room check-in (`"15.17"` -> 1 `Kunjungan`, 1 integer `nomorBukuTamu`, 1 `UTAMA` receipt), support manual integer `nomorBukuTamu` override with `AuditLog`, keep `Folio` `OPEN` until check-out, add `FolioCharge` `PENYESUAIAN` (signed amount, required reason, `AuditLog`, voidable), and hide Tape Chart / OTA commission / deposit UI.
- [ ] **Task M3.3 (`A2`, `C2`):** Check-out flow with computed `10%` late check-out prompt: staff chooses **CHARGE** (`FolioCharge` + `Payment #2` + `TAMBAHAN` supplementary receipt linked to `paymentId`) or **WAIVE** (required reason + `AuditLog` + stored on `Reservation.lateCheckOutWaived*`, stripped from all unlocked API responses per `C2`). Stop & report.

---

## Milestone M4 — `R5` `"BUKTI PEMBAYARAN"` Invoice, Terbilang (TDD) & `R6` Settings UI

- [ ] **Task M4.1 (TDD):** `terbilangRupiah` in `src/lib/terbilang.ts` + `src/lib/__tests__/terbilang.test.ts` proving all 6 required cases (`80000`, `110000`, `100000`, `1000`, `242000`, `1000000`).
- [ ] **Task M4.2:** Extend `/properti` & `/api/properti` (key-gated) for hotel name (`"DIN.AR"` / `"Hotel Din.Ar"`), address, phone (default area `0351`), transfer bank text, check-in/out times, `cutOffHariBisnis` (default `'00:00'`), surcharge/grace/full-night settings, max guests, signer name, and `nomorBukuTamu` settings (prefix, zero-pad, reset period, starting number — noting in UI that starting number applies when a new period starts).
- [ ] **Task M4.3 (`A1`, `A2`):** Build `/api/folio/[id]/invoice` (`UTAMA` per `kunjunganId` listing all rooms in the visit e.g. `"15, 17"`, `TAMBAHAN` per `paymentId`; snapshot of rates/mode/tax; no tax lines when `0%`; `"SALINAN"` on reprint without mutating data) + `"BUKTI PEMBAYARAN"` paper-order view + 2-copy (`Tamu` & `Arsip`) `@media print` & PDF export. Stop & report.

---

## Milestone M5 — `R7` Daily Cash Result (`labaKas`) & Locked Monthly Report (Test-First)

- [ ] **Task M5.1 (TDD):** Fix business-day boundaries in `src/lib/daily-metrics.ts` using WIB (`Asia/Jakarta`) + `cutOffHariBisnis` (proving `28/10 04:00`, `05:00`, `07:15` WIB count on `28/10` and `27/10 23:10` WIB counts on `27/10`), compute `uangMasuk` per method (`TUNAI`, `TRANSFER`, `REDDOORZ`) on payment date and `labaKas = uangMasuk - pengeluaran`, and prove the DoD cash test (`27/10 = 180.000`; `28/10 = 160.000 TRANSFER + 80.000 + 80.000 = 320.000`; `50.000` expense -> `labaKas = 270.000`).
- [ ] **Task M5.2:** Update `/tutup-hari` (hide `ADR`/`RevPAR`/accrual profit; show `uangMasuk` per method without key, lock `labaKas`/expenses behind `"Kunci Keuangan"`) and build the locked Monthly Cash Report in `/laporan` (per-day `uangMasuk`, `pengeluaran`, `labaKas`; monthly totals per method; visits per day via `Kunjungan`; expense composition per category; waived late check-out log; this month vs. last month; aggregate-only PNG & PDF export with zero guest PII). Stop & report.

---

## Milestone M6 — Cleanup, Docs & Indonesian Staff Change List

- [ ] **Task M6.1:** Update `README.md`, create `CHANGELOG.md`, and write `PERUBAHAN-UNTUK-STAF.md` in Bahasa Indonesia.
- [ ] **Task M6.2:** Final verification of all Definition of Done items, full test/lint/build output, diff audit, and PII/secret check.
