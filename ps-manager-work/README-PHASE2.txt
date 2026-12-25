GRINDxGAMING — PHASE 2: SUPABASE DATA API + VERCEL SERVERLESS

This phase replaces the direct pg/DATABASE_URL connection with Supabase Data API
calls from the Express backend. It preserves the existing custom username/password
login and JWT-protected API routes.

FILES TO COPY INTO THE EXISTING PROJECT (preserve paths):
  api/[...path].ts
  vercel.json
  server/index.ts
  src/lib/browserIpc.ts
  electron/postgres.ts
  src/components/PageContent.tsx

DATABASE MIGRATION:
  database/grindx-supabase-rpc.sql

1. First take a Supabase database backup.
2. Open Supabase Dashboard -> SQL Editor.
3. Confirm database/schema-supabase.sql has already been run successfully.
4. Run database/grindx-supabase-rpc.sql in the SQL Editor.
   This creates public.grindx_execute and restricts direct table access for
   anon/authenticated roles. The server-side service role invokes this RPC.

VERCEL ENVIRONMENT VARIABLES (Production, and Preview if you test previews):
  SUPABASE_URL = your Supabase project URL
  SUPABASE_SECRET_KEY = your Supabase secret key
    If your project only has the legacy key, use SUPABASE_SERVICE_ROLE_KEY instead.
    Do not use a publishable/anon key here. Never prefix this key with VITE_.
  API_ADMIN_USERNAME = the username used on the app login screen
  API_ADMIN_PASSWORD = the app login password (set as a Vercel secret)
  JWT_SECRET = a long, random, private signing secret
  WEB_ORIGIN = https://your-production-vercel-domain

For WEB_ORIGIN, enter the exact website origin (scheme + hostname, no trailing
slash). If you use a custom domain, use that domain. Add any Vercel preview origin
separately if you intend to test preview deployments.

VITE_API_BASE_URL:
  Remove this variable from the Vercel project's Environment Variables, or leave
  it empty. The deployed website now calls /api on the same Vercel domain.
  Keep your local .env value as http://localhost:8080 if you use the local Vite
  web client against the local Express API. Do not commit .env.

IMPORTANT:
- Do not add DATABASE_URL, SUPABASE_DB_URL, PGHOST, PGPASSWORD, or a database
  password for this Data API architecture.
- Do not put SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY in VITE_ variables
  or in renderer/browser code.
- The server-side service key bypasses RLS. All business API routes must remain
  behind the existing JWT middleware. Do not remove the authentication middleware.
- Keep API_ADMIN_PASSWORD and JWT_SECRET private. Rotate credentials that were
  previously pasted into chats, source files, logs, or other public locations.
- Do not deploy until the SQL migration and all Vercel environment variables are
  configured. Then redeploy so the function receives the new environment.

LOCAL CHECKS AFTER COPYING:
  npm install
  npm run build:web
  npm run build:api

Then start the local API with npm run dev:api. Its .env must contain the same
server-side Supabase variables plus API_ADMIN_USERNAME, API_ADMIN_PASSWORD,
JWT_SECRET, and WEB_ORIGIN=http://localhost:5173.

VERCEL CHECKS AFTER DEPLOY:
  Open https://your-domain/health (should return API status).
  Log in through the app.
  Open the app's database health endpoint while authenticated:
  /api/health/database
  Then test loading consoles, adding a console, reserving, ending a session,
  ledger history/edit/delete, and reset only after confirming you have a backup.
