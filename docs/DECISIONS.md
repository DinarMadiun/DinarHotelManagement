# Architecture, Security & Go-Live Decisions Log (`Hotel Din.Ar` — Consolidated Work Order)

Last updated: 2026-11-29

This document records the authoritative **Consolidated Work Order** (superseding all earlier conflicting drafts), client answers, scope trims (`A1–A4`), security & operational rulings (`B1–B6`), Excel export/import architecture (`C1–C2`), superseded items, **UNCONFIRMED** client settings, and the mandatory **Go-Live Checklist (`D`)**.

---

## 1. Confirmed Client Context & Core Rulings (2026-11-29)

1. **Production Environment Status:**
   - The current production database holds **DUMMY data only** until go-live; real hotel data enters **only** after `M0–M7` are accepted and every Go-Live Checklist gate (`Section 7`) passes.
   - The GitHub repository (`ErzAaaa/Sistem-Manajemen-Hotel`) **was public** (treat any literal in past commits as public) and **will become private** (note: Vercel's GitHub App integration must be re-checked after changing repo visibility).
   - The application is used **ONLY from the hotel PC**.
   - The legacy Excel guest/payment book **must be importable** (`R9` / `M7`) before go-live, then retained as a read-only archive.
   - Server-side `.xlsx` Excel export: **Monthly = Must**, **Daily = Should**.
2. **Zero Tax (`0%`):** Tariff-sheet prices are final Rupiah amounts paid (`pajakDaerahPct = 0`, `serviceChargePct = 0`). Late check-out `10%` is a surcharge, not a tax.
3. **Stay Pricing (`R3`, `R4`, `A2`):**
   - One price per room type in `RoomTypeTariff` (`tarifDasar` ≤2 guests, `tarifLebih2Tamu` >2 guests; `over2RateMode`: `'REPLACEMENT'` default or `'SURCHARGE'`; `childrenCountTowardOver2 = true` default).
   - `earlyCheckInFeePerHour` defaults to `0` (`OFF`; dawn arrivals `04:00–07:15` WIB pay the base nightly rate).
   - **Simplified Late Check-Out (`A2`):** Flat `10%` charged **once** (`lateCheckOutPct = 10` after `jamCheckOut = '12:00'` WIB). Alternative `HOURLY_PCT`, `lateCheckOutFullNightAfterHour`, and `lateCheckOutGraceMinutes` are **removed from scope**. At check-out, staff chooses **CHARGE** (`FolioCharge` + `Payment #2`) or **WAIVE** (required reason + `AuditLog` + `Reservation.lateCheckOutWaived*`, stripped at field level whenever `"Kunci Keuangan"` is locked).
4. **Defer Digital Invoice — Paper Booklet Stays, Add Visit Print View (`A1`):**
   - **Deferred (`R5`/`M4.3` trimmed):** Digital `Invoice` table, sequential invoice counter, `jenis` (`UTAMA`/`TAMBAHAN`), `void`/`replace` fields, `SALINAN` watermark, and `invoiceNumberPrefix` are **removed** from the unapplied M2 schema/SQL.
   - **Kept & Built in `M4`:** `Kunjungan` visit grouping, `BUKU_TAMU` `SequenceCounter` (integer `nomorBukuTamu` + `bukuTamuPeriode`, `bukuTamuStartingNumber` applied **only** when a period's counter row is first created), `visit-folio` payment allocation, `terbilangRupiah`, and a **simple Visit Receipt Print View** (hotel header, `Buku Tamu No.`, guest + address, room(s), WIB check-in/out, stay charges + any late check-out `FolioCharge`, payments including `Payment #2`, total, `terbilang`, payment method) to assist or mirror the physical carbon booklet.
5. **Explicit Multi-Room Visit Payment Allocation Rule (`D3`, `B1`):**
   - Sort room Folios in a `Kunjungan` deterministically by `room.nomor` (`id-ID` numeric natural order); index `0` is the **anchor Folio**.
   - Let $T_i = \max(0, \text{round}(\text{targetAmount}_i))$ and $T = \sum_i T_i$. For a whole-Rupiah payment $P > 0$:
     1. **Exact full payment ($P = T$):** Allocate $A_i = T_i$ (e.g. `VIP 180.000 + Ekonomi 80.000 = 260.000`, or `Ekonomi 80.000 + 80.000 = 160.000` -> `balance = 0` on every Folio).
     2. **Partial ($0 < P < T$) or Overpayment ($P > T$) when $T > 0$:** Allocate proportionally $A_i = \lfloor P \cdot T_i / T \rfloor$ and place the integer rounding remainder $P - \sum_i A_i$ on the anchor Folio $A_0$ so $\sum_i A_i = P$.
     3. **Zero target ($T = 0$):** Allocate $P$ to $A_0$ and $0$ to sibling Folios.
   - Multi-room handover rows share one `Payment.paymentGroupId`. **Voiding any `Payment` with a `paymentGroupId` voids all non-void sibling rows in that group atomically** inside one transaction, requires a non-empty `alasanVoid`, recalculates every affected Folio, and writes an `AuditLog` entry. Each room in a multi-room visit may check out independently once its own Folio has `balance <= 0`.
   - Legacy pre-M2 `Reservation` rows (`kunjunganId IS NULL`) receive a `Kunjungan` **lazily** on first print-view/check-out with `nomorBukuTamu = NULL` (`"-"`).
6. **Arrival Datetime & Payment Date Editing (`B4`, `D7`):**
   - Staff may enter/adjust actual arrival datetime (`actualCheckIn`) and payment datetime (`Payment.tanggal`, defaulting to `now()`), **restricted to the currently open WIB business day** (writes into a `CLOSED` `DailyClose` business day are rejected with `400`). Overrides write an `AuditLog` entry recording old (`dataBefore`) and new (`dataAfter`) timestamps.
   - Stay pricing evaluates WIB wall-clock hours from `actualCheckIn`/`actualCheckOut` (never treating date-only `00:00:00.000Z` `tanggalCheckIn` from `<input type="date">` as `07:00` WIB).
7. **Cash-Basis Daily Result, `"Setoran & Selisih Kas"` & `DailyClose` Immutability (`R7`, `A3`, `D6`):**
   - `labaKas = uangMasuk - pengeluaran` bucketed by WIB `cutOffHariBisnis` (`'00:00'` WIB **UNCONFIRMED**, applied at `M5` cut-over via `data-05`).
   - **Closed `DailyClose` rows (`status = 'CLOSED'`) are never recomputed.** `DailyClose.calcVersion` (`'LEGACY_UTC_V1'` vs `'WIB_CASH_V2'`) + `cutOffJam` prevent silent rule mixing in monthly reports/exports.
   - **`"Setoran & Selisih Kas"` (`A3`, Should):** At day close, staff enters physical counted cash (`kasFisikHitung`); server computes `kasDiharapkan` from the configurable formula (`Property.setoranRumusMode`, default `'TUNAI_MIN_TUNAI_EXPENSE'`: `TUNAI received - TUNAI expenses + kasAwalSetoran`), stores `kasDiharapkan`, `kasFisikHitung`, `selisihKas = kasFisikHitung - kasDiharapkan`, and `catatanSetoran` on `DailyClose`, writes `AuditLog`, and exposes variance/expected figures **only** behind `"Kunci Keuangan"`.
8. **Single Operational Role, `"Kunci Keuangan"` & Serverless Login Throttling (`R8`, `B3`, `B5`, `C1–C2`):**
   - **Single Role (`B5`):** `User.role` column and legacy values (`OWNER`, `MANAJER`, `RESEPSIONIS`, `ADMIN_KEUANGAN`) stay in DB, mapped in **one central module (`src/lib/permissions.ts`)** to a single operational role (`can()` defaults to `DENY`; new users receive the working role; role names/badges/selectors are completely removed from UI; `/` lands on `/reservasi` with zero financial widgets). Acceptance gate: `git grep` for legacy role names matches **only** the central mapping (plus untouched `prisma/seed.ts` if preserved) and tests.
   - **`"Kunci Keuangan"` (`C1–C2`):** Singleton `FinancialSecurityConfig` (global lockout across the property) + 15-min `FinancialUnlockSession` revoked on key change/reset, user deactivation, or logout. Field-level stripping removes `DailyClose` financial/setoran fields and `Reservation.lateCheckOutWaived*` whenever locked.
   - **DB Login Throttling (`B3`):** `LoginThrottle` (per normalized `USERNAME` and `IP` when present, stored in PostgreSQL for serverless Vercel) + `LoginAttemptLog` recording every failed login (`attemptedUsername`, `userId` if matched, `ipAddress`, `createdAt`, `failureReason`, **never** any password) + `AuditLog` (`LOGIN_FAIL`) when `userId` exists.

---

## 2. Cryptographic & Repo Hygiene Findings (`B4`, `B6`)

1. **What `ENCRYPTION_KEY` Encrypts & Rotation Impact (`B4`):**
   - Defined in [src/lib/crypto.ts](file:///d:/Sistem%20Manajemen%20Hotel/hotel-app/src/lib/crypto.ts#L5-L35) (`AES-256-GCM`, 32-byte key derived via `SHA-256(secret)`, 12-byte random IV, 16-byte GCM authTag, stored as `ivHex:authTagHex:cipherHex`).
   - Encrypts **only `Guest.nomorIdentitas`** (NIK / Paspor / SIM), written in `POST /api/tamu` (`src/app/api/tamu/route.ts#L159`) and `PUT /api/tamu/[id]` (`src/app/api/tamu/[id]/route.ts#L166`), and decrypted + masked (`****1234`) in `GET /api/tamu*` and `maskGuestIdentity` (`src/lib/reservasi-folio.ts#L46`).
   - **CRITICAL ROTATION WARNING:**
     1. Rotating `ENCRYPTION_KEY` **breaks decryption** of all existing encrypted `Guest.nomorIdentitas` rows (`decryptText` catches the GCM authTag error and returns the raw `iv:tag:cipher` hex string, causing masked UI to display `****<last4hex>`). Do **not** rotate `ENCRYPTION_KEY` without running an offline decrypt-with-old / re-encrypt-with-new migration script.
     2. Notice line 6 of `src/lib/crypto.ts`: `process.env.ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET || 'hotel-management-secret-key-32ch'`. Because `ENCRYPTION_KEY` IS explicitly set in `.env` / `.env.vercel`, rotating `NEXTAUTH_SECRET` will **not** affect `ENCRYPTION_KEY` **provided `ENCRYPTION_KEY` remains explicitly set in the server environment** (never unset `ENCRYPTION_KEY`!).
2. **Git History Hygiene Audit (`B6` — Zero Values Printed):**
   - Zero `.env*` files, zero `postgres://` / `postgresql://` connection strings, zero live Supabase keys, and zero live `ENCRYPTION_KEY` / `NEXTAUTH_SECRET` values exist in git history across all commits and branches.
   - **Public-Repo Exposures Identified & Remediation:**
     - `prisma/seed.ts` (commit `d21f83c`): **YES — held the plaintext default seed password in public git history.** Treat that password and all 4 seeded accounts (`owner`, `manajer`, `resepsionis`, `keuangan`) as publicly compromised; disable/rotate via `scripts/secure-seed-accounts.ts --apply` before real data.
     - `src/lib/auth.ts` & `src/middleware.ts` (`d21f83c`, `2904559`): held hardcoded JWT fallback `'hotel-management-secret'` (removed in `M0` commit `6de1dec`).
     - `src/lib/crypto.ts` (`d21f83c`): holds fallback literal `'hotel-management-secret-key-32ch'` (harmless **only** if `ENCRYPTION_KEY` is always set on the server; fail-closed check to be added once approved, without changing the active `ENCRYPTION_KEY`).
     - `prisma/dev.db` (`d21f83c`, `2904559`): 200 KB local dev SQLite file committed during scaffolding (dummy seed data only).
   - **Repo Visibility Note:** Switching `ErzAaaa/Sistem-Manajemen-Hotel` from Public to Private on GitHub can pause Vercel webhook deployments if the Vercel GitHub App only had public-repo scope; re-verify repository access in **Vercel Dashboard -> Settings -> Git** immediately after making the repo private.

---

## 3. Excel Export (`C1`) & Legacy Import (`C2` / `M7`) Dependency & Advisory Decision

- **Existing `package.json` Check:** No `.xlsx` package is currently installed.
- **2025–2026 Security Advisory Check (`C1`, `C2f`):**
  - `xlsx` (`SheetJS` on public npm, `0.18.5`): **REJECTED** — unpatched **CVE-2023-30533** (Prototype Pollution) and **CVE-2024-22363** (ReDoS) on the public npm registry.
  - `exceljs` (`<= 4.4.0`): **REJECTED for untrusted upload parsing** — 2026 Prototype Pollution advisories (**CVE-2026-128337**, **CVE-2026-128336**, **CVE-2026-78207**) in `mergeConditionalFormattings`, `definedNames`, and `under-dash.js`.
  - `fflate` (`<= 0.8.2`): had **CVE-2026-45820** (ZIP64 infinite loop, fixed in `>= 0.8.3`) and unbounded decompression if size guards are omitted.
- **Selected Architecture — Zero-Dependency Hardened OOXML Module (`src/lib/xlsx-oo.ts`) Using Node Built-In `zlib`:**
  - **Justification:** Requires **zero new npm dependencies** (eliminating third-party spreadsheet prototype-pollution supply-chain surface completely) while supporting everything `C1` and `C2` need:
    - **Reader (`M7` Import):** Validates ZIP magic bytes (`PK\x03\x04`, rejecting `.xls` BIFF), enforces strict file-size (≤10 MB), entry-count (≤64), compressed/uncompressed byte caps (≤25 MB per entry, ≤40 MB total, max 25:1 compression ratio), rejects `.xlsm` macros (`vbaProject.bin`), external links (`xl/externalLinks/*`), and XML `<!DOCTYPE`/`<!ENTITY` declarations (XXE), uses `Object.create(null)` dictionaries, and reads **cached `<v>` / `<is>` / `sharedStrings.xml` values only** (never evaluating `<f>` formulas).
    - **Writer (`M5` Export):** Emits standards-compliant `.xlsx` (`workbook.xml`, `styles.xml` with numeric `#,##0` Rupiah and `dd/mm/yyyy` date formats, `sharedStrings.xml`, multiple `sheetN.xml` tabs) compressed via `zlib.deflateRawSync`, with formula-injection sanitization (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`) shared with all `.csv` exports (`/tamu` APOA CSV and `/laporan` CSV).

---

## 4. Superseded Items (Consolidated Log)

| Date | Superseded Item | Replaced By | Reason |
| :--- | :--- | :--- | :--- |
| 2026-11-29 | **Digital `Invoice` (`R5`/`M4.3`), `Invoice` table, invoice `SequenceCounter`, `UTAMA`/`TAMBAHAN`, `void`/`replace`, `SALINAN`, `invoiceNumberPrefix`.** | Paper carbon receipt booklet stays; `M4` builds a **Visit Receipt Print View** + `terbilangRupiah` (retaining `Kunjungan`, `BUKU_TAMU` `SequenceCounter`, and `visit-folio`). | Consolidated Work Order `A1`: client only asked for guest address and one price per room type. |
| 2026-11-29 | **Alternative Late Check-Out Modes (`HOURLY_PCT`, `lateCheckOutFullNightAfterHour`, `lateCheckOutGraceMinutes`).** | Flat `10%` charged once (`lateCheckOutPct = 10`). | Consolidated Work Order `A2`. |
| 2026-11-29 | **Earlier `M5` without physical cash count.** | Add `"Setoran & Selisih Kas"` (`kasDiharapkan`, `kasFisikHitung`, `selisihKas`, `catatanSetoran` on `DailyClose`, configurable `setoranRumusMode` + `kasAwalSetoran`, locked behind `"Kunci Keuangan"`). | Consolidated Work Order `A3`. |
| 2026-11-29 | **Non-staying visitors, occupancy/`ADR`/`RevPAR`, OTA/channel/housekeeping/POS/CRM.** | Strictly out of scope (existing columns/tables untouched, UI hidden). | Consolidated Work Order `A4`. |
| 2026-11-29 | **Brief v1/v2 `R2` Room Mapping & Early Check-In `Rp 10.000/h`.** | `VIP` `01–10`, `Standar` `18–21`, `Ekonomi` `11, 12A, 12, 14–17` (dry-run only); `earlyCheckInFeePerHour = 0` (`OFF`). | Brief v3. |
| 2026-11-29 | **UTC `00:00Z–23:59Z` day bounds & `'06:00'` scaffold default.** | WIB `cutOffHariBisnis` (`'00:00'` WIB UNCONFIRMED via `data-05` at `M5` cut-over) + immutable `DailyClose.calcVersion` (`LEGACY_UTC_V1` / `WIB_CASH_V2`). | Fixes `04:00–05:00` WIB dawn payments without altering closed days (`D6`). |

---

## 5. Out-of-Scope Surfaces to HIDE (Never Delete)

1. 7-Day Tape Chart (`reservasi/page.tsx`), `RateCalendar` & multi-channel `RatePlan` (`tarif/page.tsx`).
2. OTA commission, Extra-Bed, Early Check-In toggle (when `0`), and `DEPOSIT` / `KARTU_*` / `DIBAYAR_OTA` payment options.
3. Accrual profit (`labaOperasional`), USALI statement, occupancy/`ADR`/`RevPAR` KPIs, and `/laporan` as default landing page.
4. Role selectors, role badges, and role labels in `/users`, navigation menus, and headers (`B5`).

---

## 6. Decisions Still UNCONFIRMED by the Client (Settings / Gated)

1. **`RUMUS SETORAN` Formula & Per-Shift vs. Daily Cash Handover (`A3`):** `setoranRumusMode` (`'TUNAI_MIN_TUNAI_EXPENSE'` default) + optional `kasAwalSetoran = 0`; daily only (per-shift UNCONFIRMED).
2. **Legacy Excel Workbook Exact Column Layout, `"TF"` Marker & `REDODRZ` Sheet Semantics (`C2`):** Handled via interactive column-mapping wizard + saved `ImportMappingTemplate` (never hardcoded); `"TF"` -> `TRANSFER` else `TUNAI` `[ASSUMPTION]`; `REDODRZ` sheet -> `REDDOORZ` `[ASSUMPTION]`.
3. **Business-Day Cut-Off (`cutOffHariBisnis = '00:00'` WIB — `D6`):** UNCONFIRMED; applied at `M5` cut-over via `data-05`.
4. **21-Room Mapping (`R2`):** Held as read-only dry-run until confirmed.
5. **`"Buku Tamu No."` Format (`R5`):** Plain integer (`"1"`, `"2"`), no prefix/padding, `'YEARLY'` reset, `bukuTamuStartingNumber = 1` (applied only when period counter row is first created).
6. **Over-2-Guest Mode (`REPLACEMENT` vs `SURCHARGE`), Children Count (`true`), Max Guests (`null`), Hotel Name Spelling, Phone Area Code (`0351`), Signer Name, Address Required for All Guests (`false`), Write-Only Expense Entry Without Key.**
7. **Local Hotel Tax (`PBJT`) Status:** Confirmed `0%` for now; subject to accountant/Bapenda verification before go-live (`Section 7.vii`).

---

## 7. Mandatory Go-Live Checklist (`D` — Real Data Gate)

**Zero real guest or financial data may be entered or imported into production until ALL seven gates below are completed and signed off:**

- [ ] **(i) Milestones `M0`–`M7` Accepted & Green:** Every milestone `M0`, `M1`, `M2`, `M2A`, `M3`, `M4`, `M5`, `M6`, and `M7` is reviewed and accepted, with full unit/integration tests, lint on touched modules, and production build green.
- [ ] **(ii) Offline Real-Excel Dry-Run Reconciliation (`Diff = 0`):** Dry-run import of the hotel's actual Excel workbook on an **offline restored/staging PostgreSQL copy** reconciles per-day and per-month totals by payment method (`TUNAI`, `TRANSFER`, `REDDOORZ`) and row counts with **difference = `Rp 0`** (and all `"needs review"` rows resolved with the client).
- [ ] **(iii) Side-by-Side Parallel Run (`Excel` + `App`):** Run the app alongside the current Excel/paper book with **matching daily cash totals (`uangMasuk` by method, `pengeluaran`, `labaKas`, and `"Setoran & Selisih Kas"`)**.
  - *Proposed duration (partner decides):* **7 consecutive business days** (1 full week — covers weekday + weekend volume, overnight dawn check-ins `04:00–07:15` WIB, multi-room stays, late check-outs, and at least one RedDoorz cycle).
- [ ] **(iv) Verified Backup & Restore Drill:** Automated daily PostgreSQL backup configured, plus at least one end-to-end backup -> restore -> `verify-m2.sql` drill proven by the operator before wiping dummy data for go-live.
- [ ] **(v) Deployment Network Restriction & Private Repository:**
  - GitHub repository switched to **Private**, and Vercel Git integration re-verified.
  - Since the app is used **only from the hotel PC**, choose and enforce one deployment access boundary before real data:
    | Option | Pros | Trade-Offs |
    | :--- | :--- | :--- |
    | **Option 1: Local Hosting on Hotel PC** (`next start` as Windows service + local PostgreSQL + automated encrypted daily off-site backup to cloud storage) | Zero public internet exposure of app or guest PII; works even during Madiun ISP outages; zero serverless cold starts. | Requires UPS power protection on the hotel PC, Windows service auto-restart, and scheduled off-site backup monitoring; remote owner viewing requires Tailscale/Zero-Trust tunnel. |
    | **Option 2: Cloud Hosting (Vercel + Supabase) Behind Cloudflare Zero Trust / Device Certificate / Static IP Gate** | Managed DB & zero local server maintenance on hotel PC; easy remote owner access if ever requested later. | Requires internet connectivity at front desk; Vercel Hobby/Pro standard URLs are public unless gated by Vercel Deployment Protection, Cloudflare Access (1-seat free WARP/service token on hotel PC), or firewall IP allowlist (Indonesian ISP IPs are typically dynamic unless static IP/WARP is used). |
- [ ] **(vi) Production Secrets & Account Hygiene Verified:**
  - Strong high-entropy `NEXTAUTH_SECRET` set in production (invalidating all pre-go-live sessions).
  - Unused seeded accounts (`manajer`, `resepsionis`, `keuangan`, etc.) deactivated (`aktif = false`) via `scripts/secure-seed-accounts.ts --apply` and active accounts rotated to strong unique passwords.
  - `ENCRYPTION_KEY` explicitly set, backed up in operator vault, and documented (never rotated without a re-encryption script).
- [ ] **(vii) Hotel Tax (`PBJT`) Confirmed:** Written confirmation from the client's accountant / Bapenda Madiun on whether `0%` tax remains applicable or a `TaxConfig` percentage must be activated.

*After all 7 gates pass: wipe dummy operational data on staging/prod per cut-over runbook, import the final Excel archive once (`diff = 0`), lock the Excel file as a **read-only historical archive**, and begin live operations.*
