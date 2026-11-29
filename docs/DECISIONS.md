# Architecture, Security & Go-Live Decisions Log (`Hotel Din.Ar` — Consolidated Work Order + Final Review)

Last updated: 2026-11-29

This document records the authoritative **Consolidated Work Order** and **M2 Review Rulings (`Items 1–9`)**, client answers, scope trims (`A1–A4`), whole-Rupiah rounding rules (`Item 9`), security & operational rulings (`B1–B6`, `Items 2–7`), the pre-`M5`/`M7` spreadsheet decision gate (`Item 1`), **UNCONFIRMED** client settings, and the mandatory **Go-Live Checklist (`D`)**.

---

## 1. Confirmed Client Context & Core Rulings (2026-11-29)

1. **Production Environment Status:**
   - The current production database holds **DUMMY data only** until go-live; real hotel data enters **only** after `M0–M7` are accepted and every Go-Live Checklist gate (`Section 7`) passes.
   - The GitHub repository (`ErzAaaa/Sistem-Manajemen-Hotel`) **was public** (treat any literal in past commits as public) and **will become private** (re-verify Vercel's GitHub App integration after changing visibility).
   - The application is used **ONLY from the hotel PC**.
   - The legacy Excel guest/payment book **must be importable** (`R9` / `M7`) before go-live, then retained as a read-only archive.
   - Server-side Excel export: **Monthly = Must**, **Daily = Should**.
2. **Whole-Rupiah Money Rounding Rule (`DOUBLE PRECISION`, `Item 9`):**
   - Existing and additive monetary columns use PostgreSQL `DOUBLE PRECISION` (`Float` in Prisma) representing **whole Indonesian Rupiah (`IDR`, 0 decimal places)**.
   - **Boundary Rounding Rule:** Every monetary value MUST be rounded to a safe integer Rupiah (`Math.round(x)`) at **every input boundary**, **every percentage step** (e.g. flat `10%` late fee = `Math.round(roomBase * 10 / 100)`), **every sum/aggregation boundary**, and **before every DB write or equality comparison** so IEEE-754 floating-point drift never accumulates. Multi-folio allocations use `Math.floor` per share and place the exact integer remainder ($P - \sum A_i$) on the deterministic anchor Folio (`0` lost or invented Rupiah, proven with odd amounts such as `Rp 100.001` over two rooms).
3. **Zero Tax (`0%`) & Stay Pricing (`R3`, `R4`, `A2`):**
   - Tariff-sheet prices are final Rupiah amounts paid (`pajakDaerahPct = 0`, `serviceChargePct = 0`).
   - One price per room type in `RoomTypeTariff` (`tarifDasar` ≤2 guests, `tarifLebih2Tamu` >2 guests; `over2RateMode`: `'REPLACEMENT'` default or `'SURCHARGE'`; `childrenCountTowardOver2 = true` default).
   - `earlyCheckInFeePerHour = 0` (`OFF`; dawn arrivals `04:00–07:15` WIB pay the base nightly rate).
   - **Simplified Late Check-Out (`A2`):** Flat `10%` charged **once** (`lateCheckOutPct = 10` after `jamCheckOut = '12:00'` WIB). Alternative `HOURLY_PCT`, `lateCheckOutFullNightAfterHour`, and `lateCheckOutGraceMinutes` are **removed from scope**. At check-out, staff chooses **CHARGE** (`FolioCharge` + `Payment #2`) or **WAIVE** (required reason + `AuditLog` + `Reservation.lateCheckOutWaived*`).
4. **Defer Digital Invoice — Paper Booklet Stays, Add Visit Print View (`A1`, `Item 6`):**
   - **Removed (`A1`):** Digital `Invoice` table, sequential invoice counter, `jenis` (`UTAMA`/`TAMBAHAN`), `void`/`replace`, `SALINAN`, and `invoiceNumberPrefix`.
   - **Kept & Built in `M4`:** `Kunjungan` visit grouping, `BUKU_TAMU` `SequenceCounter` (integer `nomorBukuTamu` + `bukuTamuPeriode`, `bukuTamuStartingNumber` applied **only** when a period's counter row is first created), `visit-folio` allocation, `terbilangRupiah`, and a **Visit Receipt Print View** (hotel header, `Buku Tamu No.`, guest + address, room(s), WIB check-in/out, stay charges + late check-out `FolioCharge` + `Payment #2`, total, `terbilang`, payment method).
   - **Key-Gating on Print-View Late-Fee Lines (`Item 6`):** Late-fee lines (and any `lateCheckOutWaived*` fields) on the Visit Receipt Print View are **hidden when `"Kunci Keuangan"` is locked** and shown only when unlocked (included in the `M2A.4` permission matrix).
5. **Explicit Multi-Room Visit Allocation, Grouped Void & Independent Check-Out (`D3`, `B1`):**
   - Sort room Folios in a `Kunjungan` by `room.nomor` (`id-ID` numeric natural order; index `0` = anchor Folio). Allocate exact target $T_i$ when $P = \sum T_i$, or $A_i = \lfloor P \cdot T_i / T \rfloor$ with remainder on $A_0$ otherwise.
   - Multi-room handover rows share `Payment.paymentGroupId`. Voiding any row in a `paymentGroupId` **voids all sibling rows atomically**, requires non-empty `alasanVoid`, recalculates all affected Folios, and writes `AuditLog`. Each room checks out independently once its own Folio has `balance <= 0`.
   - Legacy `Reservation` rows (`kunjunganId IS NULL`) lazily receive a `Kunjungan` with `nomorBukuTamu = NULL` (`"-"`).
6. **Arrival Datetime & Payment Date Editing (`B4`, `D7`):**
   - Staff may set actual arrival datetime (`actualCheckIn`) and payment datetime (`Payment.tanggal`, default `now()`), **bounded to the open WIB business day** (writes into a `CLOSED` `DailyClose` day rejected), writing `AuditLog` (`dataBefore`/`dataAfter`).
7. **Cash-Basis Daily Result, `"Setoran & Selisih Kas"` & Expense Approval (`R7`, `A3`, `D6`, `Item 3`, `Item 6`):**
   - `labaKas = uangMasuk - pengeluaran` on WIB `cutOffHariBisnis` (`'00:00'` WIB **UNCONFIRMED**, applied at `M5` cut-over via `data-05`). Closed `DailyClose` rows (`calcVersion`: `'LEGACY_UTC_V1'` vs `'WIB_CASH_V2'`) are **never recomputed**.
   - **`"Setoran & Selisih Kas"` (`A3`, `Item 6`):** Stores `kasDiharapkan`, `kasFisikHitung`, `selisihKas`, and `catatanSetoran` on `DailyClose` (`AuditLog` on close); **all four fields are stripped at field level in every API response unless `"Kunci Keuangan"` is unlocked** (included in the `M2A.4` permission matrix).
   - **Expense Approval Decision (`Item 3`):** Recommended & planned for `M2A`/`M5` — **remove the pending-approval gate on new expenses** (`POST /api/pengeluaran` records `statusApproval = 'APPROVED'`, `approvedById = user.id` immediately for the single working role so `>= Rp 1.000.000` cash expenses are never stuck in `PENDING` limbo or omitted from same-day `uangKeluar` / `kasDiharapkan`), while preserving the `statusApproval` column, existing rows, `AuditLog` entry, and keeping `PUT /api/pengeluaran/[id]` behind `"Kunci Keuangan"` so any legacy `PENDING` row can still be resolved without destructive migration.
8. **Single Role, `"Kunci Keuangan"` & Serverless Login Throttling (`R8`, `B3`, `B5`, `Item 5`):**
   - **Single Role (`B5`):** Central mapping in `src/lib/permissions.ts` (`can()` default `DENY`; zero role labels/badges/selectors in UI; `/` -> `/reservasi` with no financial widgets; `git grep` gate).
   - **DB Login Throttling & Safe `LoginAttemptLog` (`B3`, `Item 5`):**
     - `LoginAttemptLog` **never stores an unknown/mistyped username verbatim** (preventing accidental logging of pasted passwords!): PostgreSQL `CHECK` constraint `"LoginAttemptLog_unknown_no_verbatim_check"` enforces `matchedUsername` is stored **only** when `userId IS NOT NULL`, while unknown inputs store `unknownUsernameHash` (SHA-256) + `unknownUsernameLen` only.
     - Client IP is read **only** from platform-trusted headers (`x-vercel-forwarded-for` on Vercel / `cf-connecting-ip` on Cloudflare), **never** from raw client-spoofable `x-forwarded-for`.
     - Progressive delay + temporary lockout per-IP (`ip:<addr>`) and per-username (`user:<username>`) in `LoginThrottle`, paired with developer unlock CLI `scripts/reset-login-throttle.ts`.
     - **Public-Reachability DoS Note:** While the app URL remains publicly reachable on the internet (before Go-Live Gate `v`), any per-username lockout carries a targeted account-lockout DoS risk if an attacker floods a known staff username from multiple IPs; progressive short backoff (e.g. `5s -> 15s -> 60s -> 5m` cap) + `scripts/reset-login-throttle.ts` mitigates impact until Gate `v` restricts network access to the hotel PC.

---

## 2. Cryptographic, `prisma/dev.db` & Repo Hygiene Findings (`B4`, `B6`, `Items 2 & 4`)

1. **Fail-Closed `ENCRYPTION_KEY`, Strength Verdict & Key Rotation (`Item 4`):**
   - [src/lib/crypto.ts](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/src/lib/crypto.ts) now **fails closed (`throws`)** when `ENCRYPTION_KEY` is unset or blank; both `NEXTAUTH_SECRET` and `'hotel-management-secret-key-32ch'` fallbacks have been removed.
   - [scripts/rotate-encryption-key.ts](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/scripts/rotate-encryption-key.ts) (`--apply`, dry-run by default, `CONFIRM_DB_HOST` guard) re-encrypts all non-null `Guest.nomorIdentitas` rows (`OLD_ENCRYPTION_KEY -> NEW_ENCRYPTION_KEY`) atomically inside one DB transaction without printing keys or PII.
   - **Strength Verdict on Current `ENCRYPTION_KEY`:** **WEAK / MISSING — ROTATE NOW (while DB holds dummy data):**
     - `.env` & `.env.local`: **`ENCRYPTION_KEY` is NOT defined** (previously fell back silently to `NEXTAUTH_SECRET`; must be set now that `crypto.ts` fails closed).
     - `.env.vercel`: `36` lowercase/digit/hyphen characters containing English dictionary words (`19` unique chars, ~`143.8` Shannon bits heuristic, human-typed slug rather than CSPRNG bytes). Generate a 256-bit CSPRNG hex key (`64` hex chars via `crypto.randomBytes(32).toString('hex')`) and rotate now before real data.
2. **Read-Only `prisma/dev.db` Audit (`Item 2`):**
   - Inspected via `sqlite3` read-only (`mode=ro`, zero values printed):
     - Matches `prisma/seed.ts` counts on all master tables: `Property: 1`, `TaxConfig: 1`, `User: 4`, `RoomType: 3`, `Room: 11`, `RatePlan: 4`, `ExpenseCategory: 12`.
     - Zero guest/operational rows: `Guest: 0`, `Reservation: 0`, `Folio: 0`, `FolioCharge: 0`, `Payment: 0`, `Expense: 0`, `RecurringExpense: 0`, `PettyCash: 0`, `RateCalendar: 0`.
     - **Rows beyond `seed.ts`:** `AuditLog: 6` and `DailyClose: 1` (created during local dev UI testing on `2026-11-26`, containing zero guest PII).
   - **Proposed Git Cleanup (Do Not Rewrite History):** Run `git rm --cached prisma/dev.db` and add `prisma/*.db` + `prisma/*.db-journal` to `.gitignore` once approved.
3. **Git History Hygiene (`B6`):** Zero `.env*` files or connection strings in git history; `prisma/seed.ts` (`d21f83c`) held the plaintext seed password while public (mitigated via `scripts/secure-seed-accounts.ts --apply` + private repo transition).

---

## 3. Pre-`M5`/`M7` Spreadsheet Architecture Decision Gate (`Item 1`) & `M7` Rollback Rules (`Item 7`)

- **No Custom ZIP/OOXML Parser in `M2` (`Item 1`):** We do **not** write `src/lib/xlsx-oo.ts`. **Before starting `M5.3` (writer) and `M7.1` (reader)**, we will present a dedicated decision comparison with verified evidence:
  1. **Option (a) — Maintained Library (Exact Pinned Version):** Real `pnpm audit` / `npm audit` output + direct official GitHub Advisory (`https://github.com/advisories/...`) / NVD links and exact affected version ranges. *(Note: earlier unverified web-summary 2026 CVE IDs are withdrawn and will not be cited without direct official advisory URLs).*
  2. **Option (b) — CSV Import/Export via Excel `"Save as CSV UTF-8"`:** Evaluating Indonesian-locale Excel pitfalls (`;` semicolon delimiter vs `,`, `.` thousand / `,` decimal formatting, `dd/mm/yyyy` vs `"27-Oct-26 23:10"` dates, multi-sheet export limitation for the 4-sheet Monthly Report).
  3. **Option (c) — Custom Minimal Code:** Honest LOC (~650–950 LOC) and maintenance/edge-case cost estimate.
  - Whichever option is approved must enforce strict size/entry/compression-ratio limits, reject `.xlsm`/`.xls` macros and external links, and parse under a hard timeout.
- **`M7` ImportBatch Rollback Exact Delete Order & Existing-Guest Rule (`Item 7`):**
  1. **Matched Existing Guests:** If an imported row matches an already-existing `Guest` in the DB, **NEVER set or overwrite `Guest.importBatchId`** on that `Guest`, and **NEVER delete** that `Guest` during batch rollback.
  2. **Exact Transactional Delete Order** (when zero rows in the batch were edited, voided, or belong to a `CLOSED` `DailyClose` day):
     `FolioCharge` $\rightarrow$ `Payment` $\rightarrow$ `Folio` $\rightarrow$ `Reservation` $\rightarrow$ `Kunjungan` $\rightarrow$ `Guest` (`WHERE "importBatchId" = batchId` and unreferenced), followed by updating `ImportBatch.status = 'ROLLED_BACK'`.

---

## 4. Superseded Items (Consolidated Log)

| Date | Superseded Item | Replaced By | Reason |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **Digital `Invoice` (`R5`/`M4.3`), `Invoice` table/counter, `UTAMA`/`TAMBAHAN`, `void`/`replace`, `SALINAN`, `invoiceNumberPrefix`.** | Paper carbon booklet stays; `M4` builds a **Visit Receipt Print View** (late-fee lines hidden without `"Kunci Keuangan"`) + `terbilangRupiah`. | Consolidated Work Order `A1` & Review `Item 6`. |
| 2026-11-29 | **Alternative Late Check-Out Modes (`HOURLY_PCT`, `lateCheckOutFullNightAfterHour`, `lateCheckOutGraceMinutes`).** | Flat `10%` charged once (`lateCheckOutPct = 10`). | Consolidated Work Order `A2`. |
| 2026-11-29 | **Custom `src/lib/xlsx-oo.ts` proposal & unverified 2026 CVE citations.** | Explicit pre-`M5`/`M7` comparison gate (`Option a` pinned library + `npm audit` + official GHSA URLs vs `Option b` CSV UTF-8 `id-ID` locale vs `Option c` honest LOC estimate). | Review `Item 1`. |
| 2026-11-29 | **`ENCRYPTION_KEY` fallback to `NEXTAUTH_SECRET` / `'hotel-management-secret-key-32ch'`.** | Fail-closed `ENCRYPTION_KEY` in `crypto.ts` + `scripts/rotate-encryption-key.ts`. | Review `Item 4`. |
| 2026-11-29 | **`LoginAttemptLog.attemptedUsername` verbatim column.** | `matchedUsername` (only when `userId IS NOT NULL`) + `unknownUsernameHash` & `unknownUsernameLen` (`CHECK` constraint) + platform IP header only. | Review `Item 5` (prevents logging pasted passwords). |
| 2026-11-29 | **`OWNER`/`MANAJER`-gated `PENDING` threshold on new expenses (`>= Rp 1.000.000`).** | Record new expenses immediately as `APPROVED` (keeping `statusApproval` column, existing data, `AuditLog`, and key-gated `PUT /api/pengeluaran/[id]`). | Review `Item 3`. |

---

## 5. Out-of-Scope Surfaces to HIDE (Never Delete)

1. 7-Day Tape Chart (`reservasi/page.tsx`), `RateCalendar` & multi-channel `RatePlan` (`tarif/page.tsx`).
2. OTA commission, Extra-Bed, Early Check-In toggle (when `0`), and `DEPOSIT` / `KARTU_*` / `DIBAYAR_OTA` payment options.
3. Accrual profit (`labaOperasional`), USALI statement, occupancy/`ADR`/`RevPAR` KPIs, and `/laporan` as default landing page.
4. Role selectors, role badges, and role labels in `/users`, navigation menus, and headers (`B5`).

---

## 6. Decisions Still UNCONFIRMED by the Client (Settings / Gated)

1. **`RUMUS SETORAN` Formula & Per-Shift vs. Daily Handover (`A3`):** `setoranRumusMode` (`'TUNAI_MIN_TUNAI_EXPENSE'` default) + `kasAwalSetoran = 0`; daily only (per-shift UNCONFIRMED).
2. **Legacy Excel Exact Column Layout, `"TF"` Marker & `REDODRZ` Sheet (`C2`):** Interactive mapping wizard + `ImportMappingTemplate`; `"TF"` -> `TRANSFER` else `TUNAI` `[ASSUMPTION]`; `REDODRZ` -> `REDDOORZ` `[ASSUMPTION]`.
3. **Business-Day Cut-Off (`cutOffHariBisnis = '00:00'` WIB — `D6`):** UNCONFIRMED; applied at `M5` cut-over via `data-05`.
4. **21-Room Mapping (`R2`), `"Buku Tamu No."` Format (`R5`), Over-2-Guest Mode (`REPLACEMENT` vs `SURCHARGE`), Children Count, Max Guests, Hotel Name Spelling, Phone Area Code (`0351`), Signer Name, Address Required for All Guests, Write-Only Expense Entry Without Key, Local Hotel Tax (`PBJT`).**

---

## 7. Mandatory Go-Live Checklist (`D` — Real Data Gate)

**Zero real guest or financial data may be entered or imported into production until ALL seven gates below pass:**

- [ ] **(i) Milestones `M0`–`M7` Accepted & Green:** Full tests, lint on touched files, and production build green.
- [ ] **(ii) Offline Real-Excel Dry-Run Reconciliation (`Diff = 0`):** Tested on an offline restored/staging DB copy; per-day & per-month totals by method reconcile with **difference = `Rp 0`**.
- [ ] **(iii) Side-by-Side Parallel Run (`Excel` + `App`):** Matching daily totals (`uangMasuk`, `pengeluaran`, `labaKas`, `"Setoran & Selisih Kas"`). *Proposed duration:* **7 consecutive business days** (partner decides).
- [ ] **(iv) Verified Backup & Restore Drill:** Automated daily backup + end-to-end restore drill verified with `scripts/verify-m2.sql`.
- [ ] **(v) Deployment Network Restriction & Private Repository:** GitHub repo switched to **Private** (Vercel Git integration re-checked) AND access restricted to the hotel PC (Local Hosting on Hotel PC vs. Cloud Hosting behind Cloudflare Zero Trust / Vercel Protection).
- [ ] **(vi) Production Secrets & Account Hygiene Verified:** Strong `NEXTAUTH_SECRET` set; unused seed accounts disabled via `scripts/secure-seed-accounts.ts --apply`; strong 256-bit `ENCRYPTION_KEY` rotated via `scripts/rotate-encryption-key.ts --apply` and backed up.
- [ ] **(vii) Hotel Tax (`PBJT`) Confirmed:** Written confirmation from accountant / Bapenda Madiun.

*After all 7 gates pass: wipe dummy data, import the final Excel archive once (`diff = 0`), keep the Excel file as a **read-only archive**, and begin live operations.*
