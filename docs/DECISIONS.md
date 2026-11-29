# Architecture & Product Decisions Log (`Hotel Din.Ar` — Brief v3)

Last updated: 2026-11-29

This document records all client-confirmed rules from **Brief v3**, every item from earlier briefs/plans/commits that was superseded (with date and reason), out-of-scope PMS surfaces that are **hidden (never deleted)**, and decisions that remain **UNCONFIRMED** by the client (kept as configurable settings or gated behind confirmation).

---

## 1. Confirmed by the Client (Brief v3 — 2026-11-29)

1. **Zero Tax (`0%`):** Tariff-sheet prices are the final Rupiah amounts paid. The `10%` late check-out fee is a surcharge, not a tax. No tax lines are rendered when tax and service charge are both `0%`.
2. **One Payment per Stay, No Deposit:** Deposit features are out of scope and will not be built.
3. **Cash-Basis Daily Result Only (`labaKas`):** `labaKas = uangMasuk - pengeluaran` on the business date of payment/expense, tracked per payment method (`TUNAI`, `TRANSFER`, `REDDOORZ`). Accrual/operating profit (`labaOperasional`), `ADR`, and `RevPAR` are not built/shown.
4. **Guest Address (`R1`):** Guest register requires an `"Alamat"` field (already implemented in M1; nullable for old rows showing `"-"`, required single-line ≤200 chars for new check-ins). Guest register scope covers staying and non-staying visitors (non-staying visitor definition still unconfirmed; not built yet).
5. **One Price per Room Type (`R3`):** Tariffs live at `RoomType` level (`VIP`, `Standar`, `Ekonomi`) with `berlakuSejak` effective dates (`RoomTypeTariff` is the single source of truth; `RatePlan` kept untouched).
6. **Password-Protected Financial Section (`R8` — `"Kunci Keuangan"`):** One combined operational user role (front desk + finance; one login per staff member for audit), with all financial lists/totals/reports and sensitive admin settings locked behind a separate salted-hash secret (`"Kunci Keuangan"`, 15-minute server-side unlock, rate-limited with temporary lockout, initialized via admin script with no default).
7. **Early Check-In Is NOT Charged (`R4`, `R6`):** `earlyCheckInFeePerHour` remains an editable setting on `Property` but defaults to `0` (`OFF`); dawn arrivals (`04:00–07:15` WIB) pay the standard nightly rate with zero early check-in surcharge.

---

## 2. Superseded Items (Original Brief, Brief v2, and Earlier Commits)

| Date | Superseded Item | Replaced By (Brief v3) | Reason |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **Brief v1/v2 `R2` Room Mapping** (`01–10` Ekonomi, `11/12A/12/14–17` Standar, `18–21` VIP; in `src/lib/room-reconciliation.ts` commit `a7498a2`). | **Corrected 21-room mapping:** `VIP` = `01–10`; `Standar` = `18–21`; `Ekonomi` = `11, 12A, 12, 14, 15, 16, 17` (no room `13`). Still DRY RUN ONLY until owner confirms. | Cross-checked paper receipt against 4 client Excel rows: room `6` paid `Rp 180.000` (VIP); rooms `11` & `12A` paid `Rp 80.000` (Ekonomi); `"15.17"` paid `Rp 160.000` (2 × Ekonomi). |
| 2026-11-29 | **Brief v1/v2 `R4` Early Check-In Fee** (`Rp 10.000`/started hour before `13:00` WIB; `Property.earlyCheckInFeePerHour DEFAULT 10000` in `migration.sql` commit `a7498a2`; expected `Ekonomi, 2 guests, in 11:30 = 100.000`). | `earlyCheckInFeePerHour` setting defaults to **`0` (OFF)** (`DEFAULT 0` + data script `(c)`); dawn arrivals (`04:00–07:15` WIB) pay base rate; expected `Ekonomi, 2 guests, in 11:30 = 80.000`. | Client confirmed early check-in is not charged. |
| 2026-11-29 | **Brief v2 `M2A` Access Model** (`STAF` vs. `PEMILIK` two-role split + step-up using `PEMILIK`'s own account password; in `DECISIONS.md` commit `cf0d8e9`). | **Single combined operational role** (all `User.role` values mapped in one central `can(user, permission)`; new users default to it) + separate salted-hash **`"Kunci Keuangan"`** secret (no default; set via admin script; 15-min server-side unlock; rate-limited with lockout; logged in `AuditLog`). | Matches actual hotel operation where one person handles both front desk and finance, while financial totals/reports/settings require a separate owner-controlled key. |
| 2026-11-29 | **Brief v2 Payment & Invoice Timing** (default payment recorded at **check-out** and invoice issued at check-out). | Default payment recorded at **CHECK-IN** and `"BUKTI PEMBAYARAN"` issued at check-in (UNCONFIRMED); any subsequent late check-out surcharge becomes an additional `FolioCharge` + additional `Payment` (see Section 4.1 for design tensions). | Client's Excel book records payment dates on the check-in date. |
| 2026-11-29 | **Phase 1 App Profit & KPIs** (`labaOperasional` accrual profit, USALI departmental statement, `ADR`, `RevPAR`, and full-PMS Tape Chart / `RateCalendar` / OTA commission screens). | Cash-basis `labaKas = uangMasuk - pengeluaran` on payment/expense date + locked Monthly Cash Report; out-of-scope PMS views and accrual KPIs are **hidden** (DB columns and code kept intact). | Client needs a focused cash-book replacement (guest register, stay pricing/receipt, expenses, daily cash, monthly report), not a full accrual PMS. |
| 2026-11-29 | **Brief v1 `R7` Duplicate `Reservation` Columns** (`jumlahTamu`, `checkInAt`, `checkOutAt`, `metodePembayaran`, `penyesuaianManual`, `catatanPenyesuaian`, `rateSnapshotJson`). | Zero redundant columns on `Reservation`: use `jumlahDewasa + jumlahAnak`, existing `TIMESTAMP(3)` columns, `Payment.metode`, voidable `FolioCharge` (`PENYESUAIAN` + reason), and `Invoice.snapshotJson`. | Avoids duplicate sources of truth. |
| 2026-11-29 | **Brief v1 `R5` Invoice Schema & Receipt Fields** (plain `UNIQUE` on `reservationId`/`folioId`, unvoidable `Invoice`, missing `"Buku Tamu No."`). | `Invoice` with `ISSUED\|VOID`, void metadata, partial unique indexes `WHERE status = 'ISSUED'`, locked `InvoiceCounter` row, and proposed additive `"Buku Tamu No."` field (`R5`). | Supports void/re-issue without reusing numbers and matches the physical paper receipt fields. |

---

## 3. Out-of-Scope PMS Surfaces to HIDE (Never Delete)

Per `CONTEXT` and `HARD RULES`, all underlying database tables, columns, and code remain intact, while the following UI surfaces/widgets are hidden:

1. **Reservation Calendar / 7-Day Tape Chart** (`viewMode = 'tape'` toggle and grid in `src/app/(dashboard)/reservasi/page.tsx`).
2. **Seasonal Rate Calendar & Channel Rate-Plan UI** (`RateCalendar` seasonal override section and `OTA`/`KORPORAT`/`LONG_STAY` rate-plan forms in `src/app/(dashboard)/tarif/page.tsx`, replaced by room-type tariff history while keeping `RatePlan`/`RateCalendar` tables untouched).
3. **OTA Channel Commission & Deposit/Extra-Bed Clutter** (`komisiOtaPct`/`namaOta` inputs, `Extra Bed` / `Early Check-In` fee toggles in `src/app/(dashboard)/reservasi/page.tsx`; `DEPOSIT` / `KARTU_*` / `DIBAYAR_OTA` options in new payment forms in `src/app/(dashboard)/folio/page.tsx`, keeping `TUNAI`, `TRANSFER`, `REDDOORZ`).
4. **Accrual / Operating Profit (`labaOperasional`), USALI-Lite Statement, `ADR`, and `RevPAR`** (hidden from `src/app/(dashboard)/laporan/page.tsx`, `src/app/(dashboard)/tutup-hari/page.tsx`, and default landing dashboard; existing `DailyClose` columns preserved).
5. **Multi-Role Demo Quick-Fill & Role Split Selector** (hardcoded `admin123` demo buttons on `src/app/login/page.tsx` and 4-role selector when creating accounts in `src/app/(dashboard)/users/page.tsx`).

---

## 4. Decisions Still UNCONFIRMED by the Client (Settings / Gated)

1. **Payment & Invoice at Check-In + Late Check-Out Surcharge (`R6`):**
   - *Default:* Payment recorded at check-in; `"BUKTI PEMBAYARAN"` issued at check-in.
   - *Design tensions when late check-out occurs afterwards:* (a) conflicts with Confirmed #2 ("one payment per stay") because a second payment row is needed for the `10%` late check-out fee; (b) the already-issued `"BUKTI PEMBAYARAN"` has a frozen `snapshotJson` from check-in (planned `12:00` check-out and base total), so reflecting the late check-out fee on an official receipt requires either `VOID`-ing the check-in invoice and issuing a replacement (`replacesInvoiceId`) covering the full stay + surcharge, or leaving the original check-in receipt as-is without the surcharge; (c) `Folio.status` cannot be locked `CLOSED` at check-in if post-check-in surcharges/payments must still post at check-out.
2. **21-Room Mapping (`R2`):** `VIP` `01–10`, `Standar` `18–21`, `Ekonomi` `11, 12A, 12, 14–17` (no `13`). Held as read-only DRY RUN until owner confirms.
3. **`"Buku Tamu No."` Numbering (`R5`):** Paper receipt prints `"Buku Tamu No."`, which does not exist in `Guest` or `Reservation` today. Proposed as an additive sequential/text field once numbering rule (per check-in vs. per guest profile, annual reset vs. continuous, or manual entry from physical book) is confirmed.
4. **Hotel Name Spelling & Phone Area Code (`R6`):** Receipt prints `"DIN.AR"` and area code `0351` (Madiun); tariff sheet says `"dinar"` and `0651`. Kept editable in `Property` (proposed defaults: `"Hotel Din.Ar"` / `0351`).
5. **Business-Day Cut-Off Hour (`R6`):** Editable `Property.cutOffHariBisnis` (Brief v3 default `00:00`, existing schema default `06:00`).
6. **Over-2-Guest Rate Mode (`R4`):** `over2RateMode = 'REPLACEMENT'` (default) vs. `'SURCHARGE'`.
7. **Children Count Toward Over-2 Rule (`R4`):** `childrenCountTowardOver2 = true` (default).
8. **Max Guests per Room (`R4`, `R6`):** `maxGuestsPerRoom = null` (no default limit).
9. **Late Check-Out Surcharge Mode (`R4`):** `lateCheckOutMode = 'FLAT_PCT'` (`10%` once, no grace; default) vs. `'HOURLY_PCT'` (`10%` per started hour).
10. **Address Required for All Guests (`R1`):** `requireAddressForAllGuests = false` (default = required on new check-ins only).
11. **Invoice Number Format & Signer Name (`R5`, `R6`):** `invoiceNumberPrefix = 'BP'` (`BP/YYYYMM/0001` default) and editable `namaPenandatangan`.
12. **Write-Only Expense / Petty-Cash Entry Without `"Kunci Keuangan"` & Key-Gated Admin Actions (`R8`):** Kept in a single central access-control config object (`allowBlindExpenseWriteWithoutKey = true`; tariff/tax/settings edits, user management, reopen day, audit log, and key change require `"Kunci Keuangan"`).
13. **RedDoorz Payout Flow (`R7`):** Unknown; money is recorded on the date received (`Payment.tanggal` with `metode = 'REDDOORZ'`) without custom payout lag logic.
14. **Non-Staying Visitors Definition (`R7`):** Unknown; proposed as an additive visit-type/visitor log model in the plan, **not built** until confirmed.
