# M2A Plan — Central Access and Kunci Keuangan

Status: **Plan only. No application code or database changes are part of this stage.** Begin implementation only after the owner confirms the Phase A M2 rehearsal has passed.

## 1. File list and order of work

Implement in small, testable groups; keep every access decision on the server.

1. **Permission and CSRF contracts:** add `src/lib/permissions.ts` and `src/lib/csrf.ts`; update `src/lib/auth.ts`, account creation in `src/app/api/users/route.ts` and `src/app/api/users/[id]/route.ts`, `src/middleware.ts`, and role-dependent checks in `src/components/DashboardShell.tsx`, `src/app/login/page.tsx`, `src/app/ganti-password/page.tsx`, and `src/app/(dashboard)/users/page.tsx`.
2. **Financial-key primitives:** add `src/lib/financial-unlock.ts` and `src/lib/financial-fields.ts`; add `src/app/api/financial-key/unlock/route.ts`, `src/app/api/financial-key/session/route.ts`, and `src/app/api/financial-key/change/route.ts`; add `scripts/manage-financial-key.ts` for initial set and developer reset plus `scripts/reset-financial-key-lockout.ts` for a developer-only global-lockout reset; update `src/app/api/auth/logout/route.ts` and `src/app/api/users/[id]/route.ts` to revoke unlock sessions. Reuse `bcryptjs`, Prisma, and the existing schema models; do not persist a raw key or unlock token.
3. **Server enforcement and response filtering:** update these existing API handlers:
   - `src/app/api/audit/route.ts`
   - `src/app/api/auth/change-password/route.ts`, `src/app/api/auth/login/route.ts`, `src/app/api/auth/logout/route.ts`, `src/app/api/auth/me/route.ts`
   - `src/app/api/folio/route.ts`, `src/app/api/folio/[id]/route.ts`, `src/app/api/folio/[id]/charge/route.ts`, `src/app/api/folio/[id]/payment/route.ts`
   - `src/app/api/kamar/route.ts`, `src/app/api/kamar/[id]/route.ts`, `src/app/api/laporan/route.ts`
   - `src/app/api/pengeluaran/route.ts`, `src/app/api/pengeluaran/[id]/route.ts`, `src/app/api/properti/route.ts`
   - `src/app/api/reservasi/route.ts`, `src/app/api/reservasi/[id]/route.ts`, `src/app/api/tamu/route.ts`, `src/app/api/tamu/[id]/route.ts`
   - `src/app/api/tarif/route.ts`, `src/app/api/tarif/[id]/route.ts`, `src/app/api/tutup-hari/route.ts`
   - `src/app/api/users/route.ts`, `src/app/api/users/[id]/route.ts`

   The route inventory must cover all 24 existing `src/app/api/**/route.ts` files, the new financial-key routes, and every new print/export route. Add `src/lib/__tests__/m2a-route-inventory.test.ts`: walk `src/app/api` plus all print/export routes (including routes outside `(dashboard)`), normalize route paths and methods, compare them against the permission matrix in §4, and fail if any discovered route has no matrix entry. Also fail if any mutating handler lacks the shared Origin/Host guard. Keep API auth/enforcement tests near route code or in the existing test convention.
4. **Login throttling and failed-login records:** add `src/lib/login-throttle.ts`; update `src/app/api/auth/login/route.ts` to use the database throttle, `LoginAttemptLog`, and the existing `src/lib/unknown-username-hash.ts`. Reuse the existing purge CLI; add a separate developer-only login-throttle unlock/reset operation only if required by the agreed operational procedure.
5. **UI, exports, and print:** change `src/app/page.tsx`, `src/app/(dashboard)/layout.tsx`, `src/components/DashboardShell.tsx`, `src/app/login/page.tsx`, `src/app/ganti-password/page.tsx`, and dashboard pages `reservasi`, `folio`, `kamar`, `tamu`, `tarif`, `pengeluaran`, `tutup-hari`, `laporan`, `properti`, and `users`. Remove role names/selectors/badges; keep operational stay and payment-recording workflows available without the key; gate only financial-section data/actions. In `src/app/(dashboard)/tamu/page.tsx`, remove `exportApoaCsv`, its button, and any related test if one exists; retain nationality and other guest fields. Add a server-authorized visit print page at `src/app/kunjungan/[id]/print/page.tsx` and any report export handlers under `src/app/api/exports/`; do not rely on a client-only flag or an unguarded download URL.
6. **Tests and review:** add focused tests such as `src/lib/__tests__/permissions.test.ts`, `financial-unlock.test.ts`, `financial-fields.test.ts`, `login-throttle.test.ts`, and `m2a-route-inventory.test.ts`; run focused tests, lint, and build. Only after the owner confirms Phase A, run any DB-backed test using a local disposable scratch DB and the existing `CONFIRM_DB_HOST` guard. In M6 documentation, update `README.md` and add the Indonesian staff guide (`docs/PANDUAN-STAF.md`) to say foreign-guest reporting is manual through the official APOA portal; do not provide an APOA CSV workflow.

Other APOA references to update during M2A after the code removal: the export function/button/subtitle in `src/app/(dashboard)/tamu/page.tsx`; the current-source guest-export finding and page/output rows in `docs/AUDIT-REPORT.md`; and G1/K7/K9 in `docs/REQUIREMENTS-CHECK.md`. Keep the WNA/nationality fields and counts; APOA CSV removal does not remove guest nationality data.

M2 already provides `FinancialSecurityConfig`, `FinancialUnlockSession`, `LoginThrottle`, and `LoginAttemptLog`. This review adds only the approved `User.sessionVersion` field to the unapplied M2 schema/migration; any further persisted invariant requires separate approval before proposing a schema/migration change.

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
- Require either at least 10 characters or at least 3 non-empty whitespace-separated words; preserve the entered key exactly and reject it if its UTF-8 encoding exceeds 72 bytes before bcrypt hashing.
- Failed key attempts use a global lockout backed by `FinancialSecurityConfig.failedAttempts` and `lockedUntil`. Five consecutive failures cause a 1-minute lock; the next failed attempt after that lock expires causes 5 minutes, then 15 minutes, then 60 minutes (cap). Attempts during an active lock return the same generic locked response and do not extend the timer. A successful unlock resets both values. Updates must be atomic.
- Add developer-only `scripts/reset-financial-key-lockout.ts` to clear only the global `failedAttempts` and `lockedUntil`, require guarded target confirmation, record a safe audit event, and never change or print the key. Because the key and lockout are global, any staff member can lock everyone out; this accepted availability risk must be monitored through safe audit events.

### JWT session invalidation

- Add `User.sessionVersion Int @default(0)` to the approved, unapplied M2 schema and migration. The DB value is the source of truth; every JWT carries a `sessionVersion` claim, and every authenticated request compares it with the active-user DB read already performed for `aktif`. Missing or mismatched claims fail closed, invalidating older tokens.
- Increment `sessionVersion` transactionally on self-service password change, administrator password reset, and deactivation. Revoke the user's active `FinancialUnlockSession` rows on password change, administrator reset, and deactivation. New users start at version `0`; reactivation does not restore old tokens.

### Unlock token and server validation

- Require an ordinary authenticated user before unlocking. Generate a cryptographically random, high-entropy opaque token; return it only in a `Secure`, `HttpOnly`, `SameSite=Strict` cookie, scoped to the app. Persist only a SHA-256 token hash in `FinancialUnlockSession.tokenHash`; do not use local storage or a client boolean as authorization.
- Set `expiresAt` to 15 minutes after server time. For every financial API, page data loader, export, and print request, validate the cookie hash against the DB row and verify: row exists, `revokedAt` is null, `expiresAt` is in the future, the user remains active, and the user still satisfies `can()`. Missing, malformed, expired, revoked, or mismatched sessions fail closed.
- On expiry, reject the request and record `EXPIRE` once using `expiredAuditLoggedAt`; clear the cookie. On logout, revoke that token's row and clear the cookie. On user deactivation, revoke every session for that user. On key change/reset, revoke all unlock sessions.
- Record `UNLOCK`, `FAIL`, and `EXPIRE` with actor/time and safe context only. Never log the key, raw token, or token hash. Do not expose failed-attempt details that distinguish a wrong key from an unconfigured key.

### First-run bootstrap and fail-closed behavior

- After Phase A passes, the M2 schema is verified on the approved target, and before the first production staff handover, the assigned deployment operator/developer runs `scripts/manage-financial-key.ts set` in a controlled session with the owner/finance lead present. The operator sets a unique key through a no-echo prompt, hands it to the designated finance custodian through the approved secure channel, and records only completion/time/actor—not the key. No default key or automatic bootstrap is allowed.
- Until a key is set, Kunci Keuangan is locked and shows only a generic Indonesian message (for example, “Bagian keuangan terkunci. Hubungi administrator.”). Staff can still log in and perform the no-key workflows in §§4–5. Key setup failure never opens financial data.
- If `FinancialSecurityConfig` or `FinancialUnlockSession` is missing, or a Prisma error prevents reading/updating either table, unlock validation fails closed: the financial section remains locked; financial-only APIs return a generic locked/service-unavailable response, mixed APIs return only their explicitly allowed operational fields, and no response includes SQL details or a stack trace. Log only a safe event/error code server-side.
- If `LoginThrottle` is missing or its Prisma read/write fails, login fails closed with a generic temporary-unavailability response before issuing a JWT; do not fall back to process memory or skip throttling. Existing valid sessions can continue their explicitly allowed operational work until expiry; no new login session is issued until DB throttling is restored.
- Missing, corrupt, or empty key hash means “not configured” and stays locked. Wrong key, expired/revoked session, and DB failure are indistinguishable to the client except for the generic locked message. Never create an unlock session on any such path.
- Use the database UTC clock as the authoritative time for unlock creation and validation. Compare it with the app server UTC clock; if the query fails or skew exceeds 60 seconds, refuse unlock and treat every financial request as locked until corrected. Do not extend existing expiry to compensate for clock skew. The 60-second threshold is the plan default and must be applied consistently in tests.

### CSRF and cookie contract

- Existing `auth-token` cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` only when `NODE_ENV=production` (`src/app/api/auth/login/route.ts:82-85`; refreshed on password change and cleared on logout with the same attributes). Preserve these flags and require HTTPS in production. The financial-unlock cookie is also `HttpOnly` and `SameSite=Strict`, with `Secure` set by the same `NODE_ENV=production` condition.
- Hotel-PC hosting consequence: `http://localhost` works for local development and is treated as a secure context by supported browsers for Secure cookies. A plain-HTTP LAN IP does not support those Secure cookies; LAN access requires HTTPS or a separately approved hosting decision.
- Every mutating API route—including login, password change, logout, unlock, key change, expense write, folio charge/payment/void, check-in/out, day-close/reopen, user changes, and imports—must invoke one shared `requireSameOrigin(request)` guard before doing work. Require a valid `Origin` matching an explicit configured origin allowlist and validate the request Host against that same allowlist; reject missing/opaque/mismatched values with 403. Do not construct trust from an unchecked `Host` or wildcard preview domain. Configure production and approved preview origins explicitly.

## 4. Route-by-route response matrix

The Kunci Keuangan gates the financial section, not daily front-desk operations. Unauthenticated protected requests return **401**. Ordinary authenticated staff may handle guests, stays, check-in/out, individual folios/payments, and receipts without unlocking. With the key, the same staff member may additionally access financial aggregates and restricted actions. An expired, missing, revoked, unconfigured, or uncheckable key is treated as locked. No-key mixed responses retain only the operational fields below; they do not return hidden data or rely on client-side hiding.

| API route | Without key | With valid key | Fields stripped without key |
| --- | --- | --- | --- |
| `GET /api/audit` | 403 generic locked response | Audit log, subject to authentication | Entire audit log |
| `POST /api/auth/change-password` | Works for authenticated user, including forced change | Same | No financial fields |
| `POST /api/auth/login` | Public login; must pass DB-backed LoginThrottle | Same | No financial data; missing throttle table/error returns generic 503 and issues no JWT |
| `POST /api/auth/logout` | Revoke unlock session and clear both cookies | Same | No financial fields |
| `GET /api/auth/me` | User identity and `STAFF` capability only | Same | Legacy role names |
| `GET /api/financial-key/session` | Authenticated lock state only; no secret/hash/token | `unlocked` state and expiry only | Never expose credential material |
| `POST /api/financial-key/unlock` | Authenticated attempt; generic locked/failure response | Success sets HttpOnly cookie and returns `{ unlocked: true, expiresAt }` only | Key is never returned |
| `POST /api/financial-key/change` | 403 without current key; requires old key and CSRF guard | Change key, revoke all sessions, audit safe metadata | Entire mutation; never return key/hash |
| `GET /api/folio` | Individual stay folios, guest/room, amounts due/paid, and payment method | Same plus the list of waived late fees and their reasons | Aggregates and waived-fee list/reasons |
| `GET /api/folio/[id]` | Individual stay folio including amount due/paid and payment method | Same plus authorized waived-fee details | Waiver amount/reason; individual bill is operational |
| `POST /api/folio/[id]/charge` | Record an individual stay charge, including a late fee; return that stay’s amount due | Same | Aggregate reporting |
| `PUT /api/folio/[id]/charge` | 403 | Void charge with reason and audit record | Void action |
| `POST /api/folio/[id]/payment` | Record payment for an individual stay; return that stay’s amount paid/due | Same | Aggregate reporting |
| `PUT /api/folio/[id]/payment` | 403 | Void payment/group with reason and audit record | Void action |
| `GET/POST /api/kamar` | Room types, rooms, status, availability and ordinary room operations | Same | Tariff edits and money aggregates |
| `PUT /api/kamar/[id]` | Update operational room status/type fields only | Same | Financial settings/aggregates |
| `GET /api/laporan` | Today’s room counts and `uangMasuk` per method only | Full daily/monthly reports and aggregates | Expenses, profit, cash position, expected cash, variance, accrual/USALI |
| `GET /api/pengeluaran` | 403 generic locked response | Expense list/details, recurring items, petty cash, categories and totals | Entire response |
| `POST /api/pengeluaran` | Write-only entry; return opaque ID and status only | Entry plus allowed detail | Lists, amounts/details, categories, totals and balances |
| `PUT /api/pengeluaran/[id]` | 403 | Update/resolve expense, with audit record | Entire action |
| `GET /api/properti` | Exactly property name, address, phone, check-in time, check-out time, and late-check-out percentage | Full settings | Bank/transfer text, tax settings, and every other financial setting |
| `PUT /api/properti` | 403 | Edit property settings, tax, transfer/bank text; audit changes | Entire mutation |
| `GET /api/reservasi` | Guest/stay/room details, individual amounts due/paid, payment method and operational status | Same plus financial aggregates and waiver details | Aggregates and waived-fee data |
| `POST /api/reservasi` | Create reservation/visit and perform check-in; include individual stay amounts due/paid | Same plus authorized financial fields | Aggregates and waiver details |
| `GET /api/reservasi/[id]` | Guest/stay/room details and individual bill/payment status | Same plus waiver details | Aggregates and waived-fee details |
| `PUT /api/reservasi/[id]` | Check-in/out and individual stay operations, including charging an applicable late fee | Same plus waive fee/reason | Waivers, waiver reasons and aggregates |
| `GET /api/tamu` | Guest records; preserve nationality and ordinary guest fields; identity numbers remain masked/omitted under the privacy contract | Same | Financial stay aggregates |
| `POST /api/tamu` | Create guest; identity number accepted only through encrypted write path and omitted from response | Same | Identity number and financial fields |
| `GET/PUT /api/tamu/[id]` | Individual guest and non-financial stay details | Same | Financial aggregates and waiver history |
| `GET /api/tarif` | Read-only tariff list for front-desk reference | Same | No key required for list access |
| `POST /api/tarif` | 403 | Create/edit tariffs with audit event | Entire mutation |
| `PUT/DELETE /api/tarif/[id]` | 403 | Authorized update/deactivation and audit record | Entire response |
| `GET /api/tutup-hari` | Today’s room counts and money received per method only | DailyClose financial fields/history, expenses and aggregates | Close history, expected cash, variance, expenses, profit and all financial fields |
| `POST /api/tutup-hari` | Blind close is allowed. On success return exactly HTTP 201 `{ "id": "<opaque DailyClose id>", "status": "CLOSED" }`; do not echo the counted amount or return expected cash, variance, aggregates, or history | Close with full financial detail and audit record; view expected cash/variance and history; reopen with reason | Expected cash, variance, financial history, aggregates |
| `GET /api/users` | 403 generic locked response | User management list, with no unnecessary secrets | Entire list |
| `POST /api/users` | 403 | Create staff account; no role chooser | Entire mutation |
| `PUT /api/users/[id]` | 403 | Manage/deactivate user; deactivation revokes unlock sessions | Entire mutation |

The three financial-key routes above use the same server-side session validator as all protected routes; no page navigation or client-side state grants access.

## 5. Page, export, and print matrix

All pages require normal authentication. Ordinary staff can use front-desk workflows without the key. A page may render operational structure without it, but must not render hidden data fetched earlier or rely on CSS-only hiding. Every print/export route, including those outside `(dashboard)`, calls the shared server auth and unlock helpers; the helper returns only the operational receipt subset without the key and requires unlock for financial reports/exports. Direct URLs do not inherit authorization from page navigation.

| Page/output | Without key | With valid key | Fields/sections hidden without key |
| --- | --- | --- | --- |
| `/` | Redirect to `/reservasi` | Same | No financial widgets |
| `/login`, `/ganti-password` | Login/password change only | Same | No financial data |
| `/reservasi` | Guest/reservation, check-in/out, individual due/paid amounts, payment recording and charged late fee | Same plus authorized financial section | Aggregates, profit, waiver list/reasons |
| `/folio` | Individual folios, due/paid amounts, payment recording and personal stay receipt | Same plus waiver information and void controls | Aggregates, waiver list/reasons, void controls |
| `/kamar` | Room inventory/status/availability | Same, with authorized tariff data only if needed | Tariffs and money totals |
| `/tamu` | Guest profile, nationality and ordinary guest fields; APOA CSV removed | Same; no APOA CSV | Identity numbers per privacy contract; CSV export removed |
| `/tarif` | Read-only tariff list | Tariff editing and audit details | Create/edit/deactivate controls |
| `/pengeluaran` | Write-only new expense form with opaque acknowledgement | Lists, recurring expenses, petty cash, categories and totals | Expense lists/details/amounts/totals |
| `/tutup-hari` | Today’s room counts and receipts per method; staff may close the day with a blind count and sees only `{ id, status: "CLOSED" }` | Expected cash, variance, close fields/history, reopen controls | Expected cash, variance, expenses, profit, close history |
| `/laporan` | Today’s room counts and `uangMasuk` per method only | Full reports, aggregates and financial print/export | Expenses, `labaKas`, `posisiKas`, expected cash, variance |
| `/properti` | Name, address, phone, check-in/out times, and late-check-out percentage only | Property settings, tax and bank/transfer text editing | Bank/transfer text, tax, and all other settings |
| `/users` | Locked | User management | Entire page |
| `/kunjungan/[id]/print` (planned, outside `(dashboard)`) | Shared server auth/unlock helpers allow an authenticated staff member to print an individual guest receipt, including due/paid amount and any charged late-fee line; property header uses only name, address, phone, check-in/out times, and late-check-out percentage | Same operational receipt; financial-only waiver history remains restricted | Bank/transfer text, tax settings, waiver list/reasons, and aggregate financial data; charged receipt line is not hidden |
| `/api/exports/daily`, `/api/exports/monthly` (planned) | Generic locked 403; no report bytes | Server-generated reports with audit events | Entire report export |
| Browser print on folio/report | Folio/receipt prints operational stay details and the safe property fields only; report print contains only today’s allowed operational fields | Authorized financial report print | Same fields as server response |
| APOA/WNA CSV | Removed; foreign-guest reporting is manual through the official APOA portal | Removed | No CSV route, control, or file |

APOA CSV option (a) is decided: remove it because the client did not request it. This removes `exportApoaCsv`, its button, and any related test if found, but keeps nationality and other guest fields. The README and Indonesian staff guide must state that foreign-guest reporting is manual through the official APOA portal. Other exports, including daily/monthly report exports, remain key-gated.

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
| Unlock/key policy: minimum-length and 72-byte boundaries, exact 1m/5m/15m/60m lockout sequence, active-lock behavior, developer reset, 15-minute expiry, key change/reset revocation, deactivation/logout, and one-time EXPIRE audit | Pure policy/route tests with mocked hash, clock, and Prisma responses | Yes for concurrent attempts, atomic lockout updates, reset audit, and durable session revocation |
| Session invalidation: JWT version match/mismatch, missing claim, password change, administrator reset, deactivation, and FinancialUnlockSession revocation | Token and route logic can use mocked active-user queries/Prisma | Yes for persisted version increments, transaction behavior, and unlock-row revocation |
| Field filtering: every mixed API response, exact safe-property allowlist, no-key daily-close response shape, full financial endpoint 403 without key, identity-number stripping, exports and print | Yes; pure allowlist/response tests plus mocked route tests | No |
| Login throttling: username/IP window, progressive delay, unknown-user HMAC+length, fail-closed missing HMAC secret, generic response, no password in log | Logic and route behavior can use mocked Prisma/clock | Yes for concurrent increments and durable lockout/audit writes |
| UI routes and direct URL/API checks | Component/page tests and mocked `fetch` for locked/expired/no-key states | No, except any test that verifies DB-backed current-user/session resolution |
| Route inventory and CSRF coverage: every `src/app/api/**/route.ts`, print/export route, and mutating handler | Filesystem inventory and static route/matrix/guard assertions; no DB | No |

Any DB-backed suite must use only a **local disposable scratch database**, set `CONFIRM_DB_HOST` to its exact local host, and include a unique database name containing `scratch`. Do not run these tests or connect to any database until the owner confirms Phase A has passed. No production, shared, restored-real-data, or remote DB is allowed for M2A tests.

## 7. Decisions to carry into implementation

- Recommendation: remove pending expense approval for new expenses. Mark each new expense approved by the authenticated working-role user immediately; leave existing legacy rows untouched and use only the existing key-gated, audited update for any required legacy resolution. Do not add an approval workflow.
- Record new expenses without the key as write-only submissions with an opaque ID/status acknowledgement; never return expense detail/list/total without the key.
- Day close without the key is allowed as a blind close. Its success response contains exactly an opaque `id` and `status: "CLOSED"`; expected cash, variance, entered amount, and close history remain key-gated. Viewing financial close details or reopening a day requires the key.
- A mistaken expense cannot be corrected without the key. Do not build a separate no-key correction path; the existing expense update route stays key-gated and audited.
- The safe no-key property allowlist is exactly name, address, phone, check-in time, check-out time, and late-check-out percentage. Receipt print uses only those property fields and never bank text or tax settings.
- Use `User.sessionVersion` as the DB-backed JWT revocation counter, incrementing it on password change, administrator reset, and deactivation; revoke the user's financial unlock rows on those events. Add no other session persistence fields without approval.
- Remove all legacy role names from UI and API payloads after central mapping; do not infer financial unlock from the mapped role.
