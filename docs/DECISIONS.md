# Architecture & Product Decisions Log (`Hotel Din.Ar` — Brief v3 + Q1 & Additions)

Last updated: 2026-11-29

This document records all client-confirmed rules, partner-approved design decisions (including Q1 `"Buku Tamu No."`, supplementary receipts, server-side `"Kunci Keuangan"` singleton, and `M0` P0 security hotfix), superseded items with date and reason, out-of-scope PMS surfaces that are **hidden (never deleted)**, and decisions that remain **UNCONFIRMED** by the client (kept as configurable settings).

---

## 1. Confirmed by the Client & Partner Rulings (2026-11-29)

1. **Zero Tax (`0%`):** Tariff-sheet prices are final Rupiah amounts paid. Late check-out `10%` is a surcharge, not a tax. No tax lines appear when tax and service charge are both `0%`.
2. **One Payment per Initial Stay, No Deposit:** Deposit features are out of scope and will not be built.
3. **Cash-Basis Daily Result Only (`labaKas`):** `labaKas = uangMasuk - pengeluaran` on the WIB business date (`cutOffHariBisnis`, default `00:00` WIB) of the payment/expense, tracked per payment method (`TUNAI`, `TRANSFER`, `REDDOORZ`). Accrual/operating profit (`labaOperasional`), `ADR`, and `RevPAR` are hidden (columns preserved).
4. **Guest Address (`R1`):** Nullable in DB (old rows show `"-"`), required single-line ≤200 chars for new check-ins (completed in `M1`).
5. **One Price per Room Type (`R3`):** `RoomTypeTariff` (`UNIQUE (roomTypeId, berlakuSejak)`, initial rows back-dated `2000-01-01` WIB, selected by check-in date) is the single source of truth; `RatePlan` kept untouched.
6. **Early Check-In Is NOT Charged (`R4`, `R6`):** `earlyCheckInFeePerHour` setting defaults to `0` (`OFF`); dawn arrivals (`04:00–07:15` WIB) pay the base nightly rate.
7. **`"Buku Tamu No."` (`R5`, Partner Ruling Q1):**
   - Stored on `Reservation` (`nomorBukuTamu TEXT`, `bukuTamuPeriode TEXT`, one number per stay — not per Guest and not per room; nullable for old rows showing `"-"`).
   - Auto-assigned at check-in from a **generic** row-locked `SequenceCounter` table (`counterKey`, `periodKey`, `lastValue`) so non-staying visitors can share the sequence later without schema rework (non-staying visitors NOT built yet).
   - Displays a **plain running number** (`"1"`, `"2"`, `"3"`) by default. Prefix (`""`), zero-padding (`0`), reset period (`'YEARLY'` default, or `'MONTHLY'` / `'NEVER'`), and **starting number** (`1` default, so numbering continues seamlessly from the last number in the physical/Excel book) are configurable settings.
   - Manual override allowed at check-in/edit to match the physical book: enforced by partial unique index `ON "Reservation"("bukuTamuPeriode", "nomorBukuTamu") WHERE "nomorBukuTamu" IS NOT NULL`, server-side duplicate check, monotonic counter advance (never reuse a number), and `AuditLog` entry on override.
8. **Payment at Check-In + Late Check-Out Supplementary Receipt (`R5`, `R6`):**
   - `Folio` stays `OPEN` until check-out. Initial stay payment is recorded at check-in and issues primary invoice `Invoice.jenis = 'UTAMA'`.
   - At check-out, if late check-out applies (after `jamCheckOut` + `lateCheckOutGraceMinutes`), the computed `10%` fee (or full night if after `lateCheckOutFullNightAfterHour`) is shown and staff chooses:
     - **CHARGE:** Creates `FolioCharge` + `Payment #2` (counted on its payment date) + a separate supplementary receipt (`Invoice.jenis = 'TAMBAHAN'`), governed by partial unique index `ON "Invoice"("reservationId", "jenis") WHERE "status" = 'ISSUED'` (no void+replace needed on the check-in receipt).
     - **WAIVE:** Records waiver with required reason + `AuditLog` (and `WaivedCharge` / waiver metadata on `Reservation`), visible **only** inside the `"Kunci Keuangan"`-locked financial section.
9. **Access Control (`R8`) & P0 Hotfix (`M0`):**
   - **`M0` (before `M2`, zero DB schema changes):** Remove demo quick-fill buttons on `/login`, force password change on first login for seeded default accounts, remove hardcoded `JWT_SECRET` fallback (fail closed if unset), and verify `User.aktif` from DB on every authenticated request.
   - **`M2A` (`R8`):** Single combined operational role (`can(user, permission)` maps all existing `User.role` values to it; new accounts default to it) + **`"Kunci Keuangan"`** stored in a dedicated singleton table (`FinancialSecurityConfig`) with server-validated 15-minute unlock sessions (`FinancialUnlockSession`), never a client-only cookie flag, with rate-limiting, temporary lockout, and `AuditLog` entries (`UNLOCK`, `FAIL`, `EXPIRE`).

---

## 2. Superseded Items (With Date & Reason)

| Date | Superseded Item | Replaced By | Reason |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **Brief v1/v2 `R2` Room Mapping** (`01–10` Ekonomi, `11/12A/12/14–17` Standar, `18–21` VIP). | **Corrected 21-room mapping:** `VIP` `01–10`; `Standar` `18–21`; `Ekonomi` `11, 12A, 12, 14–17` (no `13`). DRY RUN ONLY. | Cross-checked paper receipt against 4 Excel rows (room `6` = `180.000`; `11` & `12A` = `80.000`; `"15.17"` = `160.000`). |
| 2026-11-29 | **Brief v1/v2 `R4` Early Check-In Fee** (`Rp 10.000`/started hour, `DEFAULT 10000`). | `earlyCheckInFeePerHour DEFAULT 0` (`OFF`) + data script `(c)`; dawn arrivals (`04:00–07:15` WIB) pay base rate (`Ekonomi, 2 guests, in 11:30 = 80.000`). | Client confirmed early check-in is not charged. |
| 2026-11-29 | **Brief v2 `M2A` (`STAF`/`PEMILIK` + owner password step-up)** & storing `"Kunci Keuangan"` columns on `Property`. | Single operational role + separate `"Kunci Keuangan"` in singleton table `FinancialSecurityConfig` + server-side `FinancialUnlockSession` table. | One staff role handles front desk + finance; server-validated singleton/session tables keep security state separate from `Property` profile and never trust client flags. |
| 2026-11-29 | **Earlier M2 `InvoiceCounter` (invoice-only) & void+replace for late check-out** (`partial UNIQUE (reservationId) WHERE status='ISSUED'`). | Generic `SequenceCounter` (`counterKey`, `periodKey`) shared by invoices & `nomorBukuTamu`; `Invoice.jenis` (`'UTAMA' \| 'TAMBAHAN'`) with partial unique index `ON "Invoice"("reservationId", "jenis") WHERE "status" = 'ISSUED'`. | Supports both invoice & guest-book sequences (and future non-staying visitors) and issues a clean supplementary receipt for post-check-in late check-out fees without voiding the check-in receipt. |
| 2026-11-29 | **UTC Day Boundaries (`00:00Z–23:59Z`) in `daily-metrics.ts`**. | WIB (`Asia/Jakarta`) business-day boundaries respecting `Property.cutOffHariBisnis` (default `'00:00'` WIB) in `M5.1`. | `00:00Z–23:59Z` equals `07:00–06:59` WIB, misclassifying `04:00` and `05:00` WIB dawn payments onto the previous calendar day. |
| 2026-11-29 | **Phase 1 Accrual Profit (`labaOperasional`), USALI, `ADR`, `RevPAR`, and full-PMS calendars/OTA screens.** | Cash-basis `labaKas` + locked Monthly Cash Report; out-of-scope PMS views hidden (columns/tables preserved). | Matches client's Excel cash-book workflow. |
| 2026-11-29 | **Brief v1 Redundant `Reservation` Columns** (`jumlahTamu`, `checkInAt`, `checkOutAt`, `metodePembayaran`, `penyesuaianManual`, `catatanPenyesuaian`, `rateSnapshotJson`). | Only additive `nomorBukuTamu`, `bukuTamuPeriode`, and late-checkout waiver audit fields on `Reservation`; guest count, timestamps, payments, `PENYESUAIAN` charges, and `snapshotJson` reuse existing structures. | Avoids duplicate sources of truth. |

---

## 3. Out-of-Scope PMS Surfaces to HIDE (Never Delete)

1. **Reservation Calendar / 7-Day Tape Chart** (`viewMode = 'tape'` in `src/app/(dashboard)/reservasi/page.tsx`).
2. **Seasonal Rate Calendar (`RateCalendar`) & Multi-Channel RatePlan UI** in `src/app/(dashboard)/tarif/page.tsx`.
3. **OTA Commission (`komisiOtaPct`, `namaOta`), Extra-Bed, Early Check-In Toggle (when `0`), and `DEPOSIT` / `KARTU_*` / `DIBAYAR_OTA` Payment Options** in new forms (`reservasi/page.tsx`, `folio/page.tsx`).
4. **Accrual Profit (`labaOperasional`), USALI-Lite Statement, `ADR`, and `RevPAR`** across `laporan/page.tsx`, `tutup-hari/page.tsx`, and default landing views.
5. **Demo Quick-Fill Login Buttons (`M0`) & Multi-Role Account Creation Selector (`M2A`)** in `login/page.tsx` and `users/page.tsx`.

---

## 4. Decisions Still UNCONFIRMED by the Client (Settings / Gated)

1. **21-Room Mapping (`R2`):** `VIP` `01–10`, `Standar` `18–21`, `Ekonomi` `11, 12A, 12, 14–17` (no `13`). Held as read-only DRY RUN until confirmed.
2. **`"Buku Tamu No."` Physical Book Format (`R5`):** Default plain number (`"1"`, `"2"`), no prefix, no zero-padding, `'YEARLY'` reset, configurable starting number (`1`).
3. **Payment at Check-In + Supplementary Receipt for Late Check-Out (`R6`):** Default payment + `UTAMA` invoice at check-in, `Folio` kept `OPEN` until check-out, `TAMBAHAN` supplementary receipt if late check-out is charged.
4. **Late Check-Out Grace Minutes & Full-Night Cutoff (`R4`, `R6`):** `lateCheckOutGraceMinutes = 0` (default), `lateCheckOutFullNightAfterHour = null` (`OFF` by default), `lateCheckOutMode = 'FLAT_PCT'` (`10%` once vs. `'HOURLY_PCT'`).
5. **Over-2-Guest Mode, Children Count & Max Guests (`R4`, `R6`):** `over2RateMode = 'REPLACEMENT'`, `childrenCountTowardOver2 = true`, `maxGuestsPerRoom = null`.
6. **Hotel Name Spelling, Phone Area Code & Business-Day Cut-Off (`R6`):** Editable `Property.nama` (`"Hotel Din.Ar"`), `telepon` (area code `0351`), `cutOffHariBisnis` (`'00:00'` WIB default).
7. **Invoice Number Format & Signer (`R5`, `R6`):** `invoiceNumberPrefix = 'BP'`, editable `namaPenandatangan`.
8. **Address Required for All Guests (`R1`):** `requireAddressForAllGuests = false` (required on new check-ins by default).
9. **Write-Only Expense Entry Without `"Kunci Keuangan"` & Key-Gated Admin Screens (`R8`):** Kept in one central access-control config object.
10. **RedDoorz Payout Flow (`R7`):** Unknown; recorded on payment date received (`metode = 'REDDOORZ'`).
11. **Non-Staying Visitors Definition (`R7`):** Unknown; shares generic `SequenceCounter` design when confirmed, **not built now**.
