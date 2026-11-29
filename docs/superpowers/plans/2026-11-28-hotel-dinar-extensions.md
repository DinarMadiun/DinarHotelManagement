# Hotel Din.Ar Extensions (`M0` – `M6`, Brief v3 + Q1, A1–C2 & D1–D7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan milestone-by-milestone, stopping at the end of each milestone for partner approval. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix and extend the existing `hotel-app` into Hotel Din.Ar's focused operational & cash-book system across milestones `M0`, `M1`, `M2`, `M2A`, `M3`, `M4`, `M5`, and `M6`, following Brief v3, Q1 (`Buku Tamu No.`), `A1–A6`, `B1–B3`, `C1–C2`, and `D1–D7`.

**Architecture:** Keep Next.js 16 App Router + Prisma 5 (PostgreSQL) + Tailwind v4 without moving/renaming existing files, using one database migration workflow only: versioned raw SQL (`migration.sql` + `rollback.sql`, non-idempotent — run once) paired with `schema.prisma` + `prisma generate`. Hide out-of-scope full-PMS screens without deleting code or columns, keep closed `DailyClose` rows immutable (`calcVersion`), and validate all permissions and `"Kunci Keuangan"` sessions on the server.

**Tech Stack:** Next.js 16.4.6 (`--webpack`), React 19.3, TypeScript 5, Prisma 5.22 (PostgreSQL), Tailwind CSS 4, Vitest 5.1, `pnpm@11.20.0`.

**Spec:** Brief v3 + Q1 + `A1–D7` recorded in [docs/DECISIONS.md](../../DECISIONS.md).

## Global Constraints

- Do not recreate the project, change the stack, replace libraries, rename/move files, or rewrite working code.
- Database changes are additive and reversible only. Never drop, rename, or retype existing columns or data.
- Never delete rooms, users, reservations, tax configs, or invoices (deactivate with flags; void with reason).
- **Database Gate:** Never run migrations or data scripts against a database holding real data; partner tests them on a restored backup copy first.
- UI text in Indonesian; code, comments, SQL comments, identifiers, and commit messages in English.
- Format: `"Rp 180.000"`, `dd/mm/yyyy`, 24-hour time, `Asia/Jakarta` (WIB).
- Never log or print guest personal data (name, address, ID number, phone) or any secret.

---

## Milestone M0 — P0 Security Hotfix (Code Complete — Ready for Operator Release Steps)

- [x] **Task M0.1 (TDD, `B1–B3`):** Fail-closed `NEXTAUTH_SECRET`, one-way bcrypt digest seed-password check (`mustChangePassword` JWT claim, zero DB migration, zero plaintext password in code), and server/API `User.aktif` DB verification (`401` on next request when deactivated).
- [x] **Task M0.2 (`B1`):** `/api/auth/change-password` + `/ganti-password` forced password-change flow.
- [x] **Task M0.3:** Removed demo quick-fill buttons on `src/app/login/page.tsx`.
- [x] **Task M0.4 (`D1`, `D2`):** Added `src/lib/seed-account-remediation.ts` + `scripts/secure-seed-accounts.ts` (NOT run, dry-run by default, `--apply` sets `aktif = false` on unused seeded accounts via `bcrypt.compare`, prints usernames only, prevents 0-active-user lockout), verified `.env*` git history & Vercel build pipeline, and passed full lint/test/build.

---

## Milestone M1 — `R1` Guest Address (Complete)

- [x] **Task M1.1–M1.3:** `src/lib/guest-validation.ts`, `/api/tamu/*` + `/api/reservasi/*` validation, and `"Alamat"` UI across `/tamu`, `/reservasi`, and `/folio`.

---

## Milestone M2 — `R2`, `R3`, `R6` Migration SQL, Schema, Rollback, Data Scripts & Dry Run (Files Only — Ready for Restored-Copy Test)

- [x] **Task M2.1 (`A1–A6`, `D3–D6`):** Additive `prisma/schema.prisma`, non-idempotent `migration.sql`, and `rollback.sql`:
  - `Property` settings (`cutOffHariBisnis DEFAULT '00:00'` UNCONFIRMED, `earlyCheckInFeePerHour DEFAULT 0`, `bukuTamuStartingNumber DEFAULT 1`, etc.).
  - `Kunjungan` visit table (`nomorBukuTamu INTEGER`, `bukuTamuPeriode TEXT`, partial unique index) + `Reservation.kunjunganId` (lazy creation with `nomorBukuTamu = NULL` for pre-existing stays per `D4`) + `Reservation.lateCheckOutWaived*`.
  - `Payment.paymentGroupId` (`D3`: links per-Folio allocated payments `80.000 + 80.000 = 160.000` so every room `Folio` has `balance = 0`).
  - `DailyClose.calcVersion` (`'LEGACY_UTC_V1'` default vs `'WIB_CASH_V2'`) + `DailyClose.cutOffJam` (`D6`: protects closed `DailyClose` snapshots from recomputation or silent rule mixing).
  - `RoomTypeTariff`, generic `SequenceCounter`, `Invoice` (`UTAMA` anchored on lowest room number's `Folio` per `D3`; `TAMBAHAN` unique per `paymentId` per `A2`), and singleton `FinancialSecurityConfig` + `FinancialUnlockSession`.
- [x] **Task M2.2 (`D5`, `D6`):** Separate un-executed data scripts + rollbacks in `prisma/scripts/`:
  - `data-01-property-checkin-1300.{up,down}.sql`
  - `data-02-taxconfig-zero.{up,down}.sql` (`.down.sql` deactivates instead of `DELETE`)
  - `data-03-initial-room-type-tariffs.{up,down}.sql` (`RAISE NOTICE` + `RAISE EXCEPTION` unless exact 3 active `RoomType` rows `VIP`/`Standar`/`Ekonomi` match)
  - `data-04-early-checkin-zero.{up,down}.sql`
  - `data-05-property-cutoff-0000.{up,down}.sql` (cut-over step, UNCONFIRMED)
- [x] **Task M2.3 (TDD, `D3`, `D4`):** 21-room dry-run mapping (`room-reconciliation.ts`), WIB helpers (`wib-time.ts`), `SequenceCounter`/`Invoice` concurrency (`invoice-number.ts`), and 2-room `"15.17"` Rp 160.000 allocation + lazy legacy `Kunjungan` tests (`visit-folio.ts`).
- [ ] **STOP GATE:** Partner reviews `D1–D7` report and tests M2 SQL/rollback/scripts on a restored backup copy. **Do NOT start `M2A` until approved.**

---

## Milestone M2A — `R8` Single Role & Server-Validated `"Kunci Keuangan"` (`C1`, `C2`, Test-First)

- [ ] **Task M2A.1 (TDD, `C1`):** Central `ACCESS_CONFIG` + `can(user, permission, unlockState)` in `src/lib/permissions.ts`, `FinancialSecurityConfig` salted-hash verifier, global rate-limiter with temporary lockout, 15-minute `FinancialUnlockSession` validator, and session revocation on key change/reset, user deactivation, and logout.
- [ ] **Task M2A.2 (`C1`):** `scripts/set-kunci-keuangan.ts`, `scripts/reset-kunci-keuangan.ts`, `/api/financial-key`, and session revocation hooks in `/api/auth/logout` & `/api/users/[id]`.
- [ ] **Task M2A.3 (`C2`):** Server enforcement & field-level response stripping (`DailyClose` financial fields AND all `Reservation.lateCheckOutWaived*` fields stripped when locked) across all routes, APIs, and exports; operational `/` landing route.
- [ ] **Task M2A.4 (TDD Matrix, `C1`, `C2`):** Automated permission matrix tests covering all routes/APIs × unlock states + session revocation + global lockout + field-absence assertions on `DailyClose` and `Reservation.lateCheckOutWaived*`. Stop & report.

---

## Milestone M3 — `R4` Stay Price Pure Function, Multi-Room `Kunjungan` & Check-In/Check-Out Wiring (`D3`, `D4`, `D7`, Test-First)

- [ ] **Task M3.1 (TDD, `D7`):** Pure `calculateStayPrice` in `src/lib/stay-pricing.ts` proving all 5 Brief v3 expected cases (`180000`, `300000`, `80000`, `110000`, `242000`), dawn arrivals (`04:00–07:15` WIB = base rate), grace minutes, and full-night-after-hour cases — evaluating actual/explicit WIB arrival & departure instants (never misreading date-only `00:00:00.000Z` `tanggalCheckIn` as `07:00` WIB).
- [ ] **Task M3.2 (`D3`, `D4`):** Wire `RoomTypeTariff` UI/API, multi-room check-in creating 1 `Kunjungan` + 1 integer `nomorBukuTamu` + per-Folio `Payment.paymentGroupId` allocation (`balance = 0` on every room `Folio`) + 1 `UTAMA` receipt, lazy `ensurePrismaReservationKunjungan` (`nomorBukuTamu = null`) for pre-existing stays, `PENYESUAIAN` charges, and hide out-of-scope PMS views.
- [ ] **Task M3.3 (`A2`, `C2`):** Check-out `10%` late fee prompt (**CHARGE** -> `FolioCharge` + `Payment` + `TAMBAHAN` receipt per `paymentId`; **WAIVE** -> reason + `AuditLog` + `Reservation.lateCheckOutWaived*` stripped when locked). Stop & report.

---

## Milestone M4 — `R5` `"BUKTI PEMBAYARAN"` Invoice, Terbilang (TDD) & `R6` Settings UI

- [ ] **Task M4.1–M4.3:** `terbilangRupiah` (6 required cases), key-gated `/properti` settings UI, and `/api/folio/[id]/invoice` + 2-copy `"BUKTI PEMBAYARAN"` print & PDF view (`UTAMA` resolved via `kunjunganId` from any room in the visit; `"SALINAN"` on reprint). Stop & report.

---

## Milestone M5 — `R7` Daily Cash Result (`labaKas`) & Locked Monthly Report (`D6`, Test-First)

- [ ] **Task M5.1 (TDD, `D6`):** WIB `cutOffHariBisnis` boundaries (`28/10 04:00, 05:00, 07:15` WIB -> `28/10`; `27/10 23:10` WIB -> `27/10`; DoD cash test `180.000` & `270.000`), writing `calcVersion = 'WIB_CASH_V2'` and `cutOffJam` on new closes while keeping closed `LEGACY_UTC_V1` rows untouched.
- [ ] **Task M5.2 (`D6`):** Updated `/tutup-hari` and locked Monthly Cash Report in `/laporan` (honoring frozen `CLOSED` `DailyClose` snapshots, surfacing explicit rule-transition notice when a month mixes `LEGACY_UTC_V1` and `WIB_CASH_V2`, aggregate-only PNG/PDF with zero guest PII). Stop & report.

---

## Milestone M6 — Cleanup, Docs & Indonesian Staff Change List

- [ ] **Task M6.1–M6.2:** `README.md`, `CHANGELOG.md`, `PERUBAHAN-UNTUK-STAF.md`, and final DoD verification.
