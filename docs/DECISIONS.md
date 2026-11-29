# Architecture & Product Decisions Log (`Hotel Din.Ar` — Brief v3 + Q1, A1–C2 & D1–D7)

Last updated: 2026-11-29

This document records all client-confirmed rules, partner-approved design decisions (`Q1`, `A1–A6`, `B1–B3`, `C1–C2`, `D1–D7`), superseded items with date and reason, operational & migration safety rules, out-of-scope PMS surfaces that are **hidden (never deleted)**, and decisions that remain **UNCONFIRMED** by the client (kept as configurable settings).

---

## 1. Confirmed by the Client & Partner Rulings (2026-11-29)

1. **Zero Tax (`0%`):** Tariff-sheet prices are final Rupiah amounts paid. Late check-out `10%` is a surcharge, not a tax. No tax lines appear when tax and service charge are both `0%`.
2. **One Initial Stay Payment, No Deposit:** Deposit features are out of scope and will not be built.
3. **Cash-Basis Daily Result Only (`labaKas`):** `labaKas = uangMasuk - pengeluaran` on the WIB business date (`Property.cutOffHariBisnis`, **UNCONFIRMED** default `'00:00'` WIB applied at `M5` cut-over via `data-05`) of the payment/expense, tracked per payment method (`TUNAI`, `TRANSFER`, `REDDOORZ`). Accrual/operating profit (`labaOperasional`), `ADR`, and `RevPAR` are hidden (columns preserved).
4. **Guest Address (`R1`):** Nullable in DB (old rows show `"-"`), required single-line ≤200 chars for new check-ins (completed in `M1`).
5. **One Price per Room Type (`R3`):** `RoomTypeTariff` (`UNIQUE (roomTypeId, berlakuSejak)`, initial rows back-dated `2000-01-01` WIB, selected by check-in date) is the single source of truth; `RatePlan` kept untouched.
6. **Early Check-In Is NOT Charged (`R4`, `R6`):** `earlyCheckInFeePerHour` setting defaults to `0` (`OFF`); dawn arrivals (`04:00–07:15` WIB) pay the base nightly rate.
7. **Multi-Room Visits (`Kunjungan`), Folio Payment Allocation & Integer `"Buku Tamu No."` (`R5`, Rulings `Q1`, `A1`, `A5`, `D3`, `D4`):**
   - `Reservation` is 1-room (`roomId`) with 1 `Folio` (`Folio.reservationId @unique`). Multi-room stays (e.g. Excel row `"15.17"`, Rp 160.000) create 1 `Reservation` + 1 `Folio` per room linked to **one** `"Kunjungan"` row (`Reservation.kunjunganId`).
   - **Per-Folio Payment Allocation (`D3`):** A single multi-room payment handover (e.g. `Rp 160.000` `TRANSFER` for rooms `15` and `17`) is allocated across each room's `Folio` (`Rp 80.000` on `fol-15` + `Rp 80.000` on `fol-17` via `allocateVisitPaymentAcrossFolios`), linked by shared `Payment.paymentGroupId`. Every room `Folio` therefore has `totalCharge = 80.000`, `totalPayment = 80.000`, and **`balance = 0`** — neither `Folio` shows a false outstanding/negative balance or blocks check-out or `DailyClose`, while daily cash sums `80.000 + 80.000 = Rp 160.000`.
   - **Legacy Reservations Without `Kunjungan` (`D4`):** Pre-existing `Reservation` rows (`kunjunganId IS NULL`) receive a `Kunjungan` **lazily** inside the DB transaction (`ensurePrismaReservationKunjungan`) at first invoice issuance or check-out, with **`nomorBukuTamu = NULL` and `bukuTamuPeriode = NULL` (none, rendered as `"-"`)** so historical stays never consume or shift `SequenceCounter`.
   - **`nomorBukuTamu` Storage & `bukuTamuStartingNumber` (`A5`):** Stored as `INTEGER` + `bukuTamuPeriode TEXT` on `Kunjungan` (formatted at display time via `formatBukuTamuDisplay`: plain `"1"`, `"2"` by default). `Property.bukuTamuStartingNumber` (default `1`) applies **ONLY when the `SequenceCounter` row for that `(counterKey, periodKey)` is first created** (`INSERT` initial value; subsequent increments always add `+ 1`). Manual integer override checks duplicates via partial unique index, advances the counter floor monotonically, and writes an `AuditLog` entry.
8. **Invoices: `UTAMA` per Visit (`Invoice.folioId` Anchor Rule) & `TAMBAHAN` per `paymentId` (`R5`, `R6`, Rulings `A1`, `A2`, `D3`):**
   - `Folio` stays `OPEN` until check-out. Initial stay payment issues `Invoice.jenis = 'UTAMA'` (`UNIQUE ("kunjunganId") WHERE "status" = 'ISSUED' AND "jenis" = 'UTAMA'` and `UNIQUE ("reservationId") WHERE "status" = 'ISSUED' AND "jenis" = 'UTAMA' AND "reservationId" IS NOT NULL`).
   - **Meaning of `Invoice.folioId` on Multi-Room `UTAMA` (`D3`):** `Invoice.kunjunganId` + `snapshotJson` represent the entire visit (all rooms, e.g. `"15, 17"`, total `Rp 160.000`). `Invoice.folioId` (and `Invoice.reservationId` / `Invoice.paymentId`) points deterministically to the **primary (anchor) room's `Folio`** in the visit (lowest room number in natural sort order, e.g. Room `15`'s `fol-15`). Querying the `UTAMA` receipt from any reservation/folio in the same `Kunjungan` resolves via `kunjunganId` to that single `UTAMA` receipt.
   - Supplementary post-check-in charges (stay extension, late check-out `10%` fee) each record their own `Payment` and issue `Invoice.jenis = 'TAMBAHAN'` linked via required `Invoice.paymentId -> Payment.id` (`UNIQUE ("paymentId") WHERE "status" = 'ISSUED' AND "jenis" = 'TAMBAHAN'`).
   - Late check-out **WAIVE (`C2`)** requires a reason + `AuditLog` (`aksi = 'WAIVE'`) + `Reservation.lateCheckOutWaived*`, which must be **stripped at field level in every API response** when `"Kunci Keuangan"` is locked.
9. **Immutability of Closed `DailyClose` Rows & Calculation-Version Marker (`D6`):**
   - Previously closed `DailyClose` rows (`status = 'CLOSED'`) were computed under legacy `00:00Z–23:59Z` (`07:00–06:59` WIB) rules. **Closed `DailyClose` rows MUST NEVER be recomputed** when `M5.1` WIB bucketing or `cutOffHariBisnis` changes.
   - `DailyClose.calcVersion` (`'LEGACY_UTC_V1'` default on existing rows; `'WIB_CASH_V2'` on new `M5` closes) and `DailyClose.cutOffJam` (snapshot of `cutOffHariBisnis` at close time) mark each row's rule version so monthly reports use frozen snapshots for `CLOSED` days, apply `'WIB_CASH_V2'` live bucketing only to `OPEN` days, and display an explicit transition notice whenever a month contains both `'LEGACY_UTC_V1'` and `'WIB_CASH_V2'` rows rather than silently mixing rules.
10. **Reservation Timestamp Semantics (`D7`):**
    - Today, UI `<input type="date">` sends `"YYYY-MM-DD"`, which `new Date(tanggalCheckIn)` stores as **`YYYY-MM-DDT00:00:00.000Z` (`07:00` WIB)** in `tanggalCheckIn`/`tanggalCheckOut`, whereas `actualCheckIn`/`actualCheckOut` store **real-time UTC instants (`new Date()`)** at walk-in / check-in / check-out. `M3` stay pricing and `"BUKTI PEMBAYARAN"` must evaluate arrival/departure wall-clock hours from `actualCheckIn`/`actualCheckOut` (or explicit WIB date+time inputs), never misinterpreting a date-only `00:00:00.000Z` `tanggalCheckIn` as a `07:00` WIB arrival.
11. **P0 Security Hotfix (`M0`, Rulings `B1–B3`, `D1–D2`):**
    - Fail-closed `NEXTAUTH_SECRET` (`B2`), forced first-login password change via one-way bcrypt digest comparison (`B1`), server/API `User.aktif` DB check (`B3`), demo login buttons removed, and `scripts/secure-seed-accounts.ts` (`D1`, dry-run by default, `--apply` sets `aktif = false` on unused accounts still matching the seed password without printing passwords/hashes).
12. **Single Operational Role & `"Kunci Keuangan"` Lifecycle (`R8`, Rulings `C1–C2`):**
    - `FinancialUnlockSession` revoked on key change/reset, user deactivation, or logout; brute-force lockout on singleton `FinancialSecurityConfig` is **global** across the property (`C1`).

---

## 2. Migration & Operational Safety Rules (`A6`, `D1–D2`, `D5–D6`)

1. **No Earlier M2 Draft Applied & No Auto-Migrate on Deploy (`A6`, `D2`):** Zero M2 drafts were ever run against any DB. Zero `.env*` files are tracked or in git history. `package.json` (`prisma generate && next build --webpack`) and `vercel.json` never run `prisma migrate deploy`.
2. **Non-Idempotent Migration:** `prisma/migrations/20261129000000_hotel_dinar_m2/migration.sql` is **NOT idempotent** — do **not** run it twice.
3. **Rollback Data-Loss & Non-Deletion Rules (`A6`, `D5`):**
   - `rollback.sql` **drops `"Kunjungan"` (permanently deleting all filled `nomorBukuTamu` values)**, `"Invoice"`, `"SequenceCounter"`, `"RoomTypeTariff"`, `"FinancialUnlockSession"`, `"FinancialSecurityConfig"`, and additive columns on `"Reservation"`, `"Payment"`, `"DailyClose"`, and `"Property"`.
   - `data-02-taxconfig-zero.down.sql` **deactivates** (`aktif = false`) `'taxconfig-dinar-zero-20261129'` instead of deleting it (`D5`).
   - `data-03-initial-room-type-tariffs.up.sql` reports matched `RoomType` counts via `RAISE NOTICE` and aborts with `RAISE EXCEPTION` unless **exact 3 active `RoomType` rows** (`1 VIP`, `1 Standar`, `1 Ekonomi` by `lower(btrim(nama))`) match (`D5`).
4. **Order of Applying Operator Steps, Migrations & Data Scripts Relative to Code Releases:**
   - **Step 1 — Pre-M0 Operator Security & Release `M0` + `M1` Code (Zero DB Schema Migration):**
     1. Audit past `"AuditLog"` (`WHERE "aksi" = 'LOGIN'`) on the live DB.
     2. Set a strong random `NEXTAUTH_SECRET` in production/Vercel env (invalidates all existing sessions).
     3. Deploy `M0` + `M1` code, rotate the active admin account password immediately, and run `scripts/secure-seed-accounts.ts` (dry-run first, then `--apply`) to deactivate all unused seeded accounts (`aktif = false`).
   - **Step 2 — Restored-Backup Verification (`M2` Gate):** Restore a copy of the production backup to an isolated test DB; reconcile `RoomType` names if needed (`scripts/reconcile-rooms-dry-run.ts`); test `migration.sql`, `data-01..05.up.sql`, `data-05..01.down.sql`, and `rollback.sql`.
   - **Step 3 — Production Additive DDL & Pre-Code Seed Data (Safe while `M0`/`M1` code is live):**
     1. Take a fresh production PostgreSQL backup.
     2. Run `migration.sql` **once** (existing `DailyClose` rows automatically receive `calcVersion = 'LEGACY_UTC_V1'`).
     3. Run `data-03-initial-room-type-tariffs.up.sql` (requires exact 3 `VIP`/`Standar`/`Ekonomi` `RoomType` rows) and `data-04-early-checkin-zero.up.sql`.
   - **Step 4 — Initialize `"Kunci Keuangan"` & Release `M2A` Code:** Run `scripts/set-kunci-keuangan.ts` once, then deploy `M2A`.
   - **Step 5 — Cut-Over Config Data Scripts & Release `M3`–`M5` Code Together:** Apply behavior-changing scripts `data-01-property-checkin-1300.up.sql`, `data-02-taxconfig-zero.up.sql`, and `data-05-property-cutoff-0000.up.sql` (`cutOffHariBisnis -> '00:00'`, UNCONFIRMED) together with deploying `M3`–`M5` code. Closed `LEGACY_UTC_V1` `DailyClose` rows remain untouched.

---

## 3. Superseded Items (With Date & Reason)

| Date | Superseded Item | Replaced By | Reason |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **Brief v1/v2 `R2` Room Mapping** (`01–10` Ekonomi, `11/12A/12/14–17` Standar, `18–21` VIP). | **Corrected 21-room mapping:** `VIP` `01–10`; `Standar` `18–21`; `Ekonomi` `11, 12A, 12, 14–17` (no `13`). DRY RUN ONLY. | Cross-checked paper receipt against 4 Excel rows (room `6` = `180.000`; `11` & `12A` = `80.000`; `"15.17"` = `160.000`). |
| 2026-11-29 | **Brief v1/v2 `R4` Early Check-In Fee** (`Rp 10.000`/started hour, `DEFAULT 10000`). | `earlyCheckInFeePerHour DEFAULT 0` (`OFF`) + `data-04`; dawn arrivals (`04:00–07:15` WIB) pay base rate. | Client confirmed early check-in is not charged. |
| 2026-11-29 | **Brief v2 `M2A` (`STAF`/`PEMILIK` + owner password step-up)** & storing `"Kunci Keuangan"` columns on `Property`. | Single operational role + singleton `FinancialSecurityConfig` + `FinancialUnlockSession` (revoked on key change, deactivation, or logout; global lockout). | One staff role handles front desk + finance; server-validated singleton/session tables never trust client flags. |
| 2026-11-29 | **Earlier M2 draft storing `nomorBukuTamu TEXT` on `Reservation` and `UNIQUE (reservationId, jenis)` on `Invoice`.** | `Kunjungan` (`nomorBukuTamu INTEGER`, `bukuTamuPeriode TEXT`), `Reservation.kunjunganId` (lazy `NULL` `nomorBukuTamu` for old rows), per-Folio `Payment.paymentGroupId` allocation, `UTAMA` unique per visit & reservation, `TAMBAHAN` unique per `paymentId`. | Supports 2-room visits (`"15.17"` = `80.000 + 80.000`, zero false Folio balance, 1 `Buku Tamu No.`, 1 `UTAMA` receipt) and multiple `TAMBAHAN` receipts on one stay. |
| 2026-11-29 | **Silent `data-03` `INSERT ... SELECT` & `DELETE` in `data-02.down.sql`.** | `data-03` `DO $$` block with `RAISE NOTICE` + `RAISE EXCEPTION` unless exact 3 `RoomType` rows match; `data-02.down.sql` deactivates (`aktif = false`) instead of `DELETE`. | Prevents silent 0-row tariff seed on un-reconciled room types and preserves FK/audit safety on `TaxConfig` (`D5`). |
| 2026-11-29 | **UTC Day Boundaries (`00:00Z–23:59Z`) & initial scaffold `cutOffHariBisnis = '06:00'`.** | WIB business-day boundaries using `Property.cutOffHariBisnis` (`'00:00'` WIB, UNCONFIRMED, applied at Step 5 via `data-05`) + `DailyClose.calcVersion` (`LEGACY_UTC_V1` vs `WIB_CASH_V2`). | Fixes `04:00–05:00` WIB dawn misbucketing while keeping closed historical `DailyClose` snapshots immutable (`D6`). |
| 2026-11-29 | **Phase 1 Accrual Profit (`labaOperasional`), USALI, `ADR`, `RevPAR`, and full-PMS calendars/OTA screens.** | Cash-basis `labaKas` + locked Monthly Cash Report; out-of-scope PMS views hidden (columns/tables preserved). | Matches client's Excel cash-book workflow. |

---

## 4. Out-of-Scope PMS Surfaces to HIDE (Never Delete)

1. **Reservation Calendar / 7-Day Tape Chart** (`viewMode = 'tape'` in `src/app/(dashboard)/reservasi/page.tsx`).
2. **Seasonal Rate Calendar (`RateCalendar`) & Multi-Channel RatePlan UI** in `src/app/(dashboard)/tarif/page.tsx`.
3. **OTA Commission (`komisiOtaPct`, `namaOta`), Extra-Bed, Early Check-In Toggle (when `0`), and `DEPOSIT` / `KARTU_*` / `DIBAYAR_OTA` Payment Options** in new forms (`reservasi/page.tsx`, `folio/page.tsx`).
4. **Accrual Profit (`labaOperasional`), USALI-Lite Statement, `ADR`, and `RevPAR`** across `laporan/page.tsx`, `tutup-hari/page.tsx`, and default landing views.
5. **Demo Quick-Fill Login Buttons (`M0`, removed) & Multi-Role Account Creation Selector (`M2A`)** in `login/page.tsx` and `users/page.tsx`.

---

## 5. Decisions Still UNCONFIRMED by the Client (Settings / Gated)

1. **Business-Day Cut-Off (`cutOffHariBisnis = '00:00'` WIB — `R6`, `R7`, `D6`):** **UNCONFIRMED.** Previous `'06:00'` came from initial Phase 1 scaffolding (`d21f83c`), while legacy code used `00:00Z–23:59Z` (`07:00–06:59` WIB). Held as configurable `Property.cutOffHariBisnis` (`'00:00'` WIB applied at `M5` cut-over via `data-05`).
2. **21-Room Mapping (`R2`):** `VIP` `01–10`, `Standar` `18–21`, `Ekonomi` `11, 12A, 12, 14–17` (no `13`). Held as read-only DRY RUN until confirmed.
3. **`"Buku Tamu No."` Physical Book Format (`R5`):** Stored as `INTEGER` + `bukuTamuPeriode`; default display is plain number (`"1"`, `"2"`), no prefix, no zero-padding, `'YEARLY'` reset, `bukuTamuStartingNumber = 1` (applied only when period counter row is first created).
4. **Payment at Check-In + Supplementary Receipt for Late Check-Out (`R6`):** Default payment + `UTAMA` invoice at check-in (1 per `Kunjungan`), `Folio` kept `OPEN` until check-out, `TAMBAHAN` supplementary receipt per `paymentId`.
5. **Late Check-Out Grace Minutes & Full-Night Cutoff (`R4`, `R6`):** `lateCheckOutGraceMinutes = 0`, `lateCheckOutFullNightAfterHour = null` (`OFF`), `lateCheckOutMode = 'FLAT_PCT'` (`10%` once vs. `'HOURLY_PCT'`).
6. **Over-2-Guest Mode, Children Count & Max Guests (`R4`, `R6`):** `over2RateMode = 'REPLACEMENT'`, `childrenCountTowardOver2 = true`, `maxGuestsPerRoom = null`.
7. **Hotel Name Spelling & Phone Area Code (`R6`):** Editable `Property.nama` (`"Hotel Din.Ar"`), `telepon` (area code `0351`).
8. **Invoice Number Format & Signer (`R5`, `R6`):** `invoiceNumberPrefix = 'BP'`, editable `namaPenandatangan`.
9. **Address Required for All Guests (`R1`):** `requireAddressForAllGuests = false` (required on new check-ins by default).
10. **Write-Only Expense Entry Without `"Kunci Keuangan"` & Key-Gated Admin Screens (`R8`):** Kept in one central access-control config object.
11. **RedDoorz Payout Flow (`R7`):** Unknown; recorded on payment date received (`metode = 'REDDOORZ'`).
12. **Non-Staying Visitors Definition (`R7`):** Unknown; shares generic `SequenceCounter` design when confirmed, **not built now**.
