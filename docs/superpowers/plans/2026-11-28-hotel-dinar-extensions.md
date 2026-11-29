# Hotel Din.Ar Extensions (`M0` – `M6`, Brief v3 + Q1 & Additions) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan milestone-by-milestone, stopping at the end of each milestone for partner approval. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix and extend the existing `hotel-app` into Hotel Din.Ar's focused operational & cash-book system across milestones `M0`, `M1`, `M2`, `M2A`, `M3`, `M4`, `M5`, and `M6`, following Brief v3, Q1 (`Buku Tamu No.`), supplementary receipts (`UTAMA` / `TAMBAHAN`), and server-validated `"Kunci Keuangan"` security.

**Architecture:** Keep Next.js 16 App Router + Prisma 5 (PostgreSQL) + Tailwind v4 without moving/renaming existing files, using one database migration workflow only: versioned raw SQL (`migration.sql` + `rollback.sql`) paired with `schema.prisma` + `prisma generate`. Hide out-of-scope full-PMS screens (Tape Chart, `RateCalendar`, OTA commissions, deposits, accrual KPIs) without deleting code or columns, and validate all permissions and `"Kunci Keuangan"` sessions on the server.

**Tech Stack:** Next.js 16.4.6 (`--webpack`), React 19.3, TypeScript 5, Prisma 5.22 (PostgreSQL), Tailwind CSS 4, Vitest 5.1, `pnpm@11.20.0`.

**Spec:** Brief v3 + Q1 & Additions recorded in [docs/DECISIONS.md](../../DECISIONS.md).

## Global Constraints

- Do not recreate the project, change the stack, replace libraries, rename/move files, or rewrite working code.
- Database changes are additive and reversible only. Never drop, rename, or retype existing columns or data.
- Never delete rooms, users, reservations, or invoices (deactivate with flags; void with reason).
- **Database Gate:** Never run migrations or data scripts against a database holding real data; partner tests them on a restored backup copy first.
- UI text in Indonesian; code, comments, SQL comments, identifiers, and commit messages in English.
- Format: `"Rp 180.000"`, `dd/mm/yyyy`, 24-hour time, `Asia/Jakarta` (WIB).
- Never log or print guest personal data (name, address, ID number, phone) or any secret.

---

## Milestone M0 — P0 Security Hotfix (Before M2, Zero DB Migration)

Ships P0 authentication fixes only, requiring zero schema changes on the database.

- [ ] **Task M0.1 (TDD):** Fail-closed `JWT_SECRET` helper (throws when `NEXTAUTH_SECRET` is missing/empty; removes hardcoded `'hotel-management-secret'` fallback in `src/lib/auth.ts` and `src/middleware.ts`), seeded-password detection (`mustChangePassword` session claim when logging in with seeded default password), and server-side `User.aktif` DB verification on every authenticated request (`getCurrentUser` / `authorizeApi`).
- [ ] **Task M0.2:** Add `/api/auth/change-password` + `/ganti-password` forced password-change flow (blocks access to all other routes/APIs while `mustChangePassword` is true; rejects reusing the default password; logs `AuditLog` without logging any password).
- [ ] **Task M0.3:** Remove hardcoded demo quick-fill buttons (`admin123`) from `src/app/login/page.tsx`.
- [ ] **Task M0.4:** Run `pnpm run lint`, `pnpm run test`, `pnpm run build`, commit on `feat/hotel-dinar-extensions`, and **STOP** with real output.

---

## Milestone M1 — `R1` Guest Address (Complete)

- [x] **Task M1.1 (TDD):** `src/lib/guest-validation.ts` + `src/lib/__tests__/guest-validation.test.ts` (single-line ≤200 chars, `"-"` fallback).
- [x] **Task M1.2:** Guest & check-in API validation (`src/app/api/tamu/*`, `src/app/api/reservasi/*`).
- [x] **Task M1.3:** `"Alamat"` across `/tamu` (list, add/edit, detail, APOA CSV), `/reservasi` check-in modals, and `/folio` print header.

---

## Milestone M2 — `R2`, `R3`, `R6` Migration SQL, Schema, Rollback, Data Scripts & Dry Run (Files Only — Ready for Backup Test)

- [x] **Task M2.1:** Additive `prisma/schema.prisma`, `prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql`, and `rollback.sql`:
  - `Property` settings (`earlyCheckInFeePerHour DEFAULT 0`, `lateCheckOutGraceMinutes DEFAULT 0`, `lateCheckOutFullNightAfterHour`, `bukuTamuPrefix DEFAULT ''`, `bukuTamuZeroPad DEFAULT 0`, `bukuTamuResetPeriod DEFAULT 'YEARLY'`, `bukuTamuStartingNumber DEFAULT 1`, etc.).
  - `Reservation` additive fields (`nomorBukuTamu`, `bukuTamuPeriode` with partial unique index per period where not null; `lateCheckOutWaived*` audit fields).
  - `RoomTypeTariff` (`UNIQUE (roomTypeId, berlakuSejak)`).
  - Generic `SequenceCounter` (`PRIMARY KEY (counterKey, periodKey)` shared by `'INVOICE'`, `'BUKU_TAMU'`, and future non-staying visitors).
  - `Invoice` (`jenis: 'UTAMA' | 'TAMBAHAN'`, `status: 'ISSUED' | 'VOID'`, partial unique indexes `ON ("reservationId", "jenis") WHERE "status" = 'ISSUED'` and `ON ("folioId", "jenis") WHERE "status" = 'ISSUED'`).
  - Singleton `FinancialSecurityConfig` + server-validated `FinancialUnlockSession`.
- [x] **Task M2.2:** Separate un-executed data scripts + rollbacks in `prisma/scripts/`:
  - `data-01-property-checkin-1300.up.sql` / `.down.sql`
  - `data-02-taxconfig-zero.up.sql` / `.down.sql`
  - `data-03-initial-room-type-tariffs.up.sql` / `.down.sql` (`2000-01-01` WIB)
  - `data-04-early-checkin-zero.up.sql` / `.down.sql`
- [x] **Task M2.3 (TDD):** Corrected 21-room dry-run mapping (`VIP` `01–10`, `Standar` `18–21`, `Ekonomi` `11, 12A, 12, 14–17`) in `src/lib/room-reconciliation.ts` + `scripts/reconcile-rooms-dry-run.ts` (read-only), WIB boundary tests (`src/lib/wib-time.ts`), and generic `SequenceCounter` + `UTAMA`/`TAMBAHAN` + `nomorBukuTamu` concurrency tests (`src/lib/invoice-number.ts`).
- [ ] **STOP GATE:** Partner reviews revised M2 SQL/rollback/scripts and tests on a restored backup copy.

---

## Milestone M2A — `R8` Single Role & Server-Validated `"Kunci Keuangan"` (Test-First)

- [ ] **Task M2A.1 (TDD):** Central `ACCESS_CONFIG` + `can(user, permission, unlockState)` in `src/lib/permissions.ts` mapping all `User.role` values to the single combined operational role (new accounts default to it; default `DENY`), plus `FinancialSecurityConfig` salted-hash verifier, rate-limiter with temporary lockout, and 15-minute `FinancialUnlockSession` validator.
- [ ] **Task M2A.2:** Admin CLI script (`scripts/set-kunci-keuangan.ts` — initializes key when unset; no default value) & developer reset CLI script (`scripts/reset-kunci-keuangan.ts`), plus `/api/financial-key` (`POST` unlock, `PUT` change requiring old key, `DELETE` lock) writing `AuditLog` (`UNLOCK`, `FAIL`, `EXPIRE`, `CHANGE_KEY`) with zero secrets logged.
- [ ] **Task M2A.3:** Server enforcement & field-level response filtering across every page, API route, export, CSV, PDF, and print view:
  - Locked behind `"Kunci Keuangan"`: expense lists/totals (`GET /api/pengeluaran`), `RecurringExpense`, `PettyCash` history/balance, `ExpenseCategory` management, `labaKas`/`posisiKas`, `/laporan` (monthly report), waived late check-outs, `DailyClose` financial fields (`pendapatan*`, `laba*`, `totalBiaya`, `biaya*`, `komisiOta`, `posisiKas`), `/tarif` & `/properti` edits, `/users`, reopening a closed day, `/api/audit`.
  - Visible/allowed without the key: reservations, check-in/out, guest register, payments/invoices, write-only expense/petty-cash entry (configurable in `ACCESS_CONFIG`), and limited `DailyClose` (`kamarTersedia`, `kamarTerjual`, `okupansi`, `uangMasuk` per method).
  - Default `/` landing route directs to operational register (`/reservasi`), removing financial widgets from unlocked views.
- [ ] **Task M2A.4 (TDD Matrix):** Automated permission matrix tests covering every route & API endpoint × `{unauthenticated, no key, valid key, expired key}` + rate-limit lockout + field-absence assertions on `DailyClose`. Stop & report.

---

## Milestone M3 — `R4` Stay Price Pure Function & Check-In/Check-Out Wiring (Test-First)

- [ ] **Task M3.1 (TDD):** Pure `calculateStayPrice` in `src/lib/stay-pricing.ts` + `src/lib/__tests__/stay-pricing.test.ts`:
  - Inputs: `roomType`, `baseRate`, `over2Rate`, `guestCount` (`jumlahDewasa + jumlahAnak` per `childrenCountTowardOver2`), `checkInAt`, `checkOutAt` (WIB), settings (`jamCheckIn = '13:00'`, `jamCheckOut = '12:00'`, `earlyCheckInFeePerHour = 0` so `04:00–07:15` dawn & `11:30` arrivals pay base rate, `over2RateMode`, `maxGuestsPerRoom`, `lateCheckOutGraceMinutes = 0`, `lateCheckOutMode = 'FLAT_PCT'`, `lateCheckOutPct = 10`, `lateCheckOutFullNightAfterHour = null`).
  - Proves all 5 Brief v3 expected cases (`180000`, `300000`, `80000`, `110000`, `242000`) plus grace-minute and full-night-after-hour cases.
- [ ] **Task M3.2:** Wire `RoomTypeTariff` management (`/api/tarif`, `/tarif/page.tsx` — hiding `RateCalendar` & multi-channel forms), auto-assign/manual-override `nomorBukuTamu` at check-in (with `AuditLog` on override), keep `Folio` `OPEN` until check-out, add `FolioCharge` `PENYESUAIAN` (signed amount, required reason, `AuditLog`, voidable), and hide Tape Chart / OTA commission / deposit UI.
- [ ] **Task M3.3:** Check-out flow with computed `10%` late check-out prompt: staff chooses **CHARGE** (`FolioCharge` + `Payment #2` + `TAMBAHAN` supplementary receipt) or **WAIVE** (required reason + `AuditLog` + stored on `Reservation.lateCheckOutWaived*` visible only in locked financial section). Stop & report.

---

## Milestone M4 — `R5` `"BUKTI PEMBAYARAN"` Invoice, Terbilang (TDD) & `R6` Settings UI

- [ ] **Task M4.1 (TDD):** `terbilangRupiah` in `src/lib/terbilang.ts` + `src/lib/__tests__/terbilang.test.ts` proving all 6 required cases (`80000`, `110000`, `100000`, `1000`, `242000`, `1000000`).
- [ ] **Task M4.2:** Extend `/properti` & `/api/properti` (key-gated) for hotel name (`"DIN.AR"` / `"Hotel Din.Ar"`), address, phone (default area `0351`), transfer bank text, check-in/out times, `cutOffHariBisnis` (default `'00:00'`), surcharge/grace/full-night settings, max guests, signer name, and `nomorBukuTamu` settings (prefix, zero-pad, reset period, starting number).
- [ ] **Task M4.3:** Build `/api/folio/[id]/invoice` (`UTAMA` issued on check-in payment, `TAMBAHAN` on late check-out charge; snapshot of rates/mode/tax; no tax lines when `0%`; `"SALINAN"` on reprint without mutating data) + `"BUKTI PEMBAYARAN"` paper-order view (`Buku Tamu No.`, guest address, room type & number(s), WIB check-in/out dates & times, nights, guests, charge table, `Uang sejumlah`, `Terbilang Rp.`, payment method `TUNAI`/`TRANSFER`/`REDDOORZ`, `KET.`, signer) + 2-copy (`Tamu` & `Arsip`) `@media print` & PDF export. Stop & report.

---

## Milestone M5 — `R7` Daily Cash Result (`labaKas`) & Locked Monthly Report (Test-First)

- [ ] **Task M5.1 (TDD):** Fix business-day boundaries in `src/lib/daily-metrics.ts` using WIB (`Asia/Jakarta`) + `cutOffHariBisnis` (proving `28/10 04:00`, `05:00`, `07:15` WIB count on `28/10` and `27/10 23:10` WIB counts on `27/10`), compute `uangMasuk` per method (`TUNAI`, `TRANSFER`, `REDDOORZ`) on payment date and `labaKas = uangMasuk - pengeluaran`, and prove the DoD cash test (`27/10 = 180.000`; `28/10 = 160.000 TRANSFER + 80.000 + 80.000 = 320.000`; `50.000` expense $\rightarrow$ `labaKas = 270.000`).
- [ ] **Task M5.2:** Update `/tutup-hari` (hide `ADR`/`RevPAR`/accrual profit; show `uangMasuk` per method without key, lock `labaKas`/expenses behind `"Kunci Keuangan"`) and build the locked Monthly Cash Report in `/laporan` (per-day `uangMasuk`, `pengeluaran`, `labaKas`; monthly totals per method; visits per day; expense composition per category; waived late check-out log; this month vs. last month; aggregate-only PNG & PDF export with zero guest PII). *(Document additive `VisitorVisit` / `jenisKunjungan` design for non-staying visitors without building it until confirmed).* Stop & report.

---

## Milestone M6 — Cleanup, Docs & Indonesian Staff Change List

- [ ] **Task M6.1:** Update `README.md`, create `CHANGELOG.md`, and write `PERUBAHAN-UNTUK-STAF.md` in Bahasa Indonesia.
- [ ] **Task M6.2:** Final verification of all Definition of Done items, full test/lint/build output, diff audit, and PII/secret check.
