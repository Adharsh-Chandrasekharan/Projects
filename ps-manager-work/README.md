# GRINDxGAMING PlayStation Manager — Supabase PostgreSQL

Electron desktop, web and Android application for managing gaming-lounge consoles, live sessions, pricing, billing and the ledger.

## Target architecture

- **Database:** Supabase PostgreSQL.
- **API:** This repository's Express API (`server/index.ts`), deployed as a Node.js service (for example, Render, Railway or a VPS).
- **Clients:** Windows/macOS Electron desktop, web app and Android Capacitor app.
- **Connection:** The Express API connects to Supabase PostgreSQL using a server-side `DATABASE_URL`. Clients communicate with the Express API over HTTPS.

> Supabase provides PostgreSQL and its REST/Auth APIs, but it does not run this repository's Express server as a built-in Supabase service. Deploy the Express API separately and point all clients to its URL. Do not expose the database password or a Supabase service-role key in the desktop, web or Android app.

## 1. Configure Supabase PostgreSQL

1. Open your Supabase project.
2. Go to **Project Settings → Database → Connection string**.
3. Select the **Session pooler** connection string for the long-running Node API. The app also supports a Supabase transaction-pooler URI.
4. Copy the URI and replace the placeholders in `.env` / your API hosting provider's environment variables.
5. In Supabase **SQL Editor**, run `database/schema-supabase.sql`.
6. If you already created the tables and have ledger data, do not drop or recreate them. Run `database/ledger-migration.sql` only if the existing `billing` table is missing the ledger columns/indexes.

The schema creates:
- `public.playstations` — console identity, type, name and availability.
- `public.playstationrates` — hourly and half-hourly rates for 1–4 players.
- `public.sessions` — reservations, active sessions and pricing snapshots.
- `public.billing` — billing records and edit history.
- `public.vw_dailybilling` — daily revenue summary.

The database uses lowercase PostgreSQL identifiers. The API maps returned values to the existing React application's property names (for example, `PlayStationID` and `HourlyAmount`), so the current UI and Redux models are retained.

## 2. Configure environment variables

Copy `.env.example` to `.env` for local development.

Required API variables:

```env
DATABASE_URL=postgresql://...your-Supabase-connection-string...
PG_SSL=true
PG_SSL_REJECT_UNAUTHORIZED=false
PG_POOL_MAX=5

API_ADMIN_USERNAME=admin
API_ADMIN_PASSWORD=use-a-long-unique-password
JWT_SECRET=use-a-random-secret-at-least-32-characters
WEB_ORIGIN=http://localhost:5173,capacitor://localhost,http://localhost
PORT=8080
```

`DATABASE_URL` is read only by the Node API. It must never be prefixed with `VITE_` or included in a client build.

For the Electron desktop app, set:

```env
API_BASE_URL=http://localhost:8080
```

For web and Android builds, set the public API URL before building:

```env
VITE_API_BASE_URL=http://localhost:8080
```

For production, replace both local URLs with the HTTPS URL of your deployed Express API. The desktop app reads `.env` from the project root in development and `%APPDATA%/PlayStationManager/.env` after installation. The web and Android API URL is embedded at build time through `VITE_API_BASE_URL`.

## 3. Run locally

Use Node.js 24 or newer (Capacitor 9 requires Node.js 24+).

Install dependencies:

```bash
npm install
```

Start the API in one terminal:

```bash
npm run dev:api
```

Check:

- `http://localhost:8080/health`
- `http://localhost:8080/api/health/database` (requires API authentication)

Start the desktop application in another terminal:

```bash
npm run dev
```

The API login uses `API_ADMIN_USERNAME` and `API_ADMIN_PASSWORD`. The default username shown on the login page is `admin`; change the password through your environment configuration.

## 4. Deploy the API

Deploy this repository's Node service using:

- Build command: `npm ci && npm run build:api`
- Start command: `npm run start:api`

Set the API environment variables from section 2 in the hosting provider dashboard. Set `DATABASE_URL` to the Supabase connection URI, not a local database URL.

After deployment, verify:

- `https://YOUR-API-DOMAIN/health`
- Sign in from the application.
- Confirm that the console list loads and that creating a test console works.

Add the production web origin to `WEB_ORIGIN`. For a Vercel web deployment, include its exact origin, such as `https://your-app.vercel.app`. Keep `capacitor://localhost`, `https://localhost` and `http://localhost` for Android Capacitor.

## 5. Build the clients

### Windows desktop installer

Set `API_BASE_URL` in the local `.env` to your deployed HTTPS API URL, then:

```bash
npm run build
```

The installer is generated under `release/`. On the installed computer, the API URL and any desktop-specific settings can be placed in:

```text
%APPDATA%\PlayStationManager\.env
```

Example:

```env
API_BASE_URL=https://YOUR-API-DOMAIN
```

### Web app

Set `VITE_API_BASE_URL` to the deployed API URL, then:

```bash
npm run build:web
```

Deploy the generated `dist/` folder to Vercel, Netlify or another static hosting provider.

### Android APK

Set `VITE_API_BASE_URL` to the deployed API URL, then run:

```bash
npm run build:mobile
```

This builds the web bundle and syncs it into the Android project. Open `android/` in Android Studio to build the APK:

```bash
npm run open:android
```

The old hardcoded remote `server.url` has been removed from `capacitor.config.ts`; the APK now packages the current local build instead of silently loading an older hosted website.

## 6. Existing application functionality

The migration retains the existing UI and API operations:
- Add, list, update and soft-delete consoles.
- Configure rates for 1–4 players.
- Reserve sessions, add players and extend booked time.
- End sessions and create billing records.
- View the ledger, inspect billing history, edit bills and soft-delete old billing versions.
- Reset application data after the explicit `RESET ALL DATA` confirmation.

PostgreSQL transactions and row locks are used for reservation, session changes and billing edits. A partial unique index prevents more than one active session per console and another partial unique index prevents multiple current billing versions for a session.

## 7. Important production security notes

- Keep `DATABASE_URL`, `API_ADMIN_PASSWORD` and `JWT_SECRET` only on the API host and in a private local `.env`.
- Never add database credentials to `VITE_*` variables, GitHub Actions client builds, or the Android app.
- Use HTTPS for the deployed API.
- Use a long unique administrator password and a randomly generated JWT secret.
- Restrict `WEB_ORIGIN` to the exact domains you operate.
- Back up the Supabase database before running reset or schema changes.
- The `/api/admin/reset` endpoint permanently deletes all console, session and billing records. Use it only when intentionally resetting the application.

## 8. Troubleshooting

**PostgreSQL connection timeout**
- Confirm the Supabase project is active.
- Check the host, port and database password in `DATABASE_URL`.
- Use the Session pooler URI if your API host cannot connect directly to the database.
- Confirm `PG_SSL=true`.

**Login works but the console list fails**
- Check that `API_BASE_URL` / `VITE_API_BASE_URL` points to the deployed Express API, not the Supabase project URL.
- Check that the API host has the correct `DATABASE_URL`.
- Check `/health` and the API host logs.

**Browser CORS error**
- Add the exact frontend origin to `WEB_ORIGIN`, separated by commas.
- Redeploy/restart the API after changing environment variables.

**Android app still opens an old website**
- Rebuild with `npm run build:mobile`.
- Confirm `capacitor.config.ts` does not contain a remote `server.url`.
- Reinstall the newly generated APK.
