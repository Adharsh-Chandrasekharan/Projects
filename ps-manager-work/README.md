# GRINDxGAMING PlayStation Manager — Supabase PostgreSQL

Electron desktop, web and Android application for managing gaming-lounge consoles, live sessions, pricing, billing and the ledger.

## Architecture

- **Database:** Supabase PostgreSQL.
- **API:** Express API in `server/index.ts`. It is deployed either as a Vercel serverless function (`api/index.js`, configured by `vercel.json`) or as a long-running Node.js service.
- **Database access:** The API talks to Supabase through the Supabase Data API (`@supabase/supabase-js`) using the server-only secret key. All reads and writes go through the `public.grindx_execute` PostgreSQL RPC function (or the `app_users` table for account management). The direct `pg`/`DATABASE_URL` adapter has been removed.
- **Clients:** Windows/macOS/Linux Electron desktop, web app and Android Capacitor app. Clients never receive database credentials; they authenticate to the Express API and call it over HTTPS.

> `SUPABASE_SECRET_KEY` (or the legacy `SUPABASE_SERVICE_ROLE_KEY`) bypasses Row Level Security. Keep it only on the API host. Never prefix it with `VITE_` and never include it in a client build.

## 1. Configure Supabase PostgreSQL

1. Open your Supabase project.
2. In **SQL Editor**, run `database/schema-supabase.sql`.
   This creates:
   - `public.playstations` — console identity, type, name and availability.
   - `public.playstationrates` — hourly and half-hourly rates for 1–4 players.
   - `public.sessions` — reservations, active sessions and pricing snapshots.
   - `public.billing` — versioned billing records and edit history.
   - `public.addons` — add-on setup list (name and amount).
   - `public.addons_session` — add-ons attached to a session (name/price snapshots, linked to the session primary key).
   - `public.addons_billing` — add-ons copied to each billing version (linked to the billing primary key).
   - `public.vw_dailybilling` — daily revenue summary.
   - `public.app_users` — API login accounts (owner and partner roles).
   - Row Level Security on every table plus revoked privileges for `anon` and `authenticated`.
3. Run `database/grindx-supabase-rpc.sql`.
   This creates `public.grindx_execute(p_action, p_args)` and restricts table/view access to the server-side service role. Re-run this file after updating the app so the `modify_session` and add-ons actions (`get_addons`, `add_addon`, `update_addon`, `delete_addon`, `add_session_addon`, `remove_session_addon`) are available.
4. Existing installations created before the ledger columns existed can run `database/ledger-migration.sql` first (it preserves existing billing rows). Re-running `schema-supabase.sql` is safe and adds the `app_users` table if it is missing.

The database uses lowercase PostgreSQL identifiers. The RPC maps values to the existing React property names (`PlayStationID`, `HourlyAmount`, etc.) so the UI models are unchanged. Timestamps are stored in India local time (`Asia/Kolkata`).

## 2. Environment variables

Copy `.env.example` to `.env` for local development. Never commit `.env`.

Required API variables:

```env
SUPABASE_URL=https://YOUR-PROJECT.supabase.co
SUPABASE_SECRET_KEY=your-server-only-secret-key
# Or the legacy name: SUPABASE_SERVICE_ROLE_KEY=...

API_ADMIN_USERNAME=admin
API_ADMIN_PASSWORD=use-a-long-unique-password
JWT_SECRET=use-a-random-secret-at-least-32-characters
WEB_ORIGIN=http://localhost:5173,capacitor://localhost,https://localhost,http://localhost
PORT=8080
```

- The first successful login with `API_ADMIN_USERNAME` / `API_ADMIN_PASSWORD` (when no matching `app_users` row exists) migrates that account into `app_users` as the `owner`. After that, the database account and its hashed password are used.
- `WEB_ORIGIN` is a comma-separated list of exact allowed browser origins. Requests without an `Origin` header (for example the Electron main process) are allowed; sandboxed `Origin: null` requests are not.

For the Electron desktop app:

```env
API_BASE_URL=http://localhost:8080
```

For web and Android builds, set the public API URL before building:

```env
VITE_API_BASE_URL=https://YOUR-API-DOMAIN
```

For a Vercel deployment of both web and API, leave `VITE_API_BASE_URL` unset so the web app calls `/api` on the same domain. For Android, always set it to the deployed HTTPS API URL.

The desktop app reads `.env` from the project root in development and `%APPDATA%/PlayStationManager/.env` after installation.

## 3. Run locally

Use Node.js 24 or newer (Capacitor 9 requires Node.js 24+).

```bash
npm install
```

Start the API:

```bash
npm run dev:api
```

Check `http://localhost:8080/health` (public) and `http://localhost:8080/api/health/database` (requires authentication).

Start the web/desktop renderer in another terminal:

```bash
npm run dev
```

## 4. Accounts, roles and login protection

- **owner** — full access, including creating partner accounts and resetting all data.
- **partner** — can manage consoles, sessions and the ledger, but cannot create accounts or reset data.
- On the Admin page:
  - Every signed-in user can change their own password (current password + new password of at least 12 characters).
  - Owners can create new partner accounts (`POST /api/admin/users`).
- Login is throttled in memory: 10 failed attempts per IP or username within 15 minutes returns HTTP 429 with `Retry-After`. Serverless instances do not share memory, so also configure platform-level rate limiting/WAF rules for the deployed API.
- Tokens expire after 8 hours. Web and desktop store the token for the session; Android keeps it in local storage for 4 hours.

## 5. Build and deploy

### Web app (Vercel)

`vercel.json` builds both the API and the web client:

- Build: `npm run build:api && npm run build:web`
- Output: `dist/`
- `api/index.js` wraps the compiled Express app in a Vercel function (`maxDuration` 10 seconds) and rewrites `/health` and `/api/*` to it.

Set the API environment variables in the Vercel project, add the production web origin to `WEB_ORIGIN`, and leave `VITE_API_BASE_URL` unset. The web folder can also be deployed to any static host if `VITE_API_BASE_URL` points at a separately deployed API.

### Standalone Node API

```bash
npm run build:api
npm run start:api
```

Set the same API environment variables on the host.

### Desktop installer

Set `API_BASE_URL` in `.env` to the deployed HTTPS API URL, then:

```bash
npm run build:desktop
```

This runs `vite build` (renderer plus Electron main/preload) and packages the installer with electron-builder into `release/`. Installed copies can override settings in `%APPDATA%\PlayStationManager\.env`.

### Android APK

Set `VITE_API_BASE_URL` to the deployed API URL and run:

```bash
npm run build:mobile
npm run open:android
```

Build from Android Studio, or compile a debug APK from the `android` folder with `gradlew.bat assembleDebug` (use JDK 21 for Capacitor 9). Configure release signing with `ANDROID_KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` and `KEY_PASSWORD` environment variables on the build machine.

Android supports native session alarms with countdown notifications and deep links (`grindxgaming://console/<id>`). Each active session gets its own exact alarm and notification; expiry changes (extended or reduced time) reschedule the same notification, and ended sessions cancel theirs. Sound and vibration are played by the alarm receiver using silent notification channels, so alerts work with the app open, minimized, locked or closed without duplicate system sounds.

## 6. Application functionality

- Add, list, update rates and soft-delete consoles (PS3/PS4/PS5) with console-specific artwork.
- Configure 1-hour and 30-minute group rates for 1–4 players (INR).
- Reserve sessions, manage active sessions (add or remove players, extend or reduce booked time, change players and time together) and end sessions. Modifications recalculate the quote server-side; reducing time never extends the session.
- Configure add-ons (name and amount) on the dedicated Add-ons page. While a session is running, tap an add-on to add one entry to the session, or remove an entry. Saved names/prices stay with the session and bill even if the setup is later edited or deleted.
- End a session to create a billing record; add-ons are copied into `addons_billing` and combined with the PlayStation amount in the ledger. View the ledger with date filters and totals; use the PlayStation and Add-ons checkboxes to choose which amounts/columns and totals are shown (both selected shows combined totals). Edit bills (creates a new linked version, keeping history and copying add-ons unchanged) and soft-delete entries with a reason.
- Responsive interface: desktop sidebar, fixed mobile bottom navigation, mobile ledger cards, full-screen mobile dialogs and prominent timers with Android notifications.
- Reset all console/session/billing/add-on data after typing `RESET ALL DATA` (owner only). User accounts are preserved.
- **Billing basis:** charges are calculated from the **booked duration**, not elapsed wall-clock time. Running past the booked time does not automatically add charges; staff either extend the booking or edit the bill. Ending a session records the booked amount.
- Ledger date filters use the session end time.
- Ledger edits derive discount amount, total and per-person share on the server from gross amount, discount percent and player count; client-supplied derived amounts are ignored.
- PostgreSQL transactions and row locks guard reservation, session changes and billing edits. Partial unique indexes allow only one active session per console and one current billing version per session.

## 7. Security notes

- Keep `SUPABASE_SECRET_KEY`, `API_ADMIN_PASSWORD` and `JWT_SECRET` only on the API host and in a private local `.env`.
- Never add database credentials to `VITE_*` variables, client builds or the Android app.
- Use HTTPS for the deployed API, a long unique administrator password and a random JWT secret.
- Restrict `WEB_ORIGIN` to the exact domains you operate.
- Back up the Supabase database before running reset or schema changes.
- `/api/admin/reset` permanently deletes all console, session and billing records.
- If a credential has ever been committed or shared, rotate it immediately.

## 8. Troubleshooting

**Console list fails after login**
- Confirm `SUPABASE_URL` and `SUPABASE_SECRET_KEY` are set on the API host and that both SQL scripts were run.
- Check `/health` and the API host logs.

**Login fails with "Invalid credentials" and never migrates the owner**
- Confirm `public.app_users` exists (run `schema-supabase.sql`). The API reads and writes that table directly through the Data API.

**Login returns 429**
- Wait for the `Retry-After` window or restart the API (the throttle is in memory).

**Browser CORS error**
- Add the exact frontend origin to `WEB_ORIGIN` and restart/redeploy the API.

**Android app shows an old website**
- Rebuild with `npm run build:mobile`, confirm `capacitor.config.ts` has no remote `server.url`, and reinstall the APK.
