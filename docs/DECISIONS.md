# Architecture, Security & Go-Live Decisions Log (`Hotel Din.Ar` — Consolidated Work Order + Final Review)

Last updated: 2026-11-29

This document records the authoritative **Consolidated Work Order**, M2 review rulings, chosen fresh-database go-live strategy, security & operational decisions, the pre-`M5`/`M7` spreadsheet decision gate, remaining **UNCONFIRMED** settings, and the mandatory **Go-Live Checklist (`D`)**.

---

## 1. Confirmed Client Context & Core Rulings (2026-11-29)

1. **Production Environment Status:**
   - The current production database holds **DUMMY data only** and is **not** the go-live target. Client chose go-live database option B: a fresh production database. Real hotel data enters only after `M0–M7` and every Go-Live Checklist gate (`Section 7`) pass.
   - The GitHub repository (`ErzAaaa/Sistem-Manajemen-Hotel`) **was public** (treat any literal in past commits as public) and **will become private** (re-verify Vercel's GitHub App integration after changing visibility).
   - The application is used **ONLY from the hotel PC**.
   - Financial-unlock cookie `Secure` follows the auth cookie (`NODE_ENV=production`). Production access at `http://localhost` can use the browser localhost secure-context exception; plain-HTTP LAN-IP access cannot use the Secure cookie and requires HTTPS.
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
   - `labaKas = uangMasuk - pengeluaran` on WIB `cutOffHariBisnis = '00:00'` for the fresh production seed. Legacy `data-05` is Option-A-only. Closed `DailyClose` rows (`calcVersion`: `'LEGACY_UTC_V1'` vs `'WIB_CASH_V2'`) are **never recomputed**.
   - **`"Setoran & Selisih Kas"` (`A3`, `Item 6`):** Stores `kasDiharapkan`, `kasFisikHitung`, `selisihKas`, and `catatanSetoran` on `DailyClose` (`AuditLog` on close); **all four fields are stripped at field level in every API response unless `"Kunci Keuangan"` is unlocked** (included in the `M2A.4` permission matrix).
   - **Expense Approval Decision (`Item 3`):** Recommended & planned for `M2A`/`M5` — **remove the pending-approval gate on new expenses** (`POST /api/pengeluaran` records `statusApproval = 'APPROVED'`, `approvedById = user.id` immediately for the single working role so `>= Rp 1.000.000` cash expenses are never stuck in `PENDING` limbo or omitted from same-day `uangKeluar` / `kasDiharapkan`), while preserving the `statusApproval` column, existing rows, and `AuditLog` entry. A mistaken expense cannot be corrected without the key; do not build a separate correction path. Keep the existing `PUT /api/pengeluaran/[id]` key-gated and audited for any required legacy-row resolution.
8. **Single Role, `"Kunci Keuangan"` & Serverless Login Throttling (`R8`, `B3`, `B5`, `Item 5`):**
   - **Single Role (`B5`):** Central mapping in `src/lib/permissions.ts` (`can()` default `DENY`; zero role labels/badges/selectors in UI; `/` -> `/reservasi` with no financial widgets; `git grep` gate).
   - **DB Login Throttling & Safe `LoginAttemptLog` (`B3`, `Item 5`):**
     - `LoginAttemptLog` **never stores an unknown/mistyped username verbatim** (preventing accidental logging of pasted passwords!): unknown inputs store only an HMAC-SHA256 digest in `unknownUsernameHash` plus `unknownUsernameLen`; `LOGIN_ATTEMPT_HMAC_SECRET` is a server-side 32-byte key (64 hex characters) and missing/malformed configuration fails closed. Matched usernames are stored only when `userId IS NOT NULL`.
     - `LoginAttemptLog` and expired `LoginThrottle` rows are purged after 90 days by `scripts/purge-login-retention.ts` (dry-run by default); throttle rows still under an active lock are retained. The client IP is personal data and is not retained indefinitely.
     - Client IP is read **only** from platform-trusted headers (`x-vercel-forwarded-for` on Vercel / `cf-connecting-ip` on Cloudflare), **never** from raw client-spoofable `x-forwarded-for`.
     - Progressive delay + temporary lockout per-IP (`ip:<addr>`) and per-username (`user:<username>`) in `LoginThrottle`, paired with developer unlock CLI `scripts/reset-login-throttle.ts`.
     - **Public-Reachability DoS Note:** While the app URL remains publicly reachable on the internet (before Go-Live Gate `v`), any per-username lockout carries a targeted account-lockout DoS risk if an attacker floods a known staff username from multiple IPs; progressive short backoff (e.g. `5s -> 15s -> 60s -> 5m` cap) + `scripts/reset-login-throttle.ts` mitigates impact until Gate `v` restricts network access to the hotel PC.
   - **Global Financial-Key Lockout:** Five failures lock for 1 minute; subsequent failed attempts after cooldowns lock for 5 minutes, 15 minutes, then 60 minutes (cap). Attempts during a lock do not extend it; successful unlock resets the counter. `scripts/reset-financial-key-lockout.ts` is developer-only and clears only the lockout state. Any staff member can lock everyone out; this accepted availability risk must be monitored.
   - **JWT Invalidation:** `User.sessionVersion` is the DB source of truth and is checked against the JWT claim on every authenticated request. Increment on password change, administrator reset, and deactivation; revoke that user's financial unlock rows on those events. This is separate from the forced-password-change flag.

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
   - **Git Cleanup (No History Rewrite):** Completed in commit `5ccc5c8`: `prisma/dev.db` is untracked and `prisma/*.db` + `prisma/*.db-journal` are ignored.
   - **Sequence Helper Rename:** Completed separately in commit `90b6683`: `invoice-number.*` was renamed to `sequence-number.*` with no behavior change.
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
3. **21-Room Mapping (`R2`)** must still be confirmed by the owner before M2B production seed apply; **room facilities** also need owner review. `"Buku Tamu No."` Format (`R5`), Over-2-Guest Mode (`REPLACEMENT` vs `SURCHARGE`), Children Count, Max Guests, Phone Area Code (`0351`), Signer Name, Address Required for All Guests, Write-Only Expense Entry Without Key, and Local Hotel Tax (`PBJT`) remain unconfirmed.

---

## 7. Mandatory Go-Live Checklist (`D` — Real Data Gate)

**Zero real guest or financial data may be entered or imported into production until ALL eight gates below pass:**

- [ ] **(i) Milestones `M0`–`M7` Accepted & Green:** Full tests, lint on touched files, and production build green.
- [ ] **(ii) Offline Real-Excel Dry-Run Reconciliation (`Diff = 0`):** Tested on an offline restored/staging DB copy; per-day & per-month totals by method reconcile with **difference = `Rp 0`**.
- [ ] **(iii) Side-by-Side Parallel Run (`Excel` + `App`):** Matching daily totals (`uangMasuk`, `pengeluaran`, `labaKas`, `"Setoran & Selisih Kas"`). *Proposed duration:* **7 consecutive business days** (partner decides).
- [ ] **(iv) Verified Backup & Restore Drill:** Automated daily backup + end-to-end restore drill verified with `scripts/verify-m2.sql`.
- [ ] **(v) Deployment Network Restriction & Private Repository:** GitHub repo switched to **Private** (Vercel Git integration re-checked) AND access restricted to the hotel PC (Local Hosting on Hotel PC vs. Cloud Hosting behind Cloudflare Zero Trust / Vercel Protection).
- [ ] **(vi) Production Secrets & Account Hygiene Verified:** Fresh `NEXTAUTH_SECRET`, `ENCRYPTION_KEY`, and `LOGIN_ATTEMPT_HMAC_SECRET` set in deployment env; new accounts created with `scripts/create-admin-account.ts --apply` and forced password change; no seed accounts or demo data.
- [ ] **(vii) Hotel Tax (`PBJT`) Confirmed:** Written confirmation from accountant / Bapenda Madiun.
- [ ] **(viii) M2-Compatible Release Target Verified:** Never deploy this branch against the pre-M2 database; confirm whether preview deployments of this branch exist and record which database they use. Verify deployment commit and target without displaying environment values.

*After all 7 gates pass: import the final Excel archive once (`diff = 0`), keep the Excel file as a **read-only archive**, and begin live operations. The old dummy database is not wiped into the new database.*

---

## 8. Go-Live Database Strategy (Client Decision: Option B)

The client chose **Option B — a fresh production database**. The hosting location is still open: either a new Supabase project or local PostgreSQL. Do not decide the hosting location as part of this review.

- **Option A — Migrate the existing dummy database (not chosen):** Requires a verified backup and restore, raw `migration.sql` application, and legacy `data-01`–`data-05` scripts on the existing database; exact row-count/reconciliation checks; removal of dummy rows and seed accounts; rotation of all secrets; and verification that public-era audit logs are acceptable. This option carries forward dummy data and audit history. `data-01`–`data-05` are legacy / Option-A-only and are not part of the selected fresh-build rehearsal.
- **Option B — Fresh production database (chosen):** Create a new Supabase project or a fresh local PostgreSQL database; build from the final master baseline DDL plus `migration.sql`; apply the M2B production seed (21 rooms/types, tariffs, tax, settings, trimmed expense categories) only after owner confirmation of the room mapping; create new accounts separately with random one-time passwords and forced password change; set fresh secrets; run `verify-m2.sql`, boot the app, and smoke-test before cutover. The database receives no users from the seed and no demo/operational data. Dummy rows, legacy seed accounts, and public-era audit logs remain behind in the old database and are not copied.
- **Production seed scope:** `prisma/seed.ts` remains for local development only. `scripts/m2b-production-seed.sql` replaces it for production and is dry-run by default via `scripts/m2b-seed.ps1`; production apply additionally requires `-ConfirmRoomMapping`. A guarded dry-run-default rollback is provided via `scripts/m2b-seed.ps1 -Rollback`.
- **Room mapping in the seed (unconfirmed; do not apply yet):** VIP `01`–`10`; Ekonomi `11`, `12A`, `12`, `14`–`17`; Standar `18`–`21`; no room `13`. The seed includes provisional facilities which must also be reviewed.
- **New users:** `scripts/create-admin-account.ts` is separate from the seed, generates a random 256-bit password, displays it once after successful creation, and sets `mustChangePassword = true`. This is the requested M2B administrator-script / forced-password-change item. `mustChangePassword` is persisted in the M2 schema and selected by login to create the JWT claim; middleware and API auth consume that claim, and the password-change route clears both the DB field and renewed JWT claim. It is not redundant with JWT session revocation: retain it in the unapplied M2 migration. `User.sessionVersion` is a separate counter for revoking existing JWTs. This branch's M0 login now requires M2 and is not deployable against the pre-M2 database.
- **M2 rehearsal:** The empty-scratch fresh-build rehearsal is required before go-live. Until the room mapping is confirmed, do not apply the production seed; the rehearsal must stop at that gate.

## 9. CUTOVER

1. Set the **new** `DATABASE_URL` and `DIRECT_URL`, `NEXTAUTH_SECRET`, `ENCRYPTION_KEY`, and `LOGIN_ATTEMPT_HMAC_SECRET` in the deployment environment for the new database.
2. Build the new database from the master baseline and M2 migration through the guarded wrapper; run `verify-m2.sql` and complete the Phase A rehearsal before deploying application code.
3. **M0 as implemented on this branch is no longer deployable without the M2 migration.** The login route selects `User.mustChangePassword`; deploying this branch against the pre-M2 database causes Prisma P2022. If an M0-only release is needed before M2, deploy the earlier M0 artifact that does not require the M2 schema.
4. Apply the M2B production seed only after owner confirmation of the room mapping, then release this branch **only against the new M2 database**; verify app startup and smoke tests there before allowing live use. Do not deploy this branch to the old database or a preview target still using it.
5. Keep the old deployment protected or disabled while cutover is in progress.
6. After go-live, remove the old database and the old Vercel environment variables. Do not point the new deployment at the old database at any point.
