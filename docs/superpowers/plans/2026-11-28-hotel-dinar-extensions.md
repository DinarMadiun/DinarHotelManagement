# Hotel Din.Ar Extensions (M1–M5, Revised) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan milestone-by-milestone, stopping at the end of each milestone for partner approval. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix and extend the existing `hotel-app` PMS for Hotel Din.Ar (Madiun) across shippable milestones (`M1`, `M2`, `M2A`, `M3`, `M4`, `M5`) with strict server-side `STAF`/`PEMILIK` access control, room-type tariff history, WIB stay pricing, and gap-free `BUKTI PEMBAYARAN` receipts.

**Architecture:** Preserve Next.js 16 App Router + Prisma 5 (PostgreSQL) + Tailwind v4 without moving/renaming existing files, using one migration workflow only: versioned raw SQL (`migration.sql` + `rollback.sql`) paired with `schema.prisma` + `prisma generate` (never `prisma db push`). Avoid duplicate sources of truth on `Reservation`, enforce partial unique indexes and row-locked `InvoiceCounter` numbering in PostgreSQL, and gate all financial routes/fields behind a central server-side `can(user, permission)` + 15-minute password step-up before building invoice UI.

**Tech Stack:** Next.js 16.4.6 (`--webpack`), React 19.3, TypeScript 5, Prisma 5.22 (PostgreSQL), Tailwind CSS 4, Vitest 5.1, `pnpm@11.20.0`.

**Spec:** Partner requirements R1–R7 and 2026-11-29 client revisions recorded in [docs/DECISIONS.md](../../DECISIONS.md).

## Global Constraints

- Do not recreate the project, change the stack, replace libraries, rename or move files, or rewrite working code.
- Database changes must be additive and reversible; never drop, rename, or retype existing columns or data.
- **Database Gate:** Nothing touches the live database until the partner confirms the migration on a restored copy of the backup.
- Keep ONE database migration workflow only: versioned raw SQL (`prisma/migrations/<id>/migration.sql` + `rollback.sql`) + `prisma generate`.
- Code, SQL comments, identifiers, docs, and commit messages stay in English; all user-facing text stays in Indonesian.
- Currency `"Rp 180.000"` (`id-ID`), dates `dd/mm/yyyy`, 24-hour times, timezone `Asia/Jakarta` (WIB).
- Never log or print guest personal data (name, address, ID number, phone). No secrets in repo. Do not deploy.

---

## Milestone M1 — R1 Guest Address (Complete)

- [x] **Task M1.1 (TDD):** `src/lib/guest-validation.ts` + `src/lib/__tests__/guest-validation.test.ts`
- [x] **Task M1.2:** Guest & check-in API validation (`src/app/api/tamu/*`, `src/app/api/reservasi/*`)
- [x] **Task M1.3:** Guest register list/add/edit/detail/CSV export + check-in & folio print UI

---

## Milestone M2 — Revised Schema, SQL, Rollback, Dry-Run & Boundary/Concurrency Tests (Files Only — No Live DB Execution)

- [x] **Task M2.0:** Record confirmed/superseded/unconfirmed decisions in `docs/DECISIONS.md` and commit.
- [x] **Task M2.1 (TDD):** WIB wall-clock & boundary helpers (`src/lib/wib-time.ts` + `src/lib/__tests__/wib-time.test.ts`) covering WIB midnight (`16:59Z`/`17:00Z`/`17:01Z`) and `12:00` / `13:00` WIB surcharge boundaries.
- [x] **Task M2.2 (TDD):** Transactional row-locked invoice numbering (`src/lib/invoice-number.ts` + `src/lib/__tests__/invoice-number.test.ts`) covering concurrent 2-staff & 20-staff issuance, rollback gap freedom, permanent voided numbers, and `SALINAN` reprints.
- [x] **Task M2.3 (TDD):** Read-only room reconciliation report (`src/lib/room-reconciliation.ts`, `src/lib/__tests__/room-reconciliation.test.ts`, and un-executed `scripts/reconcile-rooms-dry-run.ts`).
- [x] **Task M2.4:** Additive `prisma/schema.prisma` (zero new columns on `Reservation`), raw SQL `prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql` + `rollback.sql`, and separate un-executed data scripts with rollbacks in `prisma/scripts/`:
  - `data-01-property-checkin-1300.up.sql` / `.down.sql`
  - `data-02-taxconfig-zero.up.sql` / `.down.sql`
  - `data-03-initial-room-type-tariffs.up.sql` / `.down.sql`
- [ ] **STOP GATE:** Present revised SQL, schema, rollback, scripts, timezone table, workflow answer, and payment-timing impact; wait for partner backup verification & approval.

---

## Milestone M2A — Server-Side Access Control (`STAF` / `PEMILIK`) & Step-Up Auth (Before Any Invoice UI)

- [ ] **Task M2A.1 (Schema/SQL if needed for forced password change & immediate session revocation):** Additive nullable/defaulted columns on `User` (`mustChangePassword BOOLEAN DEFAULT false`, `sessionVersion INT DEFAULT 1` or DB-backed `aktif` + `passwordHash` check on every request) with paired SQL + rollback, keeping `User.role` values intact and changing default for new accounts to `'STAF'`.
- [ ] **Task M2A.2 (TDD):** Central `can(user, permission)` + single access-control config object (`src/lib/permissions.ts` + `src/lib/__tests__/permissions.test.ts`) mapping legacy roles (`OWNER` -> `PEMILIK`; `MANAJER`, `RESEPSIONIS`, `ADMIN_KEUANGAN`, `STAF` -> `STAF` unless configured) with default `DENY`, field-level `DailyClose` sanitizer for `STAF` (`kamarTersedia`, `kamarTerjual`, `okupansi`, `uangMasuk` only), and 15-minute rate-limited password step-up verifier + expiry tests.
- [ ] **Task M2A.3:** Enforce `can()` + active-user session check + first-login forced password change + `PEMILIK` financial step-up on the **server** across every dashboard route, API endpoint, CSV/PDF/print view; hide denied nav/widgets in `DashboardShell` and dashboard screens; write `AuditLog` entries (never storing passwords) for void, discount, manual adjustment, reopen close, tariff/tax/settings edit, role change, and financial access; report security audit findings (hashing, seeded passwords, session lifetime, generic login errors).

---

## Milestone M3 — R4 Stay Price Calculation (TDD) & Check-In / Check-Out Wiring

- [ ] **Task M3.1 (TDD):** Pure `calculateStayPrice` in `src/lib/stay-pricing.ts` + `src/lib/__tests__/stay-pricing.test.ts` using `RoomTypeTariff` selected by check-in timestamp, `jumlahDewasa + jumlahAnak` (respecting `childrenCountTowardOver2`), WIB `actualCheckIn ?? tanggalCheckIn` / `actualCheckOut ?? tanggalCheckOut`, `0%` tax support (no tax lines when `0%`), and all 5 expected cases (`180000`, `300000`, `100000`, `110000`, `242000`).
- [ ] **Task M3.2:** Wire `RoomTypeTariff` management (`/api/tarif`, `/tarif/page.tsx`), WIB datetime check-in/out pricing (`/api/reservasi/*`, `/reservasi/page.tsx`), single payment (`Payment.metode`, no deposit UI), and manual adjustment `FolioCharge` (`kategori = 'PENYESUAIAN'`, signed amount, required reason, audit logged, voidable).

---

## Milestone M4 — R5 Invoice ("BUKTI PEMBAYARAN"), Terbilang (TDD), 2-Copy Print & R6 Settings

- [ ] **Task M4.1 (TDD):** `terbilangRupiah` in `src/lib/terbilang.ts` + `src/lib/__tests__/terbilang.test.ts` proving all 6 required cases (`80000`, `110000`, `100000`, `1000`, `242000`, `1000000`).
- [ ] **Task M4.2:** Extend `/properti` & `/api/properti` (`PEMILIK`-only) for all R6 & open-rule settings.
- [ ] **Task M4.3:** Invoice issue/void/reprint endpoints (`/api/folio/[id]/invoice`) using `createPrismaLockedInvoiceStore`, omitting tax lines at `0%` tax, marking reprints `SALINAN`, and rendering 2-copy (`Lembar Tamu` & `Lembar Arsip`) `"BUKTI PEMBAYARAN"` receipt + `@media print` / PDF export.

---

## Milestone M5 — Cleanup, Docs & Indonesian Staff Change List

- [ ] **Task M5.1:** Update `README.md`, `CHANGELOG.md`, and `PERUBAHAN-UNTUK-STAF.md`.
- [ ] **Task M5.2:** Full regression suite, diff review, and PII audit.
