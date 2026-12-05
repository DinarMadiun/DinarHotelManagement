# Hotel Din.Ar

Hotel Din.Ar is an Indonesian hotel operations app for reservations, guest records, room status, folios, day close, and gated financial reports. All financial authorization is validated by the server; a client-side UI state is not an authorization control.

## Local development

Use Node.js and pnpm from the repository root:

```powershell
pnpm install
pnpm dev
```

Configure required deployment secrets in the environment or your secret manager. Do not commit `.env` files or real secret values. `DATABASE_URL` is used by the app and `DIRECT_URL` by the guarded financial-key operator scripts.

### Security environment variables

- `CSRF_ALLOWED_ORIGINS`: comma-separated, exact origin URLs for approved app hosts, for example `https://hotel.example,https://staff.example`. Each value must be an origin only (scheme, hostname, optional port), with no path or wildcard. Mutating API requests must have a matching `Origin` and `Host`; an unset or invalid allowlist fails closed.
- `LOGIN_ATTEMPT_HMAC_SECRET`: a dedicated 32-byte secret encoded as exactly 64 hexadecimal characters. It is used to HMAC unknown usernames for login-attempt records; it is not the username, password, JWT secret, or financial key. Keep it in the deployment secret manager and do not log or commit it. Login throttling fails closed if it is missing or malformed.

Other deployment secrets, including `NEXTAUTH_SECRET`, `ENCRYPTION_KEY`, and database credentials, must also be set according to the deployment runbook. Never copy production values into this repository.

## Kunci Keuangan operator scripts

Kunci Keuangan is global, is not a staff login password, and is never initialized with a default value. It is valid for a 15-minute server session. Only an authorized operator should run these guarded scripts after confirming the approved database target and following the operational runbook:

```powershell
pnpm exec tsx scripts/manage-financial-key.ts set --actor-id <active-user-id>
pnpm exec tsx scripts/manage-financial-key.ts reset --actor-id <active-user-id>
pnpm exec tsx scripts/reset-financial-key-lockout.ts --actor-id <active-user-id>
```

The scripts require `DIRECT_URL` and an exact `CONFIRM_DB_HOST` match, display the target for confirmation, and require the database name to be typed before proceeding. The key prompt does not echo the key. `set` initializes an unset key; `reset` replaces a configured key and revokes existing unlock sessions. The lockout reset clears only the global failed-attempt lockout; it does not change the key. These scripts make database changes and are not routine local-development commands.

## Foreign-guest reporting (WNA / APOA)

The app does not provide an APOA/WNA CSV export. Guest nationality/WNA fields and on-screen counts remain available. Report foreign guests manually through the official [APOA portal](https://apoa.imigrasi.go.id), following the property's immigration-reporting procedure. Use the guest's original travel document to enter the required information directly in the official portal; do not use an export or treat a masked identity number in the app as the source document.

## Verification

```powershell
pnpm test
pnpm exec tsc --noEmit
pnpm exec eslint src
pnpm build
```

Database-backed tests and operator scripts require explicit owner approval and the guarded target-confirmation procedure. Do not use a production or shared database for local verification.
