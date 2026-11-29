# Hotel Din.Ar Extensions (`M0` – `M7`, Consolidated Work Order) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan milestone-by-milestone, stopping at the end of each milestone for partner approval. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix and extend the existing `hotel-app` into Hotel Din.Ar's PC-only operational & cash-book system across milestones `M0`, `M1`, `M2`, `M2A`, `M3`, `M4`, `M5`, `M6`, and `M7` (legacy Excel import), governed by the **Consolidated Work Order** in [docs/DECISIONS.md](../../DECISIONS.md).

**Architecture:** Keep Next.js 16 App Router + Prisma 5 (PostgreSQL) + Tailwind v4 without moving/renaming existing files, using **raw SQL migrations (`migration.sql` + `rollback.sql`) ONLY** (never `prisma migrate deploy`). Defer digital `Invoice` numbering (`A1`) in favor of a Visit Receipt Print View while keeping `Kunjungan`, `BUKU_TAMU` `SequenceCounter`, `visit-folio` allocation, and `terbilang`. Use a zero-dependency Node `zlib` OOXML module (`src/lib/xlsx-oo.ts`) for `.xlsx` export (`M5`) and legacy `.xlsx` import (`M7`).

**Tech Stack:** Next.js 16.4.6 (`--webpack`), React 19.3, TypeScript 5, Prisma 5.22 (PostgreSQL), Tailwind CSS 4, Node `zlib` (OOXML `.xlsx`), Vitest 5.1, `pnpm@11.20.0`.

**Specs & Runbooks:** [docs/DECISIONS.md](../../DECISIONS.md) · [docs/RUNBOOK-M2-TEST.md](../../RUNBOOK-M2-TEST.md)

---

## Milestone M0 — P0 Security Hotfix (Code Complete — Commits `6de1dec`, `6aaa24a`)

- [x] **Task M0.1–M0.4:** Fail-closed `NEXTAUTH_SECRET`, forced seed-password change (`mustChangePassword` JWT claim, zero DB migration), server/API `User.aktif` DB check, demo login buttons removed, and `scripts/secure-seed-accounts.ts` (dry-run by default, `--apply` deactivates unused seeded accounts).

---

## Milestone M1 — `R1` Guest Address (Complete — Commits `a647cd2`, `4ebac47`, `ce10133`)

- [x] **Task M1.1–M1.3:** Single-line ≤200-char guest address validation, check-in enforcement, and `"Alamat"` across `/tamu`, `/reservasi`, and `/folio`.

---

## Milestone M2 — Additive Schema, Trimmed SQL, Rollback, Runbook & `visit-folio` Tests (`A1–A3`, `B1–B3`, `C2d`)

*(Next to execute once partner approves the Consolidated Work Order plan & M2 SQL diff)*

- [ ] **Task M2.1 (`A1–A3`, `B3`, `C2d`):** Apply the approved scope-trimmed revision to `prisma/schema.prisma`, `prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql`, and `rollback.sql`:
  - **Remove (`A1`, `A2`):** `Invoice` table + all `Invoice_*` indexes/constraints, `Property.invoiceNumberPrefix`, `Property.lateCheckOutMode`, `Property.lateCheckOutGraceMinutes`, and `Property.lateCheckOutFullNightAfterHour`.
  - **Add (`A3`, `B3`, `C2d`):** `Property.setoranRumusMode` + `Property.kasAwalSetoran`; `DailyClose.kasDiharapkan`, `kasFisikHitung`, `selisihKas`, `catatanSetoran`; `LoginThrottle` + `LoginAttemptLog`; `ImportMappingTemplate` + `ImportBatch` + nullable `importBatchId` on `Guest`, `Kunjungan`, `Reservation`, `Folio`, `FolioCharge`, and `Payment`.
  - **Keep:** `Kunjungan` (`nomorBukuTamu INTEGER`, `bukuTamuPeriode`), `BUKU_TAMU` `SequenceCounter`, `Payment.paymentGroupId`, `DailyClose.calcVersion`/`cutOffJam`, `RoomTypeTariff`, `FinancialSecurityConfig`, `FinancialUnlockSession`, and `data-01..05`.
- [ ] **Task M2.2 (`B2`):** Add `CONFIRM_DB_HOST` host-matching guard to `scripts/reconcile-rooms-dry-run.ts` and write `scripts/verify-m2.sql` matching [docs/RUNBOOK-M2-TEST.md](../../RUNBOOK-M2-TEST.md).
- [ ] **Task M2.3 (TDD, `A1`, `B1`):** Trim `Invoice` numbering/void/reprint helpers from `src/lib/invoice-number.ts` (keeping `BUKU_TAMU` `SequenceCounter` + `formatBukuTamuDisplay`) and expand `src/lib/visit-folio.ts` + `src/lib/__tests__/visit-folio.test.ts` to prove:
  1. Equal 2-room (`15 & 17`, `80.000 + 80.000 = 160.000`) & unequal 2-room (`VIP 180.000 + Ekonomi 80.000 = 260.000`) allocations (`balance = 0`).
  2. Partial payment proportional allocation with remainder on anchor Folio.
  3. Independent room check-out (Room 1 checks out and closes its Folio while Room 2 stays `CHECKED_IN` / `OPEN`).
  4. Grouped payment void (`paymentGroupId` voids all sibling rows atomically, requires `alasanVoid`, writes `AuditLog`).
  5. Late check-out `10%` fee (`FolioCharge` + `Payment #2`) on one room of a 2-room visit reflected in the Visit Receipt Print View payload.
- [ ] **STOP GATE:** Partner runs [docs/RUNBOOK-M2-TEST.md](../../RUNBOOK-M2-TEST.md) against scratch & restored-backup DB.

---

## Milestone M2A — `R8` Single Role, DB Login Throttling & `"Kunci Keuangan"` (`B3`, `B5`, `C1–C2`, Test-First)

- [ ] **Task M2A.1 (TDD, `B5`, `C1`):** Central `src/lib/permissions.ts` mapping all legacy `User.role` values (`OWNER | MANAJER | RESEPSIONIS | ADMIN_KEUANGAN`) in **one place only** to the single working role (`can()` default `DENY`; new users receive the working role), plus `FinancialSecurityConfig` verifier, global lockout, 15-min `FinancialUnlockSession` validator, and session revocation on key change/reset, user deactivation, and logout.
- [ ] **Task M2A.2 (TDD, `B3`):** Database-backed login throttling (`LoginThrottle` per normalized username & IP) + failed login logging (`LoginAttemptLog` + `AuditLog` `LOGIN_FAIL` when user exists; username, time, IP if present, **never** passwords) wired into `POST /api/auth/login`.
- [ ] **Task M2A.3 (`B5`, `C2`):** Remove all role selectors, role badges, and role names from `/users`, `DashboardShell`, `/login`, `/ganti-password`, `/pengeluaran`, and `middleware.ts`; route `/` to `/reservasi` (no financial widgets); add `scripts/set-kunci-keuangan.ts`, `scripts/reset-kunci-keuangan.ts`, and `/api/financial-key`; enforce server-side field-level stripping of `DailyClose` financial/setoran fields and `Reservation.lateCheckOutWaived*` when locked.
- [ ] **Task M2A.4 (TDD Matrix & `git grep` Gate):** Automated permission matrix tests (`{unauthenticated, no key, valid key, expired key, revoked}`) + DB login throttle tests + verify `git grep -E "OWNER|MANAJER|RESEPSIONIS|ADMIN_KEUANGAN" src/` hits **only** `src/lib/permissions.ts` and test files. Stop & report.

---

## Milestone M3 — `R4` Stay Price Pure Function, Arrival/Payment Date Rules & Check-In/Out Wiring (`A2`, `B4`, Test-First)

- [ ] **Task M3.1 (TDD, `A2`, `D7`):** Pure `calculateStayPrice` in `src/lib/stay-pricing.ts`:
  - Flat `10%` late check-out charged once after `12:00` WIB (`lateCheckOutPct = 10`; no `HOURLY_PCT`, grace minutes, or full-night cutoff per `A2`).
  - `earlyCheckInFeePerHour = 0` (`04:00–07:15` WIB dawn & `11:30` WIB arrivals = base rate), `over2RateMode` (`REPLACEMENT | SURCHARGE`), `childrenCountTowardOver2`.
  - Proves all 5 expected totals (`180000`, `300000`, `80000`, `110000`, `242000`) using actual WIB arrival/departure instants.
- [ ] **Task M3.2 (`B4`, `D3`, `D4`):** Wire `RoomTypeTariff` UI/API (hide `RateCalendar` & multi-channel plans), single/multi-room `Kunjungan` check-in + `BUKU_TAMU` assignment/manual override (`AuditLog`), grouped payment allocation + atomic grouped payment void, `PENYESUAIAN` charges, hide out-of-scope PMS views (Tape Chart, OTA commissions, deposits), and allow staff to set actual arrival datetime & payment date (`default = now()`) **bounded to the open WIB business day** with `AuditLog` (`dataBefore`/`dataAfter`).
- [ ] **Task M3.3 (`A1`, `A2`, `C2`):** Check-out flow with flat `10%` late fee prompt: **CHARGE** (`FolioCharge` + `Payment #2`, shown in Visit Receipt Print View) or **WAIVE** (reason + `AuditLog` + `Reservation.lateCheckOutWaived*` stripped when locked). Stop & report.

---

## Milestone M4 — `R6` Settings, Terbilang (TDD) & Visit Receipt Print View (`A1`, `A2`)

- [ ] **Task M4.1 (TDD):** `terbilangRupiah` in `src/lib/terbilang.ts` + `src/lib/__tests__/terbilang.test.ts` proving all 6 required cases (`80000`, `110000`, `100000`, `1000`, `242000`, `1000000`).
- [ ] **Task M4.2 (`A2`, `A3`):** Key-gated `/properti` settings UI/API: hotel name, address, phone (`0351`), transfer account text, `jamCheckIn` (`13:00`), `jamCheckOut` (`12:00`), `cutOffHariBisnis` (`00:00` UNCONFIRMED), `earlyCheckInFeePerHour` (`0`), `lateCheckOutPct` (`10`), `over2RateMode`, `childrenCountTowardOver2`, `maxGuestsPerRoom`, `namaPenandatangan`, `nomorBukuTamu` settings, and `"Setoran Kas"` settings (`setoranRumusMode`, `kasAwalSetoran`).
- [ ] **Task M4.3 (`A1`, `B1`):** Simple **Visit Receipt Print View** (`/kunjungan/[id]/cetak` or modal/@media print from `/reservasi` & `/folio`, zero `Invoice` table/counter/void/`SALINAN`): hotel header, `Buku Tamu No.` (`"-"` if `NULL`), guest name & address, room number(s) & type(s), WIB check-in/out dates & times, nights, guest count, itemized stay charges + any late check-out `FolioCharge` (including on 1 room of a 2-room visit), payments (`Payment #1` + `Payment #2`), total paid, `Terbilang Rp.`, payment method (`TUNAI`/`TRANSFER`/`REDDOORZ`), notes, and signer. Stop & report.

---

## Milestone M5 — `R7` WIB Cash, `"Setoran & Selisih Kas"`, Monthly Report & `.xlsx` Export (`A3`, `C1`, Test-First)

- [ ] **Task M5.1 (TDD, `A3`, `D6`):** WIB `cutOffHariBisnis` boundaries in `src/lib/daily-metrics.ts` (`28/10 04:00, 05:00, 07:15` WIB -> `28/10`; `27/10 23:10` WIB -> `27/10`; DoD cash test `27/10 = 180.000`, `28/10 = 320.000 - 50.000 = 270.000`), immutable `LEGACY_UTC_V1` vs `WIB_CASH_V2` handling, and configurable `"Setoran & Selisih Kas"` calculator (`kasDiharapkan`, `kasFisikHitung`, `selisihKas`).
- [ ] **Task M5.2 (`A3`, `A4`):** Update `/tutup-hari` (hide occupancy/`ADR`/`RevPAR`/accrual profit; enter counted cash & note at close; lock `kasDiharapkan`/`selisihKas`/`labaKas`/expenses behind `"Kunci Keuangan"` + `AuditLog`) and build the locked Monthly Cash Report in `/laporan` (daily cash by method, expenses by category, waived late check-outs, setoran variances, this month vs last month, mixed-`calcVersion` banner, PNG/PDF export with zero guest PII).
- [ ] **Task M5.3 (TDD, `C1`):** Shared formula-injection sanitizer (`=`, `+`, `-`, `@`, `\t`, `\r`) applied to **all** CSV/Excel exports (including `/tamu` APOA CSV and `/laporan` CSV) + zero-dependency Node `zlib` `.xlsx` exporter (`src/lib/xlsx-oo.ts` + `GET /api/laporan/export-xlsx`):
  - **Monthly `.xlsx` (Must, requires `"Kunci Keuangan"`):** 4 sheets (`Ringkasan`, `Harian`, `Pengeluaran per Kategori`, `Bulan Ini vs Bulan Lalu`), numeric `#,##0` Rupiah cells, real WIB dates, generation-timestamp footer, mixed-`calcVersion` note, zero guest PII, `AuditLog` (`EXPORT`).
  - **Daily `.xlsx` (Should):** Exports only fields permitted by current unlock state (`AuditLog` `EXPORT`).
  - Tests: formula sanitizer (`"=cmd"` neutralized), zero PII, locked = `403` on monthly/financial export, `AuditLog` written. Stop & report.

---

## Milestone M6 — Cleanup, Docs & Indonesian Staff Change List

- [ ] **Task M6.1–M6.2:** Update `README.md` (including `ENCRYPTION_KEY` vault/rotation rules and deployment options), `CHANGELOG.md`, `PERUBAHAN-UNTUK-STAF.md` (Bahasa Indonesia), and verify clean diff/lint/tests/build. Stop & report.

---

## Milestone M7 — `R9` Legacy Excel Book Import Wizard, Reconciliation & Batch Rollback (`C2`, Before Go-Live)

- [ ] **Task M7.1 (TDD, `C2b`, `C2f`):** Hardened in-memory `.xlsx` reader in `src/lib/xlsx-oo.ts` + configurable cell parser (`src/lib/excel-import-parser.ts`):
  - Rejects `.xls`/`.xlsm`, `vbaProject.bin` macros, `xl/externalLinks`, XXE, files >10 MB or >10,000 rows; reads cached values only; never logs cell contents or persists uploaded files.
  - Parses Excel serial dates & WIB text timestamps (English & Indonesian month names, e.g. `"27-Oct-26 23:10"`, `"27-Okt-26 23:10"`), Rupiah strings (`Rp`, dots, spaces), multi-room cells via configurable separator (e.g. `"."` for `"15.17"`) validated against `Room.nomor`, `"TF"` -> `TRANSFER` else `TUNAI` `[ASSUMPTION]`, `REDODRZ` sheet -> `REDDOORZ` `[ASSUMPTION]`, skips blank/header/total rows, and routes ambiguous rows to `"Perlu Ditinjau"` (`row + reason`, never imported).
- [ ] **Task M7.2 (TDD, `C2c`, `C2d`, `C2e`):** Transactional importer & batch rollback engine (`src/lib/excel-import-service.ts`):
  - Creates `Guest` (masked ID in preview, encrypted via `encryptText` on commit), `Kunjungan` (`nomorBukuTamu = NULL` unless mapped; `SequenceCounter` untouched), `Reservation`(s), `Folio`(s), `FolioCharge`(s) (no tax lines, no fee recomputation), and `Payment`(s) dated on the **payment date** (allocated across multi-room Folios by tariff, or placed on anchor Folio + flagged if amount differs from tariff sum; `DailyClose` untouched).
  - Deduplicates `(checkInInstant, sortedRoomNumbers, totalAmount, paymentDate)` — skips & reports duplicates.
  - Records `ImportBatch` + `importBatchId` on created rows + `AuditLog` (`IMPORT` with batch ID & counts only, zero PII); computes pre-commit file totals vs post-commit DB totals per day/month/method (`difference` must equal `0`).
  - Conditional batch rollback (`POST /api/import-excel/[batchId]/rollback`): allowed **only** if zero rows in the batch were edited (`updatedAt > createdAt`), voided (`isVoid = true`), or fall on a `CLOSED` `DailyClose` business day.
- [ ] **Task M7.3 (`C2a`, `C2g`):** Key-gated Import Wizard UI (`/impor-excel`) (`Upload .xlsx -> Pilih Sheet & Baris Header -> Pemetaan Kolom & Simpan Template -> Pratinjau & Rekonsiliasi -> Simpan`) + full synthetic `.xlsx` test suite (`27/10 23:10` room `6` `180.000` -> `180.000` on `27/10`; `28/10 04:00` rooms `15.17` `160.000 TF` + `05:00` room `11` `80.000` + `07:15` room `12A` `80.000` -> `320.000` on `28/10` with `160.000 TRANSFER`; duplicate skip; bad date -> review list; `"=cmd"` neutralized on export; locked = `403`; batch rollback allowed & blocked; `5,000`-row performance test). Stop & report before Go-Live Checklist (`Section 7` of `DECISIONS.md`).
