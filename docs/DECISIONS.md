# Architecture & Product Decisions Log (`Hotel Din.Ar` — Brief v3 + Q1 & A1–C2 Rulings)

Last updated: 2026-11-29

This document records all client-confirmed rules, partner-approved design decisions (`Q1`, `A1–A6`, `B1–B3`, `C1–C2`), superseded items with date and reason, operational & migration safety rules, out-of-scope PMS surfaces that are **hidden (never deleted)**, and decisions that remain **UNCONFIRMED** by the client (kept as configurable settings).

---

## 1. Confirmed by the Client & Partner Rulings (2026-11-29)

1. **Zero Tax (`0%`):** Tariff-sheet prices are final Rupiah amounts paid. Late check-out `10%` is a surcharge, not a tax. No tax lines appear when tax and service charge are both `0%`.
2. **One Initial Stay Payment, No Deposit:** Deposit features are out of scope and will not be built.
3. **Cash-Basis Daily Result Only (`labaKas`):** `labaKas = uangMasuk - pengeluaran` on the WIB business date (`Property.cutOffHariBisnis`, default `'00:00'` WIB) of the payment/expense, tracked per payment method (`TUNAI`, `TRANSFER`, `REDDOORZ`). Accrual/operating profit (`labaOperasional`), `ADR`, and `RevPAR` are hidden (columns preserved).
4. **Guest Address (`R1`):** Nullable in DB (old rows show `"-"`), required single-line ≤200 chars for new check-ins (completed in `M1`).
5. **One Price per Room Type (`R3`):** `RoomTypeTariff` (`UNIQUE (roomTypeId, berlakuSejak)`, initial rows back-dated `2000-01-01` WIB, selected by check-in date) is the single source of truth; `RatePlan` kept untouched.
6. **Early Check-In Is NOT Charged (`R4`, `R6`):** `earlyCheckInFeePerHour` setting defaults to `0` (`OFF`); dawn arrivals (`04:00–07:15` WIB) pay the base nightly rate.
7. **Multi-Room Visits (`Kunjungan`) & Integer `"Buku Tamu No."` (`R5`, Rulings `Q1`, `A1`, `A5`):**
   - `Reservation` in the existing schema is 1-room (`roomId`) with 1 `Folio` (`Folio.reservationId @unique`). To support multi-room visits (e.g. Excel row `"15.17"`, Rp 160.000, one guest-book number and one primary receipt), an additive `"Kunjungan"` visit table (`id`, `guestId`, `nomorBukuTamu INTEGER`, `bukuTamuPeriode TEXT`) is linked via nullable `Reservation.kunjunganId` (old rows with `NULL` display `"-"`).
   - `nomorBukuTamu` is stored as **`INTEGER`** + `bukuTamuPeriode` (`TEXT`) on `"Kunjungan"` and formatted at display time (`formatBukuTamuDisplay`: plain `"1"`, `"2"`, `"3"` by default; configurable `bukuTamuPrefix` `""` and `bukuTamuZeroPad` `0`).
   - Auto-assigned at check-in from the generic row-locked `SequenceCounter` table (`counterKey = 'BUKU_TAMU'`, `periodKey = '2026' | '202611' | 'ALL'`) so future non-staying visitors can share the sequence without schema rework (non-staying visitors NOT built now).
   - **`bukuTamuStartingNumber` Rule (`A5`):** `Property.bukuTamuStartingNumber` (default `1`) applies **ONLY when the `SequenceCounter` row for that `(counterKey, periodKey)` is first created** (`INSERT` initial value). Once a counter row exists for the period, auto-assignment strictly increments `"lastValue" + 1` and ignores later edits to `bukuTamuStartingNumber`.
   - Manual integer override is allowed to match the physical book: enforced by partial unique index `ON "Kunjungan"(COALESCE("bukuTamuPeriode", 'ALL'), "nomorBukuTamu") WHERE "nomorBukuTamu" IS NOT NULL`, server-side duplicate check, monotonic counter floor advance (never reuse a number), and an `AuditLog` entry on override.
8. **Invoices: `UTAMA` per Visit & `TAMBAHAN` per `paymentId` (`R5`, `R6`, Rulings `A1`, `A2`):**
   - `Folio` stays `OPEN` until check-out. Initial stay payment is recorded at check-in and issues `Invoice.jenis = 'UTAMA'` linked to `Kunjungan` (`kunjunganId`), governed by partial unique indexes `ON "Invoice"("kunjunganId") WHERE "status" = 'ISSUED' AND "jenis" = 'UTAMA'` and `ON "Invoice"("reservationId") WHERE "status" = 'ISSUED' AND "jenis" = 'UTAMA' AND "reservationId" IS NOT NULL` (at most **one** active `UTAMA` receipt per visit and per reservation).
   - Post-check-in supplementary charges (e.g. stay extension AND/OR late check-out `10%` fee) each record their own `Payment` and issue `Invoice.jenis = 'TAMBAHAN'` linked via `Invoice.paymentId -> Payment.id` (`CHECK ("jenis" = 'UTAMA' OR "paymentId" IS NOT NULL)`), governed by partial unique index `ON "Invoice"("paymentId") WHERE "status" = 'ISSUED' AND "jenis" = 'TAMBAHAN'`. Multiple `TAMBAHAN` receipts on the same stay/visit are supported cleanly without voiding `UTAMA`.
   - At check-out, if late check-out applies:
     - **CHARGE:** Creates `FolioCharge` + `Payment` + `TAMBAHAN` receipt.
     - **WAIVE (`C2`):** Records required reason + `AuditLog` (`aksi = 'WAIVE'`) + `Reservation.lateCheckOutWaived*` fields. **Every API response must strip all `Reservation.lateCheckOutWaived*` fields at field level whenever `"Kunci Keuangan"` is not unlocked**, and this must be verified in the automated permission matrix.
9. **PostgreSQL `TEXT` Columns vs. `ENUM`s (`A3`):**
   - Existing schema and M2 migration use **zero** PostgreSQL `ENUM` types (`Payment.metode`, `AuditLog.aksi`, `FolioCharge.kategori`, `User.role`, `Reservation.status`, `Invoice.jenis`, `Invoice.status`, etc. are all `TEXT`, with `CHECK` constraints on new M2 columns). Adding values (`REDDOORZ`, `UNLOCK`, `FAIL`, `EXPIRE`, `WAIVE`, `PENYESUAIAN`) requires no `ALTER TYPE ADD VALUE` and runs atomically inside `BEGIN ... COMMIT`.
10. **P0 Security Hotfix (`M0`, Rulings `B1–B3`) — Completed in Standalone Commit Before `M2`:**
    - **Zero DB Migration (`B1`):** Forced first-login password change requires no `mustChangePassword` DB column and stores **no plaintext default password** in code; `src/lib/auth.ts` compares the login password against a one-way bcrypt cost-12 hash digest of the legacy seeded password, sets `mustChangePassword: true` in the signed JWT when matched, blocks all other pages/APIs (`403 PASSWORD_CHANGE_REQUIRED`), and issues a clean JWT once changed at `/ganti-password` (`/api/auth/change-password`). Demo quick-fill buttons on `/login` are removed.
    - **Fail-Closed `NEXTAUTH_SECRET` (`B2`):** `NEXTAUTH_SECRET` is the sole JWT secret env var (`'hotel-management-secret'` fallback removed in `src/lib/auth.ts` and `src/middleware.ts`; throws/fails closed if unset or blank). Server operator must set a strong random `NEXTAUTH_SECRET` before deploying `M0` (invalidating all prior sessions).
    - **Server/API `User.aktif` DB Check (`B3`):** Edge `src/middleware.ts` performs stateless Web Crypto JWT verification only (no Prisma in Edge runtime), while `getCurrentUser()` / `authorizeApi()` queries `User.aktif` in PostgreSQL on every authenticated server/API request so deactivated users immediately receive `401` on their next request.
11. **Single Operational Role & `"Kunci Keuangan"` Lifecycle (`R8`, Rulings `C1–C2`):**
    - Single combined operational role (`can(user, permission, unlockState)` maps all existing `User.role` values to it; new accounts default to it).
    - `"Kunci Keuangan"` hash & rate-limit state live in singleton `FinancialSecurityConfig`; server-validated 15-minute unlock tokens live in `FinancialUnlockSession` (`AuditLog` entries: `UNLOCK`, `FAIL`, `EXPIRE`, `CHANGE_KEY`).
    - **Session Revocation (`C1`):** Active `FinancialUnlockSession` rows are immediately revoked (`revokedAt = now()`) when: (1) `"Kunci Keuangan"` is changed or reset, (2) the user is deactivated (`User.aktif = false`), or (3) the user logs out (`/api/auth/logout`).
    - **Global Lockout Scope (`C1`):** Brute-force rate-limiting and temporary lockout (`failedAttempts`, `lockedUntil` on singleton `FinancialSecurityConfig`) are **global** across the property's shared `"Kunci Keuangan"` (intentional for a single-desk 21-room hotel so attackers cannot rotate across staff accounts to brute-force the shared key).

---

## 2. Migration & Operational Safety Rules (`A6`)

1. **No Earlier M2 Draft Applied:** Zero M2 migrations or data scripts have ever been executed against any database (local or remote/Supabase).
2. **Non-Idempotent Migration:** `prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql` is **NOT idempotent** (`CREATE TABLE`, `ADD COLUMN`, `ADD CONSTRAINT`, `CREATE INDEX` without `IF NOT EXISTS` on constraints/tables). **Do NOT run `migration.sql` twice** against the same database.
3. **Rollback Data-Loss Warning:** Running `prisma/migrations/20261129000000_hotel_dinar_m2/rollback.sql` **drops `"Kunjungan"` (permanently deleting all filled `nomorBukuTamu` and `bukuTamuPeriode` values!)**, `"Invoice"`, `"SequenceCounter"`, `"RoomTypeTariff"`, `"FinancialUnlockSession"`, `"FinancialSecurityConfig"`, and the additive columns on `"Reservation"` and `"Property"`. Always back up before running `rollback.sql`.
4. **Order of Applying Migrations & Data Scripts Relative to Code Releases:**
   - **Step 1 — Server Secret + Release `M0` & `M1` Code (Before any DB migration):** Configure a strong random `NEXTAUTH_SECRET` on the server (invalidates old sessions), then deploy `M0` + `M1` application code. Neither `M0` nor `M1` touches M2 columns/tables (`User` queries use explicit column `select`).
   - **Step 2 — Restored-Backup Verification (`M2` Gate):** Restore a copy of the production backup to an isolated test DB; run `migration.sql`, `data-01..05.up.sql`, and read-only `scripts/reconcile-rooms-dry-run.ts`; verify `data-05..01.down.sql` and `rollback.sql` on that disposable copy.
   - **Step 3 — Production Additive DDL & Pre-Code Seed Data (Safe while `M0`/`M1` code is live):**
     1. Take a fresh production PostgreSQL backup.
     2. Run `migration.sql` **once**.
     3. Run `data-03-initial-room-type-tariffs.up.sql` (populates `RoomTypeTariff` rows back-dated `2000-01-01` WIB) and `data-04-early-checkin-zero.up.sql` (`earlyCheckInFeePerHour = 0`). Running `M0`/`M1` code does not read these yet, so live traffic is unaffected.
   - **Step 4 — Initialize `"Kunci Keuangan"` & Release `M2A` Code:** Run `scripts/set-kunci-keuangan.ts` once to set the initial `"Kunci Keuangan"` hash in `FinancialSecurityConfig`, then deploy `M2A`.
   - **Step 5 — Cut-Over Config Data Scripts & Release `M3`–`M5` Code Together:** During the `M3`–`M5` release window, apply live-rule scripts `data-01-property-checkin-1300.up.sql` (`jamCheckIn -> '13:00'`), `data-02-taxconfig-zero.up.sql` (`0%` `TaxConfig`), and `data-05-property-cutoff-0000.up.sql` (`cutOffHariBisnis -> '00:00'`), then immediately deploy `M3`–`M5` code so pricing, `BUKTI PEMBAYARAN`, and WIB daily cash cut-off switch together. *(To roll back: revert application code to `M0`/`M1` first, then run `data-05..01.down.sql`, then `rollback.sql` if schema rollback is required).*

---

## 3. Superseded Items (With Date & Reason)

| Date | Superseded Item | Replaced By | Reason |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **Brief v1/v2 `R2` Room Mapping** (`01–10` Ekonomi, `11/12A/12/14–17` Standar, `18–21` VIP). | **Corrected 21-room mapping:** `VIP` `01–10`; `Standar` `18–21`; `Ekonomi` `11, 12A, 12, 14–17` (no `13`). DRY RUN ONLY. | Cross-checked paper receipt against 4 Excel rows (room `6` = `180.000`; `11` & `12A` = `80.000`; `"15.17"` = `160.000`). |
| 2026-11-29 | **Brief v1/v2 `R4` Early Check-In Fee** (`Rp 10.000`/started hour, `DEFAULT 10000`). | `earlyCheckInFeePerHour DEFAULT 0` (`OFF`) + `data-04`; dawn arrivals (`04:00–07:15` WIB) pay base rate (`Ekonomi, 2 guests, in 11:30 = 80.000`). | Client confirmed early check-in is not charged. |
| 2026-11-29 | **Brief v2 `M2A` (`STAF`/`PEMILIK` + owner password step-up)** & storing `"Kunci Keuangan"` columns on `Property`. | Single operational role + separate `"Kunci Keuangan"` in singleton `FinancialSecurityConfig` + `FinancialUnlockSession` (revoked on key change, user deactivation, or logout; global lockout). | One staff role handles front desk + finance; server-validated singleton/session tables keep security state separate from `Property` profile. |
| 2026-11-29 | **Earlier M2 draft storing `nomorBukuTamu TEXT` on `Reservation` and `UNIQUE (reservationId, jenis)` on `Invoice`.** | Additive `Kunjungan` visit table (`nomorBukuTamu INTEGER`, `bukuTamuPeriode TEXT`), `Reservation.kunjunganId`, `Invoice.kunjunganId` (`UTAMA` unique per visit & reservation), and nullable `Invoice.paymentId` (`TAMBAHAN` unique per `paymentId`). | `Reservation` is per room (`"15.17"` = 2 reservations sharing 1 visit, 1 `Buku Tamu No.`, and 1 `UTAMA` receipt), and a stay can have multiple `TAMBAHAN` receipts (stay extension + late check-out). |
| 2026-11-29 | **Earlier M2 counter floor using `GREATEST(lastValue + 1, startingNumber)` on every increment.** | `bukuTamuStartingNumber` used **only** when the `SequenceCounter` row for a period is first inserted (`ON CONFLICT DO UPDATE SET lastValue = lastValue + 1`). | Prevents accidental jumps if `bukuTamuStartingNumber` is edited after the period counter is already active (`A5`). |
| 2026-11-29 | **UTC Day Boundaries (`00:00Z–23:59Z`) & `cutOffHariBisnis = '06:00'` default.** | WIB (`Asia/Jakarta`) business-day boundaries respecting `Property.cutOffHariBisnis` (default `'00:00'` WIB + `data-05`) in `M5.1`. | `00:00Z–23:59Z` equals `07:00–06:59` WIB, misclassifying `04:00` and `05:00` WIB dawn payments onto the previous calendar day. |
| 2026-11-29 | **Phase 1 Accrual Profit (`labaOperasional`), USALI, `ADR`, `RevPAR`, and full-PMS calendars/OTA screens.** | Cash-basis `labaKas` + locked Monthly Cash Report; out-of-scope PMS views hidden (columns/tables preserved). | Matches client's Excel cash-book workflow. |
| 2026-11-29 | **Brief v1 Redundant `Reservation` Columns** (`jumlahTamu`, `checkInAt`, `checkOutAt`, `metodePembayaran`, `penyesuaianManual`, `catatanPenyesuaian`, `rateSnapshotJson`). | Only additive `kunjunganId` and `lateCheckOutWaived*` on `Reservation`; guest count, timestamps, payments, `PENYESUAIAN` charges, and `snapshotJson` reuse existing structures. | Avoids duplicate sources of truth. |

---

## 4. Out-of-Scope PMS Surfaces to HIDE (Never Delete)

1. **Reservation Calendar / 7-Day Tape Chart** (`viewMode = 'tape'` in `src/app/(dashboard)/reservasi/page.tsx`).
2. **Seasonal Rate Calendar (`RateCalendar`) & Multi-Channel RatePlan UI** in `src/app/(dashboard)/tarif/page.tsx`.
3. **OTA Commission (`komisiOtaPct`, `namaOta`), Extra-Bed, Early Check-In Toggle (when `0`), and `DEPOSIT` / `KARTU_*` / `DIBAYAR_OTA` Payment Options** in new forms (`reservasi/page.tsx`, `folio/page.tsx`).
4. **Accrual Profit (`labaOperasional`), USALI-Lite Statement, `ADR`, and `RevPAR`** across `laporan/page.tsx`, `tutup-hari/page.tsx`, and default landing views.
5. **Demo Quick-Fill Login Buttons (`M0`, removed) & Multi-Role Account Creation Selector (`M2A`)** in `login/page.tsx` and `users/page.tsx`.

---

## 5. Decisions Still UNCONFIRMED by the Client (Settings / Gated)

1. **21-Room Mapping (`R2`):** `VIP` `01–10`, `Standar` `18–21`, `Ekonomi` `11, 12A, 12, 14–17` (no `13`). Held as read-only DRY RUN until confirmed.
2. **`"Buku Tamu No."` Physical Book Format (`R5`):** Stored as `INTEGER` + `bukuTamuPeriode`; default display is plain number (`"1"`, `"2"`), no prefix, no zero-padding, `'YEARLY'` reset, `bukuTamuStartingNumber = 1` (applied only when period counter row is first created).
3. **Payment at Check-In + Supplementary Receipt for Late Check-Out (`R6`):** Default payment + `UTAMA` invoice at check-in (1 per `Kunjungan`), `Folio` kept `OPEN` until check-out, `TAMBAHAN` supplementary receipt per `paymentId` if stay extension or late check-out is charged.
4. **Late Check-Out Grace Minutes & Full-Night Cutoff (`R4`, `R6`):** `lateCheckOutGraceMinutes = 0` (default), `lateCheckOutFullNightAfterHour = null` (`OFF` by default), `lateCheckOutMode = 'FLAT_PCT'` (`10%` once vs. `'HOURLY_PCT'`).
5. **Over-2-Guest Mode, Children Count & Max Guests (`R4`, `R6`):** `over2RateMode = 'REPLACEMENT'`, `childrenCountTowardOver2 = true`, `maxGuestsPerRoom = null`.
6. **Hotel Name Spelling, Phone Area Code & Business-Day Cut-Off (`R6`):** Editable `Property.nama` (`"Hotel Din.Ar"`), `telepon` (area code `0351`), `cutOffHariBisnis` (`'00:00'` WIB default).
7. **Invoice Number Format & Signer (`R5`, `R6`):** `invoiceNumberPrefix = 'BP'`, editable `namaPenandatangan`.
8. **Address Required for All Guests (`R1`):** `requireAddressForAllGuests = false` (required on new check-ins by default).
9. **Write-Only Expense Entry Without `"Kunci Keuangan"` & Key-Gated Admin Screens (`R8`):** Kept in one central access-control config object.
10. **RedDoorz Payout Flow (`R7`):** Unknown; recorded on payment date received (`metode = 'REDDOORZ'`).
11. **Non-Staying Visitors Definition (`R7`):** Unknown; shares generic `SequenceCounter` design when confirmed, **not built now**.
