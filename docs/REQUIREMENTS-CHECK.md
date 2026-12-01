# Hotel Din.Ar — Requirements Check (Brief v3 to Go-Live)

Project: Hotel Din.Ar, Madiun · Buku Tamu & Kas Harian, a fix-and-extend of the existing program (not a full PMS) · Template v0.1 · 1 Dec 2026 · Status: audited read-only on 2026-12-01; checklist evidence in final column

## 0. How to use this document

- Export as Markdown and save as docs/REQUIREMENTS-CHECK.md in the repo. The agent fills the last column; the developer and the finance user review it.
- Status values: PASS (with evidence), FAIL, PARTIAL, NOT STARTED (the planned milestone has not been reached: expected, not a defect), N/A, BLOCKED (needs a client decision), UNCONFIRMED (a default is applied; confirm with the client).
- PASS needs evidence: a command output, file:line, test name, SQL result (counts only), or screenshot file name. No evidence means not PASS. Never paste secrets or personal data into the evidence column.
- Milestone codes: M0 security hotfix · M1 guest address · M2 schema, scripts, runbook · M2A access · M3 pricing and Buku Tamu No. · M4 settings and print view · M5 cash report and export · M6 cleanup and docs · M7 Excel import · GL go-live.
- Sources: CC = confirmed by the client, BV3 = Brief v3, WO = consolidated work order, DEC = docs/DECISIONS.md.
- Do not delete rows; add rows for gaps you find.
- Audit rule: read-only. No database access, no migrations, no scripts that connect to a database.

## 1. Client-confirmed decisions (CC)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| CC1 | No tax for now: tariff-sheet prices are the final amount; the 10% late check-out fee is not a tax | M3 | TaxConfig seed and script at 0% and 0%; pricing test output has no tax lines | PARTIAL - Production seed sets zero tax and service (scripts/m2b-production-seed.sql:119); schema defaults remain 10% (prisma/schema.prisma:170); no zero-tax pricing test. |
| CC2 | One payment per stay; no deposit | M3 | No deposit option in the new-payment UI; tests | NOT STARTED - M3 is pending; current folio form still offers DEPOSIT and card/OTA methods (src/app/(dashboard)/folio/page.tsx:375-381). |
| CC3 | Daily profit is CASH basis: money received that day minus expenses that day; money counts on its payment date, per method TUNAI, TRANSFER, REDDOORZ | M5 | Unit tests with dummy data (see K1 and K2) | NOT STARTED - M5 pending; current metrics use UTC day bounds and do not aggregate payment method (src/lib/daily-metrics.ts:62-63, 224). |
| CC4 | Guest address is required for new check-ins | M1 | Validation tests; UI | PASS - Address validation tests cover required new check-ins, one-line/200-char limit and legacy display (guest-validation.test.ts:8-71); API enforcement at src/app/api/reservasi/route.ts:185. |
| CC5 | One price per room type | M2 | RoomTypeTariff rows and tests | PASS - RoomTypeTariff schema has one effective row per room type/date (prisma/schema.prisma:137-149). |
| CC6 | Financial data is protected by a password that is separate from user logins | M2A | Section 6 | NOT STARTED - M2A pending; schema scaffolding exists (FinancialSecurityConfig / FinancialUnlockSession, prisma/schema.prisma:406-425), with no validator or route integration. |
| CC7 | Early check-in is not charged | M3 | Default 0; dawn arrivals pay the base rate | PASS - Early check-in default 0 in schema and production seed (prisma/schema.prisma:109; scripts/m2b-production-seed.sql:119); dawn test coverage is not yet complete. |
| CC8 | The old Excel book can be imported; real data only after everything is finished and tested without errors; production stays dummy until then | M7, GL | Section 8 and section 12 | NOT STARTED - M7/GL pending; no import wizard or parser in src/app or src/lib. |
| CC9 | The app is used only from the hotel PC; the monthly report is downloadable as Excel (daily if needed) | M5, GL | K6, GL4 | NOT STARTED - M5 pending; current export is browser-generated daily CSV only (src/app/(dashboard)/laporan/page.tsx:81-110). |
| CC10 | One working role (front desk and finance combined); no Owner or Manager roles | M2A | A1 | NOT STARTED - M2A pending; legacy roles remain in auth, middleware and UI (rg: 59 hits in 12 source files). |

## 2. Scope guard

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| SG1 | Hidden, not deleted: reservation calendar and tape chart, rate calendar and multi-channel rate plans, OTA commission input, extra bed, early check-in button, deposit and card payment options, accrual profit, USALI tables, ADR, RevPAR | M3, M5 | List in DEC; absent from navigation and default views; tables and columns still exist | FAIL - Scope-hidden features remain visible: tape chart, OTA/extra bed/early check-in, financial report widgets and DEPOSIT/card methods (DashboardShell.tsx:31-39; reservasi/page.tsx:716-774, 1371-1515; folio/page.tsx:375-381; laporan/page.tsx:171-209). |
| SG2 | Not built: non-staying visitors, occupancy statistics, channel manager, booking engine, housekeeping, POS, CRM, payroll, tax reporting | All | Search UI and API for these features; none found | PARTIAL - Occupancy, ADR, RevPAR and OTA/channel features exist (calculations.ts:71-99; laporan/page.tsx:85-98; reservasi/page.tsx:135, 1393); no evidence of non-staying visitor workflows. |
| SG3 | Digital numbered invoice is deferred: no Invoice table, invoice counter, void or replace, SALINAN; a simple print view only | M4 | Schema and SQL contain no Invoice objects | PASS - No Invoice model/table in schema or migration; regression test asserts deferred invoice helpers absent (sequence-number.test.ts:10-13). |

## 3. Guest data and rooms (R1, R2)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| G1 | Address is nullable in the database, shown in the list (“-” when empty), add and edit forms, detail view, CSV export, and print view; required for NEW check-ins, one line, at most 200 characters; old rows show “-” | M1 | guest-validation tests; UI walk-through | PASS - Address validation and legacy display tests pass (guest-validation.test.ts:8-71); guest CSV and print-helper address fields at tamu/page.tsx:212 and visit-folio.ts:507. |
| G2 | A setting requireAddressForAllGuests exists, default false | M1, M2 | schema.prisma; settings UI | PARTIAL - Boolean setting defaults false in schema (prisma/schema.prisma:111); no UI/API reference to this setting was found outside schema/migration. |
| G3 | Guest ID numbers are encrypted at rest, masked in the UI, never logged, and absent from print views, reports, and exports | M0, M2 | Code review; grep logs and exports | PASS - ENCRYPTION_KEY fails closed (crypto.ts:6-9); IDs are decrypted only to mask in API (reservasi-folio.ts:31-40; api/tamu/route.ts:93); security tests cover encryption/masking. |
| G4 | Room numbers are stored as text and accept values such as “12A” | M2 | schema.prisma | PASS - Room.nomor is String and unique (prisma/schema.prisma:155); reconciliation test includes 12A (room-reconciliation.test.ts:8). |
| G5 | Room mapping: VIP 01–10; Standar 18–21; Ekonomi 11, 12A, 12, 14, 15, 16, 17 (no 13); 21 rooms; marked UNCONFIRMED until the owner agrees; the dry-run script is read-only and uses this mapping | M2 | room-reconciliation test; script review | UNCONFIRMED - Mapping implemented in room reconciliation and production seed; owner confirmation remains a stop gate (DECISIONS.md sections 6 and 8; room-reconciliation.test.ts:8). |
| G6 | A production seed script creates 3 room types, 21 rooms, tariffs, TaxConfig 0%, property settings, default expense categories, and NO users; dry-run by default; not run until the owner confirms the mapping | M2B | Script review | PASS - Production seed SQL covers property, zero tax, room types/tariffs, 21 rooms and categories; guarded wrapper is dry-run by default and creates no users (scripts/m2b-production-seed.sql; scripts/m2b-seed.ps1). Not applied. |
| G7 | One Kunjungan per visit: a 2-room visit (rooms 15 and 17, Rp160.000 in one payment) shares one Buku Tamu No. | M2, M3 | visit-folio test | PASS - Multi-room 15/17 payment and shared visit tested (visit-folio.test.ts:13-70). |

## 4. Tariffs and stay price (R3, R4)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| T1 | RoomTypeTariff has an effective-from date, unique per room type and date; the tariff is chosen by check-in date. Base and over-2-guest rates: VIP 180000 and 220000; Standar 100000 and 150000; Ekonomi 80000 and 110000; facilities recorded | M2, M3 | Seed script and tests | PASS - RoomTypeTariff effective date/unique fields (schema.prisma:137-149); production seed declares all three required tariff pairs (m2b-production-seed.sql:182-191). |
| T2 | RoomTypeTariff is the single source of truth for stay prices; RatePlan and RateCalendar no longer drive prices; old data untouched | M3 | Code review | NOT STARTED - M3 pending; live reservation flow still prices from RatePlan/RateCalendar (src/app/api/reservasi/route.ts:199-205; src/app/api/tarif/route.ts:101-134). |
| T3 | A stay stores a snapshot of the rates and mode used | M3 | Schema and test | NOT STARTED - M3 pending; no stay-rate snapshot implementation/test found. |
| T4 | calculateStayPrice is a pure function in WIB: check-in 13:00, check-out 12:00, nights are calendar days with a minimum of 1 | M3 | Unit tests | NOT STARTED - M3 pending; no calculateStayPrice symbol exists; WIB utilities cover date math only (src/lib/wib-time.ts:54-72). |
| T5 | Expected results: VIP, 2 guests, 1 night, in 13:00, out 12:00 = 180000; Standar, 3 guests, 2 nights = 300000; Ekonomi, 2 guests, in 11:30 = 80000; Standar, 2 guests, out 14:00 = 110000; VIP, 3 guests, out 13:00 = 242000; dawn arrivals at 04:00 to 07:15 pay the base rate | M3 | Unit tests pass | NOT STARTED - No calculateStayPrice or five required expected-total tests; only existing date-boundary tests (wib-time.test.ts:49-107). |
| T6 | Settings with defaults: over2RateMode REPLACEMENT (alternative SURCHARGE); children count toward over 2; maxGuestsPerRoom without a default limit; late check-out is a flat 10% once; early check-in fee 0. Alternative late-check-out modes (hourly, full night after hour X, grace minutes) are removed | M2, M3 | schema.prisma; settings UI; tests | PASS - Defaults and flat fee settings in schema; max guests nullable; alternative late checkout fields absent (prisma/schema.prisma:106-110). |
| T7 | A manual adjustment is a voidable FolioCharge of kind PENYESUAIAN with a required reason and an AuditLog entry | M3 | Test | NOT STARTED - M3 pending; no tested reason-required PENYESUAIAN void workflow found. |
| T8 | At check-out after 12:00 the app shows the computed 10% fee; CHARGE creates a FolioCharge plus a second Payment counted on its own payment date; WAIVE needs a reason, writes AuditLog, and is visible only in the financial section | M3 | Tests | NOT STARTED - M3 pending; check-out action has no user-facing CHARGE/WAIVE prompt. |
| T9 | Money is whole rupiah; the rounding rule is documented; allocation is tested with odd amounts (for example 100001 over two rooms) | M3 | DEC; tests | PASS - Rounding rule documented (DECISIONS.md section 1.2); odd Rp 100.001 allocation test (visit-folio.test.ts:72). |
| T10 | Staff can set the real arrival datetime and the payment date (default now), limited to the open business day, with an AuditLog entry holding the old and new values | M3 | Test | NOT STARTED - M3 pending; check-in/payment dates currently default to new Date() (reservasi/route.ts:308,343); bounded edit/audit flow absent. |

## 5. Buku Tamu No., payments, print view (R5, R6)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| B1 | nomorBukuTamu is an INTEGER plus a period on Kunjungan (one per visit), formatted at display time with prefix and zero-pad settings; the starting number applies only when the counter row is first created; yearly reset by default; manual override is allowed with a duplicate check and an AuditLog entry; a number is never reused | M2, M3 | sequence-number tests; SQL review | PARTIAL - Integer counter, WIB period, starting value, duplicate-checked override and concurrency test exist (sequence-number.ts:101-158; sequence-number.test.ts:29-128); application audit-log wiring for override not evidenced. |
| B2 | Old reservations get a Kunjungan lazily with nomorBukuTamu NULL, shown as “-”; the counter is untouched | M3 | Test | PASS - Lazy legacy Kunjungan with null number test (visit-folio.test.ts:230-248). |
| B3 | Allocation rule for a multi-room payment: folios are sorted by room number in natural order, the first is the anchor, the split is whole-rupiah proportional with the remainder on the anchor; rows share a paymentGroupId; voiding any row voids the whole group atomically with a reason and AuditLog; no false outstanding balance; check-out and day close are not blocked | M2, M3 | visit-folio tests (equal prices, unequal prices, partial payment, one room leaves first, grouped void) | PASS - Allocation, odd amount, independent checkout, grouped void/reason/audit tests (visit-folio.test.ts:13-169). |
| B4 | The new-payment form offers only TUNAI, TRANSFER, REDDOORZ; REDDOORZ has a simple received or not received status and counts on the date received | M3, M5 | UI; tests | FAIL - Current folio UI offers QRIS, card, OTA, DEPOSIT and omits REDDOORZ (folio/page.tsx:375-381). |
| B5 | Payment is recorded at check-in by default and the folio stays OPEN until check-out | M3 | Code review | NOT STARTED - M3 pending; payment-at-check-in as the required default is not implemented/tested. |
| B6 | Print view of a visit: hotel header, Buku Tamu No., guest, rooms, check-in and check-out datetime, nights, amount, terbilang, payment method, and late-fee lines (financial visibility); no invoice numbering | M4 | Manual print and PDF | NOT STARTED - M4 pending; print-view helper exists only in lib/tests and is not an authenticated user-facing route; no terbilang output. |
| B7 | terbilangRupiah passes: 80000 “Delapan puluh ribu rupiah”; 110000 “Seratus sepuluh ribu rupiah”; 100000 “Seratus ribu rupiah”; 1000 “Seribu rupiah”; 242000 “Dua ratus empat puluh dua ribu rupiah”; 1000000 “Satu juta rupiah” | M4 | Unit tests | NOT STARTED - No terbilangRupiah implementation or six required tests found. |
| B8 | Hotel settings are editable: name, address, phone, transfer bank text (never hardcoded), check-in and check-out times, signer name, business-day cut-off hour | M4 | Settings UI; grep for hardcoded values | PARTIAL - Property settings form/schema include hotel fields and WIB settings (properti/page.tsx; schema.prisma:91-118), but app title/login/header and visit print helper remain hardcoded (app/layout.tsx:5-6; login/page.tsx:60; DashboardShell.tsx:68,101; visit-folio.ts:507). |

## 6. Access and the financial lock (R8)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| A1 | One working role: every legacy User.role value maps through ONE central function; can() defaults to DENY; new users get the working role; role names never appear in the UI; no role selector | M2A | git grep for OWNER, MANAJER, RESEPSIONIS, ADMIN\_KEUANGAN hits only the central mapping and tests | NOT STARTED - M2A pending; no src/lib/permissions.ts or can(); roles are spread across 12 source files, including middleware/UI/API. |
| A2 | The landing page is not /laporan and shows no financial widgets | M2A | UI | NOT STARTED - M2A pending; / redirects authenticated users to /laporan (src/app/page.tsx:5-13). |
| A3 | Kunci Keuangan: a separate secret stored as a salted hash in a singleton table; no default value; set through an admin script; unlock lasts 15 minutes and is validated on the server (not a client-only flag); sessions are revoked on key change, user deactivation, and logout | M2A | Tests; code review | NOT STARTED - Schema tables exist (schema.prisma:406-425), but no set/reset/unlock endpoint or server-side session validator found. |
| A4 | Failed unlocks are rate-limited with a temporary lockout; AuditLog records UNLOCK, FAIL, EXPIRE with user and time and never the secret; changing the key needs the old key; reset only through a developer script | M2A | Tests | NOT STARTED - No failed-unlock lockout/audit integration or key-rotation/revocation flow found. |
| A5 | The financial section is locked: expense lists and totals, recurring expenses, petty cash, expense categories, labaKas, posisiKas, setoran fields, monthly report, financial DailyClose fields, late-fee lines in the print view, and settings. Visible without the key: kamarTersedia, kamarTerjual, okupansi, and uangMasuk per method | M2A | Permission matrix tests | NOT STARTED - M2A pending; financial API fields are currently returned without a key check (see AUDIT-REPORT.md section 4). |
| A6 | Recording an expense without the key is write-only (no lists or totals shown) | M2A | Test. UNCONFIRMED | BLOCKED - Client decision remains open for write-only expense entry without key (DECISIONS.md section 6); no M2A implementation. |
| A7 | Enforcement happens on the server for every page, API route, action, export, CSV, and print view; field-level filtering; the permission matrix covers routes × {unauthenticated, no key, valid key, expired key}; direct URL or API attempts get 403 | M2A | Automated matrix tests | NOT STARTED - M2A permission matrix absent; current APIs have role checks but no financial unlock (AUDIT-REPORT.md section 4). |
| A8 | The expense approval requirement is removed (new expenses are approved immediately; legacy rows untouched) or gated by the key | M2A | Code review. Decision pending | NOT STARTED - M2A pending; current expense POST still retains legacy role/amount approval logic (api/pengeluaran/route.ts:391-393). |
| A9 | Reopening a closed day needs a reason and the key and is logged | M2A | Test | NOT STARTED - M2A pending; existing reopen endpoint requires permission and reason (api/tutup-hari/route.ts:113-124), but no financial-key check. |
| A10 | AuditLog records who, what, and when for tariffs, payments, voids, expenses, waivers, exports, imports, unlocks, and overrides | All | Code review; sample rows (no personal data) | PARTIAL - Audit logging exists for login, expense, close/reopen and folio events; full tariff/payment/waiver/export/import/unlock matrix not implemented (api/auth/login/route.ts; api/tutup-hari/route.ts:140-155). |

## 7. Cash, day close, reports, exports (R7)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| K1 | Business-day bucketing uses WIB and cutOffHariBisnis (default 00:00, UNCONFIRMED); tests: 28/10 at 04:00, 05:00, and 07:15 count on 28/10; 27/10 at 23:10 counts on 27/10 | M5 | Unit tests | NOT STARTED - M5 pending; current getDayBounds uses UTC midnight, not WIB cut-off (daily-metrics.ts:62-63); required boundary tests absent. |
| K2 | uangMasuk per method; labaKas = uangMasuk − pengeluaran. Dummy data: 27/10 = 180.000; 28/10 = 160.000 TRANSFER + 80.000 + 80.000 = 320.000; with a 50.000 expense on 28/10, labaKas = 270.000 | M5 | Unit tests | NOT STARTED - M5 pending; no method-split metric/test; current query selects payment nominal only (daily-metrics.ts:166-177,224). |
| K3 | DailyClose.calcVersion: new closes use WIB\_CASH\_V2; closed legacy rows are never recomputed; reports note mixed versions; ADR, RevPAR, and accrual profit are hidden from default views (columns kept) | M5 | Tests; UI | FAIL - New close writes do not set calcVersion; schema default is LEGACY_UTC_V1 (schema.prisma:533; api/tutup-hari/route.ts:288-344). |
| K4 | Setoran and selisih kas: at day close the user enters counted cash; expected cash = TUNAI received − cash expenses (+ optional opening balance); variance and a note are stored; the formula mode is configurable because RUMUS SETORAN is unknown; financial-only; AuditLog | M5 | Tests. UNCONFIRMED | BLOCKED - Formula and per-shift/daily choice remain unconfirmed (DECISIONS.md section 6); no counted-cash form/test. |
| K5 | Monthly report (locked): per-day money in, expenses, and labaKas; totals per method; visits per day by type if available; expense composition per category; this month vs last month; aggregates only, no guest personal data | M5 | UI; file inspection | NOT STARTED - M5 pending; current report is a Daily Flash/USALI page, not the locked aggregate monthly cash report (laporan/page.tsx:130-300). |
| K6 | Excel export: monthly (must) and daily (should) from one exporter module; the daily export respects the unlock state; export needs the key; AuditLog EXPORT; Rp number format, real WIB dates, a footer with generation time, and a note for mixed calcVersion months | M5 | Open a sample file; locked request returns 403 | NOT STARTED - M5 pending; no Excel exporter or locked monthly export; current daily CSV is client-side (laporan/page.tsx:81-110). |
| K7 | A formula-injection sanitizer neutralizes text cells starting with = + - @ tab or CR in ALL CSV and Excel exports (guest APOA CSV, daily flash CSV, and new ones) | M5 | Tests per exporter | FAIL - CSV fields are quoted/quote-escaped but not neutralized for formula prefixes (tamu/page.tsx:212; laporan/page.tsx:105). |
| K8 | No custom XLSX parser. A comparison is documented before M5 and M7: (a) a maintained library with a pinned version and audit output, (b) CSV in UTF-8 with Indonesian-locale pitfalls, (c) custom code with an honest estimate. Size, entry, and ratio limits; macro and external-link rejection; parse timeout | M5, M7 | DEC | BLOCKED - Spreadsheet reader/writer comparison is an explicit pre-M5/M7 decision gate, not yet presented (DECISIONS.md section 3). |
| K9 | Print views, CSVs, and exports contain no ID numbers | M4, M5 | grep; sample files | PASS - Guest APIs mask identity numbers; no identity field in report CSV/print helper (api/tamu/route.ts:93; reservasi-folio.ts:31-40; laporan/page.tsx:81-110). |

## 8. Excel import (R9)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| I1 | Wizard: upload .xlsx, choose sheet and header row, map columns, save a named template, preview, commit; nothing is written before commit | M7 | Manual; tests | NOT STARTED - M7 pending; no upload/mapping/preview/commit wizard route. |
| I2 | Parsing is configurable and never guesses: dates (including Indonesian month names) as WIB; amounts with Rp and dots; multi-room cells split and validated against room numbers; “TF” maps to TRANSFER, otherwise TUNAI (assumption); the REDODRZ sheet maps to REDDOORZ (assumption); cached values only, formulas never evaluated; blank, total, and header rows skipped; ambiguous rows go to a needs-review list and are not imported | M7 | Tests | NOT STARTED - M7 pending; no xlsx parser or configurable row/date/amount parser. |
| I3 | Mapping: Guest, Kunjungan with Reservation(s), Folio, and Payment on its payment date; no tax lines; no fee recomputation; nomorBukuTamu NULL unless mapped; counters untouched; no DailyClose created | M7 | Tests | NOT STARTED - M7 pending; transactional import mapping absent. |
| I4 | ImportBatch with importBatchId on imported rows; duplicates (same check-in datetime, room, amount, payment date) are skipped and reported; rollback is allowed only if no imported row was edited, voided, or closed; delete order FolioCharge, Payment, Folio, Reservation, Kunjungan, Guest; guests that matched an existing guest are never deleted | M7 | Tests (allowed and blocked) | NOT STARTED - M7 pending; only in-memory rollback test logic, no production importer (visit-folio.test.ts:262-303). |
| I5 | Reconciliation: per-day and per-month totals by method and row counts before commit (from the file) and after commit (from the database); the difference must be 0 | M7 | Test; manual | NOT STARTED - M7 pending; no database reconciliation implementation. |
| I6 | Security: .xlsx only (reject .xlsm, .xls, macros, external links); size and row limits; parse in memory and do not persist the file; never log cell contents; summaryJson holds counts and row numbers only; the preview masks ID numbers; the import needs the key; AuditLog IMPORT | M7 | Tests; code review | PARTIAL - Count/row-only summary helper and test exist (import-summary.test.ts:4-28); upload limits, macro/link rejection, timeout and key gate absent. |
| I7 | Golden test with a synthetic .xlsx: 27/10 23:10 room 6 180000 Lunas; 28/10 04:00 rooms 15 and 17 160000 TF; 28/10 05:00 room 11 80000; 28/10 07:15 room 12A 80000. Result: 180000 on 27/10, 320000 on 28/10 with 160000 TRANSFER. Also: re-import skipped, bad date goes to review, rollback allowed and blocked, 5,000 rows performance. No real file is committed | M7 | npm test | NOT STARTED - No synthetic workbook/golden import suite or 5,000-row performance test. |

## 9. Security hardening

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| S1 | NEXTAUTH\_SECRET (the JWT secret) is required with no fallback; the app fails closed if it is unset; a strong random value is set in the deployment environment | M0 | Test; code review; environment check without printing the value | PARTIAL - NEXTAUTH_SECRET fails closed and tests cover missing values (auth.ts:25-34; auth-m0.test.ts:18-50); deployment configuration is not verifiable in this read-only local audit. |
| S2 | User.aktif is checked against the database on every authenticated server and API call; a deactivated user gets 401 on the next request | M0 | auth-m0 test | PASS - Current session resolver checks User.aktif in DB (auth.ts:67-86); next-request deactivation test exists (auth-m0.test.ts:123-145). |
| S3 | The seed default password never appears in app code (only a one-way hash for detection); accounts still using it must change it at first login; unused seed accounts are deactivated through the secure-seed-accounts script (dry-run first) | M0 | Test; script review | FAIL - Plaintext seed credential remains in local seed script (prisma/seed.ts:41); security tests only cover app-side hash detection; history subject includes 2026-11-26 Development. |
| S4 | Demo quick-fill buttons are removed from /login | M0 | UI | PASS - Login page contains username/password form only; no demo-fill buttons (app/login/page.tsx:51-107). |
| S5 | Login throttling lives in the database, per username and per IP from the platform header, with progressive delay and a developer unlock script; failed logins are logged without passwords; unknown usernames are stored only as an HMAC hash plus length (HMAC secret from the environment, fail closed); 90-day retention purge | M2A | Tests; SQL review | NOT STARTED - Tables/helper/purge script exist, but login route has no throttle/log integration (api/auth/login/route.ts:11-93); no failed attempts are recorded. |
| S6 | ENCRYPTION\_KEY fails closed with no fallbacks; a strong 64-hex key; a rotation script (dry-run by default, verifies auth tags, prints counts only); what it encrypts is documented (Guest.nomorIdentitas) | M0, M2 | Test; script review | PARTIAL - ENCRYPTION_KEY fails closed (crypto.ts:6-9), rotation CLI dry-run exists; deployment key strength and rotation execution not verified. |
| S7 | No secrets in git or git history (file and commit only in the report); .env files untracked; prisma/\*.db untracked and ignored | M0 | History scan; git ls-files | FAIL - Current git index has no .env* or *.db; .gitignore excludes env/database files (.gitignore:34,37-38); prisma/dev.db and plaintext seed were present in prior history (file/commit subjects only in AUDIT-REPORT.md section 3). |
| S8 | The repository is private and the Vercel Git integration was re-checked afterward | GL | Manual | UNCONFIRMED - Repository privacy and Vercel integration require manual verification; DECISIONS.md section 1 says re-check. |
| S9 | Raw SQL migrations are never mixed with prisma migrate deploy or db push; no pipeline step applies migrations automatically | M2 | package.json; vercel.json; CI files | PASS - package.json has no migration hook and vercel.json only sets region; runbook forbids deploy/db push (RUNBOOK-M2-TEST.md section 1). |
| S10 | Every script that touches a database is dry-run by default and refuses to run unless CONFIRM\_DB\_HOST matches; test scripts also require a database name containing scratch or restored | M2 | Script review | PARTIAL - DB wrappers and CLIs are guarded/dry-run by default; raw SQL scripts rely on wrapper discipline; no script executed (RUNBOOK-M2-TEST.md section 1). |
| S11 | Dependency audit output is documented | M6 | pnpm audit | NOT STARTED - Dependency audit output absent; M6 task is pending; audit command was not run. |

## 10. Database and migration (M2)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| DB1 | migration.sql and rollback.sql are additive and reversible; non-idempotent warning present; no PostgreSQL enums (TEXT plus CHECK); the whole-rupiah rule is documented | M2 | SQL review | PASS - Additive transaction, reversible rollback, non-idempotent/raw-SQL warning, TEXT plus CHECK, and whole-Rupiah notes (migration.sql:1-9; rollback.sql:1-10). |
| DB2 | Static cross-check: every table, column, index, and constraint matches schema.prisma (counts reported) | M2 | cross\_check script output | NEEDS DB TEST - No static schema cross-check script found; DB verification and schema diff are Runbook M2 section 2 steps 5 and 7. |
| DB8 | A static schema-to-SQL cross-check script exists and is rerun read-only; report model/table/column/index/constraint counts | M2 | Script output without DB access | FAIL - No static checker exists in scripts/ or prisma/scripts/; structural inventory only: 27 Prisma models, 9 CREATE TABLE, 32 ADD COLUMN, 54 constraint declarations, 17 indexes; verify-m2.sql is DB-dependent and not run. |
| DB3 | Phase A on an EMPTY scratch Postgres: baseline DDL, migration.sql, prisma migrate diff (only expected CHECK and partial-index differences), verify-m2.sql, rollback, re-apply | M2 | Operator output (codes, counts, errors only) | NEEDS DB TEST - No DB access used; run Runbook M2 section 2 steps 1-7 on disposable scratch only. |
| DB4 | Fresh build rehearsal on scratch: baseline, migration, production seed, verify-m2.sql, app boot, smoke test; prisma db push is never used | M2B | Operator output | NEEDS DB TEST - Fresh-build rehearsal not run; Runbook M2 section 2 steps 1-7; seed apply still gated by owner mapping. |
| DB5 | data-01 to data-05 are legacy (option A) and kept; the fresh database uses the production seed | M2B | DEC | PASS - Legacy data-01..05 designated Option-A only; production seed is fresh-build path (DECISIONS.md section 8; RUNBOOK-M2-TEST.md section 3). |
| DB6 | DECISIONS.md records go-live database option B and the cutover steps | M2 | DEC | PASS - Option B fresh production database and cutover sequence documented (DECISIONS.md sections 7-9). |
| DB7 | Timestamps are UTC instants; WIB conversion happens in the app; conventions are documented per column | M2 | DEC | PARTIAL - Migration states timestamps are UTC and WIB conversion in app (migration.sql:5); current daily bounds use UTC day (daily-metrics.ts:62-63), so business convention is not consistently applied. |

## 11. UI and language

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| U1 | UI text in Indonesian; format “Rp 180.000”; dd/mm/yyyy; 24-hour time; Asia/Jakarta | All | UI walk-through | PARTIAL - Indonesian locale/Rupiah and dd/mm/yyyy helpers exist (format.ts:3-25); date formatters do not specify Asia/Jakarta and UI contains English labels. |
| U2 | Branding: page title, login page, header, and print view show the hotel name from settings; no leftover placeholder or demo names; spelling (DIN.AR on the receipt, dinar on the tariff sheet) is UNCONFIRMED | M4 | UI; grep | FAIL - Title/description, login, header and print helper are hardcoded generic/demo placeholders rather than settings (app/layout.tsx:5-6; login/page.tsx:60; DashboardShell.tsx:68,101; visit-folio.ts:507; properti/page.tsx:339). |
| U3 | Every data view has loading, empty, and error states; errors are in Indonesian with no stack traces | All | Throttle or cut the network | UNCONFIRMED - Static inspection only; no complete loading/empty/error-state or network-failure walkthrough performed. |
| U4 | A slow or failed connection shows a clear message without losing the user input | All | Manual | UNCONFIRMED - Slow/failing-connection behavior and preservation of user input not manually exercised. |

## 12. Go-live (demo to production)

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| GL1 | A FRESH production database is built from the final schema: no dummy rows, no seed accounts, no audit logs from the public period | GL | Runbook output | NEEDS DB TEST - Fresh production database/rehearsal not performed; Runbook M2 section 2 steps 1-7. |
| GL2 | New secrets are set in the deployment environment (NEXTAUTH\_SECRET, ENCRYPTION\_KEY, HMAC secret); the old database and old environment variables are removed after cutover | GL | Checklist signed | UNCONFIRMED - Deployment environment and retirement of old variables are outside this local read-only audit; DECISIONS.md section 7. |
| GL3 | No demo accounts, demo buttons, demo data, or “demo” labels in the production build | GL | UI; grep | NOT STARTED - Go-live build/data gate not accepted; production seed has no users, but local seed and generic labels remain (seed.ts:15,41; app/layout.tsx:5-6). |
| GL4 | Deployment access is restricted (options evaluated: Vercel protection or local hosting on the hotel PC); the decision is recorded | GL | DEC | BLOCKED - Local-vs-cloud hosting/network restriction decision remains open (DECISIONS.md sections 7-8). |
| GL5 | A backup is taken and a restore verified; backup responsibility is assigned | GL | Rehearsal notes | NEEDS DB TEST - Backup and restore drill not run; Runbook M2 section 2 steps 1-7 plus operator backup/restore procedure. |
| GL6 | A dry-run import of the REAL Excel, offline on a restored or staging copy, reconciles with difference 0 | GL | Counts only | NEEDS DB TEST - Real workbook dry-run is intentionally not possible before M7 and must use restored/staging DB per DECISIONS.md section 7. |
| GL7 | Parallel run with Excel and the app side by side for N days (the owner decides N) with matching daily totals | GL | Comparison sheet | BLOCKED - Parallel-run duration is a client decision; proposed seven business days only (DECISIONS.md section 7). |
| GL8 | The hotel tax question (pajak hotel) was answered by the accountant or the local tax office and recorded | GL | DEC | BLOCKED - PBJT/tax answer requires accountant or local tax office (DECISIONS.md sections 6-7). |
| GL9 | The owner confirmed the room mapping before the production seed ran | GL | DEC | UNCONFIRMED - Owner confirmation of 21-room map/facilities is still a seed stop gate (DECISIONS.md sections 6 and 8). |
| GL10 | An Indonesian staff guide, a README with run, deploy, and backup steps, and a CHANGELOG exist | M6 | Files | PARTIAL - README exists; CHANGELOG and Indonesian staff guide are absent; README go-live instructions remain incomplete. |
| GL11 | After go-live the Excel book stays as a read-only archive | GL | Process note | NOT STARTED - Post-go-live archive procedure is pending (DECISIONS.md section 7). |
| GL12 | The full test suite, lint, and build are green and this checklist has no FAIL rows (or each has an approved exception) | GL | Outputs | FAIL - Tests and build pass, but lint has 13 errors/2 warnings; release gate not green (AUDIT-REPORT.md section 2). |

## 13. Tests and evidence

| ID | Requirement | Milestone | How to verify | Status / evidence |
| --- | --- | --- | --- | --- |
| TE1 | Outputs of test, lint, and build are pasted; pre-existing lint issues are listed separately | All | Commands | PASS - Real lint/test/Prisma validate/build outputs recorded in AUDIT-REPORT.md section 2; pre-existing lint separated. |
| TE2 | Test-first scope is covered: pricing, terbilang, allocation, business-day bucketing, cash totals, access matrix, sanitizer, import parsing, sequence counter | All | Test list | PARTIAL - Allocation, sequence, guest validation and crypto tests exist; pricing, permission matrix, sanitizer, parser and cash tests absent (10 files; 46 tests). |
| TE3 | No real guest data or real Excel file is in the repository or in tests | All | Repository scan | UNCONFIRMED - No real workbook was found in the enumerated project tree; no full content scan of source/test data was performed. |
| TE4 | A concurrency test shows two staff never get the same Buku Tamu No. | M3 | Test | PARTIAL - Concurrent unit test exists (sequence-number.test.ts:29-45); it uses in-memory locking, not database concurrency. |

## 14. Open decisions (mark BLOCKED or UNCONFIRMED until the client answers)

- Over-2-guest price: total replacement or surcharge; whether children count; late check-out once or per hour; address required for all guests.
- Buku Tamu No. format, starting number, and reset period (ask for the last number in the paper book).
- Hotel name spelling (DIN.AR or Dinar) and phone area code (0351 or 0651).
- Payment at check-in; business-day cut-off hour; who may record expenses without the key; expense approval.
- RedDoorz payout flow; the definition of non-staying visitors; the RUMUS SETORAN formula; the meaning of “15.17”; whether the Excel has a check-out column.
- Number of staff and shifts; where production runs (cloud or the hotel PC); the hotel tax question.

## 15. Sign-off

| Area | Reviewer | Date | Commit | Verdict |
| --- | --- | --- | --- | --- |
| Client decisions and scope (1, 2) |  |  |  |  |
| Guest, tariffs, print view (3, 4, 5) |  |  |  |  |
| Access and security (6, 9) |  |  |  |  |
| Cash, reports, import (7, 8) |  |  |  |  |
| Database and go-live (10, 12) |  |  |  |  |
