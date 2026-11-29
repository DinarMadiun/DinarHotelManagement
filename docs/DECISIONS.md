# Architecture & Product Decisions Log (`Hotel Din.Ar`)

Last updated: 2026-11-29

This document records client-confirmed rules, items from the original brief and initial M1–M5 plan that have been superseded, and items that remain unconfirmed by the client (implemented as configurable settings rather than hardcoded assumptions).

---

## 1. Confirmed by the Client (2026-11-29)

1. **Zero Tax / Nett Tariff Prices:** No regional tax (`PBJT`) or service charge applies for now (`0%`). Prices on the client tariff sheet are the final Rupiah amounts paid by the guest. The `10%` late check-out fee is an operational surcharge, not a tax.
2. **Single Payment per Stay, No Deposit, One Active Invoice per Reservation:** Deposit features are out of scope and will not be built. Each stay has one payment and one active (`ISSUED`) invoice per reservation (default assumption: recorded and issued at check-out; see Section 3.1 for edge-case impact).
3. **Strict Financial Confidentiality & Password Security:** Staff (`STAF`) must never see profit, cost, or expense figures anywhere (UI, API payloads, exports, print views, or full `DailyClose` summaries). Access to financial sections requires `PEMILIK` role plus step-up password re-entry.

---

## 2. Superseded Items from Original Brief & Initial Plan

| Date | Original Brief / Initial Plan Item | Superseded By | Reason |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **R7 / Initial M2 SQL:** Add `jumlahTamu`, `checkInAt`, `checkOutAt`, `metodePembayaran`, `penyesuaianManual`, `catatanPenyesuaian`, and `rateSnapshotJson` columns to `Reservation`. | Zero new columns on `Reservation`. Derive guest count from `jumlahDewasa + jumlahAnak`; use existing `TIMESTAMP(3)` columns (`actualCheckIn`, `actualCheckOut`, `tanggalCheckIn`, `tanggalCheckOut`); keep payment method on `Payment.metode`; store manual adjustments as voidable, audit-logged `FolioCharge` rows (`kategori = 'PENYESUAIAN'`, reason required); store immutable rate/receipt snapshots in `Invoice.snapshotJson`. | Eliminates duplicate sources of truth and avoids redundant nullable columns on `Reservation`. |
| 2026-11-29 | **Initial M2 SQL:** Plain `UNIQUE` constraints on `Invoice.reservationId` and `Invoice.folioId`, no void/replacement lifecycle on `Invoice`, and nullable `createdById` without FK. | Add `status` (`'ISSUED' \| 'VOID'`), `voidReason`, `voidedAt`, `voidedById` (FK -> `User.id`), `replacesInvoiceId` (self-FK -> `Invoice.id`), `createdById` (FK -> `User.id`), and PostgreSQL partial unique indexes `ON "Invoice"("reservationId") WHERE "status" = 'ISSUED'` and `ON "Invoice"("folioId") WHERE "status" = 'ISSUED'`. | Allows correcting/replacing a voided invoice for a stay while enforcing at most one `ISSUED` invoice per reservation/folio and permanently preserving voided invoice numbers. |
| 2026-11-29 | **R5 / Initial M2 Plan:** Sequential invoice numbering without a dedicated row-locked counter table. | Transactional `InvoiceCounter` table updated via atomic `INSERT ... ON CONFLICT ("periodeUrutan") DO UPDATE SET "lastNomorUrut" = "InvoiceCounter"."lastNomorUrut" + 1 RETURNING "lastNomorUrut"` inside the invoice-issuance transaction; reprints keep the same number marked `SALINAN`. | Guarantees zero duplicate numbers under concurrent staff issuance, zero sequence gaps when a transaction rolls back, and zero reuse of voided numbers. |
| 2026-11-29 | **R3 / Initial M2 SQL:** `RoomTypeTariff` without a composite `(roomTypeId, berlakuSejak)` unique constraint and ambiguous coexistence with `RatePlan`. | `RoomTypeTariff` with `UNIQUE ("roomTypeId", "berlakuSejak")` is the single source of truth for stay pricing (selected by check-in timestamp; initial Din.Ar tariffs back-dated to `2000-01-01`). `RatePlan` and `RateCalendar` are retained untouched in the database for backward compatibility. | Prevents ambiguous duplicate tariffs at the same effective timestamp while respecting the no-drop rule on `RatePlan`. |
| 2026-11-29 | **R2 / Initial M2 Plan:** Automatic `upsert` of the 21 rooms and 3 room types during M2 seeding/reconciliation. | Strictly read-only **DRY RUN** reconciliation script (`scripts/reconcile-rooms-dry-run.ts`) reporting `matches`, `missing`, `extras`, and `roomsWithReservations`. | The 21-room list is still unconfirmed by the client; no room rows may be inserted, updated, or deleted before explicit approval. |
| 2026-11-29 | **Phase 1 Seed / Tax Behavior:** Default `10%` `PBJT` + `10%` service charge (`EXCLUSIVE`, `+21%`) applied to reservations and charges; `Property.jamCheckIn` defaulted to `'14:00'`. | Separate, un-executed data scripts with paired rollbacks: (a) `Property.jamCheckIn` `'14:00' -> '13:00'`; (b) deactivate prior `TaxConfig` row and insert a new active row with `pajakDaerahPct = 0` and `serviceChargePct = 0` (preserving `modeHarga`), leaving historical reservations, folios, and charges untouched. | Aligns operational defaults with the client's tariff sheet (`13:00` check-in, `0%` tax) while keeping data mutations reversible and separate from schema DDL. |
| 2026-11-29 | **Phase 1 Folio & Roles (`PRD` / existing app):** Multi-payment + `DEPOSIT` option on `Folio`; 4-role permission map (`OWNER`, `MANAJER`, `RESEPSIONIS`, `ADMIN_KEUANGAN`) where `RESEPSIONIS` could view `/pengeluaran` (`pengeluaran.read`) and no step-up auth existed. | Add Milestone **M2A** before any invoice UI: keep `User.role` column/values, map all roles in one central `can(user, permission)` function to `STAF` (default for new users; limited `DailyClose`, zero cost/profit/expense access) or `PEMILIK` (full access + 15-minute own-password step-up for financial sections), deactivate users via `aktif = false` with immediate session invalidation, and force change of seeded/default passwords on first login. | Enforces client requirement #3 (staff must never see costs or profits; password security & step-up required) on the server across all routes, APIs, exports, and print views. |

---

## 3. Decisions Still UNCONFIRMED by the Client

Each item below remains unconfirmed by Hotel Din.Ar and is kept configurable (via `Property` settings or central config) with the stated default:

1. **Payment & Invoice Timing (Check-Out vs. Check-In):**
   - *Default assumption:* Payment is recorded once at check-out and the `BUKTI PEMBAYARAN` invoice is issued then.
   - *Where this breaks if reality differs:*
     - **Upfront walk-in payment:** Budget Indonesian hotels frequently collect full payment at **check-in** and hand over the paper receipt immediately. Restricting payment/invoice issuance strictly to `CHECKED_OUT` would block receptionists from issuing a receipt at check-in.
     - **Post-payment stay changes:** Conversely, if payment + invoice happen at check-in and the guest later checks out after `12:00` WIB (triggering the `10%` late check-out fee) or extends a night, a second payment is needed (conflicting with "one payment per stay") and the initial invoice must be `VOID`-ed and re-issued via `replacesInvoiceId`.
     - **Daily cash drawer (`uangMasuk`):** Recording payment at check-out shifts multi-night walk-in cash from the check-in day's `DailyClose.uangMasuk` to the check-out day.
2. **21-Room Inventory List (`R2`):** Ekonomi `01–10`; Standar `11, 12A, 12, 14, 15, 16, 17` (no `13`); VIP `18–21`. Held behind a read-only dry-run report until confirmed.
3. **Over-2-Guest Rate Mode:** Default `over2RateMode = 'REPLACEMENT'` (total nightly rate becomes `220000` / `150000` / `110000`); alternative `'SURCHARGE'`.
4. **Whether Children Count Toward the Over-2-Guest Rule:** Default `childrenCountTowardOver2 = true` (`guestCount = jumlahDewasa + jumlahAnak`; if `false`, `guestCount = jumlahDewasa`).
5. **Early Check-In Surcharge Rule:** Default `earlyCheckInFeePerHour = 10000` per started hour before `jamCheckIn` (`13:00` WIB), rounded up (`Math.ceil`), no cap.
6. **Late Check-Out Surcharge Rule:** Default `lateCheckOutMode = 'FLAT_PCT'` and `lateCheckOutPct = 10` (`10%` of that night's applicable rate charged once, no grace period); alternative `'HOURLY_PCT'` (`10%` per started hour).
7. **Guest Address Required for All Guests vs. Check-In Only:** Default `requireAddressForAllGuests = false` (required at check-in per `R1`; optional on pre-check-in guest profiles unless toggled `true`).
8. **Invoice Number Format & Signer Name:** Default prefix `invoiceNumberPrefix = 'BP'` (`BP/YYYYMM/0001`) and editable `namaPenandatangan` on `Property`.
9. **Hotel Name Spelling & Phone Area Code:** Editable `Property.nama` (e.g., `Hotel Din.Ar`) and `Property.telepon` (e.g., Madiun `0351-...`).
10. **Who Records Operational Expenses:** Default restricted to `PEMILIK` in M2A central access config (since `STAF` must not see costs), kept in one central permission config if the client later delegates blind expense entry.
