# M2A Plan — Central Access and Kunci Keuangan

Status: **Plan only. No application code or database changes are part of this stage.** Begin implementation only after the owner confirms the Phase A M2 rehearsal has passed.

## 1. File list and order of work

Implement in small, testable groups; keep every access decision on the server.

1. **Permission contract:** add `src/lib/permissions.ts`; update `src/lib/auth.ts`, account creation in `src/app/api/users/route.ts` and `src/app/api/users/[id]/route.ts`, `src/middleware.ts`, and role-dependent checks in `src/components/DashboardShell.tsx`, `src/app/login/page.tsx`, `src/app/ganti-password/page.tsx`, and `src/app/(dashboard)/users/page.tsx`.
2. **Financial-key primitives:** add `src/lib/financial-unlock.ts` and `src/lib/financial-fields.ts`; add `src/app/api/financial-key/unlock/route.ts`, `src/app/api/financial-key/session/route.ts`, and `src/app/api/financial-key/change/route.ts`; add `scripts/manage-financial-key.ts` for initial set and developer reset; update `src/app/api/auth/logout/route.ts` and `src/app/api/users/[id]/route.ts` to revoke unlock sessions. Reuse `bcryptjs`, Prisma, and the existing schema models; do not persist a raw key or unlock token.
3. **Server enforcement and response filtering:** update these existing API handlers:
   - `src/app/api/audit/route.ts`
   - `src/app/api/auth/change-password/route.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/logout/route.ts`, `src/app/api/auth/me/route.ts`
   - `src/app/api/folio/route.ts`, `src/app/api/folio/[id]/route.ts`, `src/app/api/folio/[id]/charge/route.ts`, `src/app/api/folio/[id]/payment/route.ts`
   - `src/app/api/kamar/route.ts`, `src/app/api/kamar/[id]/route.ts`, `src/app/api/laporan/route.ts`
   - `src/app/api/pengeluaran/route.ts`, `src/app/api/pengeluaran/[id]/route.ts`, `src/app/api/properti/route.ts`
   - `src/app/api/reservasi/route.ts`, `src/app/api/reservasi/[id]/route.ts`, `src/app/api/tamu/route.ts`, `src/app/api/tamu/[id]/route.ts`
   - `src/app/api/tarif/route.ts`, `src/app/api/tarif/[id]/route.ts`, `src/app/api/tutup-hari/route.ts`
   - `src/app/api/users/route.ts`, `src/app/api/users/[id]/route.ts`

   Add field-filter and route tests in `src/lib/__tests__/` and the existing route-test convention. Reuse one server authorization/response-filter helper rather than implementing page-specific checks.
4. **Login throttling and failed-login records:** add `src/lib/login-throttle.ts`; update `src/app/api/auth/login/route.ts` to use the database throttle, `LoginAttemptLog`, and the existing `src/lib/unknown-username-hash.ts`. Reuse the existing purge CLI; add a separate developer-only unlock/reset operation only if required by the agreed operational procedure.
5. **UI, exports, and print:** change `src/app/page.tsx`, `src/app/(dashboard)/layout.tsx`, `src/components/DashboardShell.tsx`, `src/app/login/page.tsx`, `src/app/ganti-password/page.tsx`, and the dashboard pages `reservasi`, `folio`, `kamar`, `tamu`, `tarif`, `pengeluaran`, `tutup-hari`, `laporan`, `properti`, and `users`. Remove role names/selectors/badges; make financial widgets and print/export controls reflect server responses. Add a server-authorized visit print page at `src/app/kunjungan/[id]/print/page.tsx` and server export handlers under `src/app/api/exports/`; do not rely on a client-only boolean or an unguarded download URL.
6. **Tests and review:** add focused tests such as `src/lib/__tests__/permissions.test.ts`, `financial-unlock.test.ts`, `financial-fields.test.ts`, and `login-throttle.test.ts`; run focused tests, lint, and build. Only after the owner confirms Phase A, run any DB-backed test using a local disposable scratch DB and the existing `CONFIRM_DB_HOST` guard.

No Prisma schema changes are planned initially: M2 already provides `FinancialSecurityConfig`, `FinancialUnlockSession`, `LoginThrottle`, and `LoginAttemptLog`. If implementation demonstrates a missing persisted invariant, stop and get approval before proposing a schema/migration change.

## 2. One working role and permission contract

- Map every supported legacy value (`OWNER`, `MANAJER`, `RESEPSIONIS`, `ADMIN_KEUANGAN`) centrally to one internal `STAFF` role. Unknown or absent role values map to no role and are denied. New accounts are created as `STAFF`; role labels, selectors, and badges are removed from the UI.
- Contract: `can(user, permission): boolean`. It returns `false` for a missing user, inactive user, unmapped role, unknown permission, or any permission not explicitly granted. There is no permissive fallback; **default is DENY**.
- Keep ordinary operational permissions separate from the financial key. A mapped, active staff member can use allowed operational functions; `can()` does not itself imply that financial information is unlocked.
- Landing page: authenticated users go to `/reservasi`, which shows operational reservation/room information and no financial widgets. Login returns to that neutral landing page rather than role-specific destinations.

## 3. Kunci Keuangan lifecycle

### Set, change, and reset

- Store only a salted password hash in `FinancialSecurityConfig.keyHash`; never seed a default key. Initialize it through a one-time operator/developer CLI (`scripts/manage-financial-key.ts set`) that prompts without echoing input and prints neither the key nor hash.
- A normal key change requires an authenticated active user and the current key. Verify the old key, hash the replacement with the existing password-hashing library, then in one transaction update the config and revoke every non-revoked `FinancialUnlockSession`.
- Provide a separate break-glass `reset` CLI path for a developer/operator. Require the exact scratch/production target confirmation appropriate to the approved operating procedure, prompt for a new key, record the operator and timestamp, revoke all sessions, and never print the key. Do not add a web reset route.
- Failed key attempts use a temporary lockout backed by `FinancialSecurityConfig.failedAttempts` and `lockedUntil`. Lockout updates must be atomic so concurrent attempts cannot bypass the threshold.

### Unlock token and server validation

- Require an ordinary authenticated user before unlocking. Generate a cryptographically random, high-entropy opaque token; return it only in a `Secure`, `HttpOnly`, `SameSite=Strict` cookie, scoped to the app. Persist only a SHA-256 token hash in `FinancialUnlockSession.tokenHash`; do not use local storage or a client boolean as authorization.
- Set `expiresAt` to 15 minutes after server time. For every financial API, page data loader, export, and print request, validate the cookie hash against the DB row and verify: row exists, `revokedAt` is null, `expiresAt` is in the future, the user remains active, and the user still satisfies `can()`. Missing, malformed, expired, revoked, or mismatched sessions fail closed.
- On expiry, reject the request and record `EXPIRE` once using `expiredAuditLoggedAt`; clear the cookie. On logout, revoke that token's row and clear the cookie. On user deactivation, revoke every session for that user. On key change/reset, revoke all unlock sessions.
- Record `UNLOCK`, `FAIL`, and `EXPIRE` with actor/time and safe context only. Never log the key, raw token, or token hash. Do not expose failed-attempt details that distinguish a wrong key from an unconfigured key.

## 4. Route-by-route response matrix

Unauthenticated requests to protected routes return **401**. A logged-in user without a valid financial unlock gets the restricted response below; an expired key is treated exactly like no key and its session is revoked. With a valid unlock, normal permission checks still apply and the response may contain the listed financial fields. Fully financial endpoints return **403** without the key. Mixed endpoints return only allowed operational fields and strip the fields named here.

| API route | Without key | With valid key | Fields stripped without key |
| --- | --- | --- | --- |
| `GET /api/audit` | 403 | Audit rows allowed by ordinary permission | Entire audit payload |
| `POST /api/auth/change-password` | Works for authenticated user, including forced change | Same | No financial fields |
| `POST /api/auth/login` | Public login; throttle applies | Same | Never returns financial data |
| `POST /api/auth/logout` | Revoke unlock session and clear both cookies | Same | No financial fields |
| `GET /api/auth/me` | User identity and `STAFF` capability only | Same | Legacy role names |
| `GET /api/folio` | Operational folio/room/guest status only; financial balances hidden | Full folio/payment data | Charge/payment amounts, methods, balances, late-fee/waiver data |
| `GET /api/folio/[id]` | 403 (folio detail is financially sensitive) | Full authorized folio | Entire response |
| `POST/PUT /api/folio/[id]/charge` | 403 | Charge/void result and updated balances | Entire response |
| `POST/PUT /api/folio/[id]/payment` | 403 | Payment/group result and balances | Entire response |
| `GET/POST /api/kamar` | Room types, rooms, status, availability; no tariff values | Same plus explicitly authorized financial fields, if returned | Tariff amounts and financial totals |
| `PUT /api/kamar/[id]` | Operational room status update only; reject financial changes | Authorized room/type update | Financial fields |
| `GET /api/laporan` | Operational counts only: rooms available/sold, occupancy, and money received per method as permitted | Full financial report | Expenses, profit, cash position, setoran, accrual/USALI and other locked totals |
| `GET /api/pengeluaran` | 403 | Expense lists, categories, recurring items, petty cash and totals | Entire response |
| `POST /api/pengeluaran` | A6 remains an owner decision: recommended write-only entry; if approved, accept the expense and return only an opaque ID/status, never a list/total | Full create result allowed | Amount, category/list, totals and balances in response |
| `PUT /api/pengeluaran/[id]` | 403 | Resolve legacy pending expense with audit record | Entire response |
| `GET /api/properti` | Non-financial property identity/settings only | Full property and tax settings | Bank/transfer text and financial/tax settings |
| `PUT /api/properti` | 403 for financial or property-setting changes | Authorized settings update | Entire response |
| `GET /api/reservasi` | Guest/room/stay status without money values | Full reservation, pricing, payment and fee details | Rate/charge/payment amounts, payment method, balances and late-fee/waiver fields |
| `POST /api/reservasi` | 403 for a priced check-in; no partially-created stay | Create the reservation/visit and return full authorized details | Entire response |
| `GET /api/reservasi/[id]` | Guest/room/stay details only | Full reservation and related stay/payment data | All monetary and payment fields |
| `PUT /api/reservasi/[id]` | 403 for edits that affect stay price, payment, check-out fee or waiver; allow only explicitly non-financial fields | Full authorized update | Monetary fields and payment/waiver details |
| `GET /api/tamu` | Guest profile with identity number omitted; no financial stay data | Same guest profile fields, still masked; authorized related financial data only where necessary | Identity number entirely (not even masked fragments), folio/payment totals |
| `POST /api/tamu` | Create guest; identity number accepted only through encrypted write path and omitted from response | Same | Identity number and any financial fields |
| `GET/PUT /api/tamu/[id]` | Guest profile and non-financial reservation summaries | Full authorized non-identity fields | Identity number entirely; monetary/payment fields |
| `GET/POST /api/tarif` | 403 (rate plans and tariffs are financial settings) | Full authorized rate plans/calendar/room-type tariffs | Entire response |
| `PUT/DELETE /api/tarif/[id]` | 403 | Authorized update/deactivation and audit record | Entire response |
| `GET /api/tutup-hari` | Operational room counts and payment totals per method only | Full close history, cash metrics, expenses and pending checkout detail | Expenses, profit, balances, setoran/counted cash, close financial fields and late-fee amounts |
| `POST /api/tutup-hari` | 403; close/reopen cannot bypass the key | Close/reopen result, reason, audit evidence and full financial values | Entire response |
| `GET/POST /api/users` | User identity/status only, subject to permission; no role values | Same; key is not a substitute for user-management permission | Legacy roles and financial data |
| `PUT /api/users/[id]` | Allow non-financial account maintenance; deactivation revokes that user's sessions | Same; deactivation also revokes sessions | Legacy roles; no key may bypass ordinary permission |

`/api/financial-key/unlock` is authenticated; success sets the HttpOnly cookie and returns only `{ unlocked: true, expiresAt }`. `/api/financial-key/session` returns unlock state and expiry only. `/api/financial-key/change` requires the existing key and is protected by rate limiting. These routes never return a secret, hash, or token.

## 5. Page, export, and print matrix

All pages require the normal authentication/layout checks. A page may render operational structure without the key, but it must not render hidden data fetched earlier or rely on CSS-only hiding. Direct requests to a financial-only page/data endpoint return 403 or a locked state.

| Page/output | Without key | With valid key | Fields/sections hidden without key |
| --- | --- | --- | --- |
| `/` | Redirect to `/reservasi` | Same | No financial widgets |
| `/login`, `/ganti-password` | Login/password change only | Same | No financial data |
| `/reservasi` | Guest/room/stay operations; financial actions prompt for unlock | Full pricing/payment/check-in/out detail | Rates, totals, payment method, balances, late fees |
| `/folio` | Locked state; no balances or print button | Full folio, charge/payment and authorized print action | Charges, payments, amounts, balances, fee/waiver data |
| `/kamar` | Room inventory/status/availability | Same, with authorized tariff data only if needed | Tariffs and money totals |
| `/tamu` | Guest profile; identity number omitted entirely; APOA export excludes the identity-number column | Guest profile remains identity-free; export remains identity-free | All identity-number fragments and financial stay details |
| `/tarif` | Locked state | Rate plans, calendar and tariff editing | Entire financial settings page |
| `/pengeluaran` | Locked state; if A6 is approved, write-only expense form with no list/totals | Lists, recurring expenses, petty cash, categories and totals | Expense list/details, amounts, balances and totals |
| `/tutup-hari` | Operational room counts and payment-method totals only | Full daily metrics, close history, setoran, variance and pending financial detail | Expense, profit, cash, counted-cash, variance, and fee fields |
| `/laporan` | Operational metrics only; no print/export of financial report | Full authorized report/print/export | Expenses, labaKas, posisiKas, setoran, accrual/USALI and financial totals |
| `/properti` | Non-financial property identity only | Property and tax/transfer settings | Bank/transfer, tax and financial settings |
| `/users` | User administration subject to ordinary permission; no role labels | Same; key does not grant user-management permission | Legacy role names and financial details |
| Visit receipt print view | Allowed non-financial receipt fields only; direct request without key omits late-fee/waiver amounts | Full authorized receipt | Late-fee lines and `lateCheckOutWaived*` fields |
| APOA/WNA CSV | Identity-number column is absent, not merely masked; normal guest/export permission applies | Same | Identity numbers; do not re-add masked fragments |
| Daily/monthly report exports | 403 or locked response | Server-generated export with audit event | Entire export until authorized |
| Browser print on folio/report | Locked or operational-only print; never print data the API has stripped | Print only authorized response data | Same fields as the corresponding page/API |

Export and print handlers must perform their own server-side unlock check; opening a page with a valid key does not authorize an unguarded export URL.

## 6. Login throttling and test plan

### Login route design

- Wire the existing `LoginThrottle`, `LoginAttemptLog`, and `unknown-username-hash.ts` into `POST /api/auth/login`. Read the platform-provided client-IP header only; do not trust a caller-supplied forwarding value.
- Apply independent username and IP windows with progressive delay/temporary lockout. Perform read/modify/write atomically; use a generic failure response and comparable password-hash work for unknown usernames to reduce account enumeration.
- Never store a password. For unknown usernames, store only HMAC-SHA256 plus input length; derive the HMAC with `LOGIN_ATTEMPT_HMAC_SECRET` and fail closed if it is missing. Do not store the unknown username verbatim. Keep known-user attempts associated with `userId`; record safe failure reason, success, time, and platform IP only.
- Record failed and successful login attempts without placing username, password, HMAC key, or credentials in logs. Keep the existing retention purge at 90 days and document the operator procedure for clearing a lock.

### Tests

| Test group | Mock/unit coverage | DB required |
| --- | --- | --- |
| Permission matrix: each permission, legacy role mapping, unknown role, missing/inactive user, and default DENY | Yes; pure `can()` tests | No |
| Unlock: correct/wrong key, lockout, 15-minute expiry, malformed/missing cookie, key change/reset revocation, deactivation, logout, and one-time EXPIRE audit | Most validation and route branches with Prisma/hash/clock mocks | Yes for transaction races, unique token-hash persistence, revocation query behavior, and atomic failed-attempt updates |
| Field filtering: each mixed API response, full financial endpoint 403 without key, valid key response, strips identity number entirely, no-key exports and print | Yes; pure response-filter tests plus mocked route tests | No |
| Login throttling: username/IP window, progressive delay, unknown-user HMAC+length, fail-closed missing HMAC secret, generic response, no password in log | Logic and route behavior can use mocked Prisma/clock | Yes for concurrent increments and durable lockout/audit writes |
| UI routes and direct URL/API checks | Component/page tests and mocked `fetch` for locked/expired/no-key states | No, except any test that verifies DB-backed current-user/session resolution |

Any DB-backed suite must use only a **local disposable scratch database**, set `CONFIRM_DB_HOST` to its exact local host, and include a unique database name containing `scratch`. Do not run these tests or connect to any database until the owner confirms Phase A has passed. No production, shared, restored-real-data, or remote DB is allowed for M2A tests.

## 7. Decisions to carry into implementation

- Recommend removing pending expense approval for new expenses: mark each new expense approved by the authenticated working-role user immediately; leave existing rows untouched and keep a keyed, audited path to resolve any legacy pending row. Do not add a new approval workflow.
- Keep recording an expense without the key as an explicit owner decision (A6). If approved, allow only write-only submission with an opaque receipt; never return expense detail/list/total without the key.
- Remove all legacy role names from UI and API payloads after central mapping; do not infer financial unlock from the mapped role.
