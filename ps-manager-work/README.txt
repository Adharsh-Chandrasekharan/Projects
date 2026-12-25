GRINDxGAMING Vercel serverless API wiring - Phase 1

Overlay these files onto the project, preserving the same relative paths:
- api/index.ts
- vercel.json
- server/index.ts
- src/lib/browserIpc.ts

What this phase does:
- Exposes the existing Express app as a Vercel serverless function.
- Keeps local `npm run dev:api` operation working when server/index.ts is run directly.
- Allows the deployed web app to call same-origin /api routes when VITE_API_BASE_URL is blank.

IMPORTANT:
This phase does NOT yet remove the direct `pg` database adapter or DATABASE_URL requirement.
Do not deploy this phase by itself expecting database calls to work. The next phase must replace
PostgresDatabase with the Supabase Data API adapter and add the required transactional SQL RPCs.
