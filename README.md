# Halo

Booking, scheduling, clients and earnings for solo service businesses.

- **Owners** sign in to manage their day, calendar, clients and money, and to clock paid tasks.
- **Customers** book at `/book/<business>` and rate a visit at `/rate/<token>`. Neither needs an account.

## Run it on your computer

You need Node.js 22 and a Supabase project that is **not** your live one.

1. `npm install`
2. In Supabase > SQL Editor, run `backend/schema.sql`, then the files in `backend/migrations` in order.
3. Create `.env.local` with the settings below.
4. Run `npm run dev:api` in one terminal and `npm run dev` in another, then open http://localhost:3000.

## Settings

Set these in `.env.local` on your computer, or in Vercel > Settings > Environment Variables, then redeploy.

| Name | Needed for | Notes |
|---|---|---|
| `SUPABASE_URL` | Everything | |
| `SUPABASE_SERVICE_ROLE_KEY` | Everything | Secret. Supabase > Project Settings > API |
| `VITE_GOOGLE_CLIENT_ID` | Google sign-in | Public. Add your site's address to the client's allowed origins |
| `RESEND_API_KEY` | Rating and password emails | Secret |
| `EMAIL_FROM` | Rating and password emails | For example `Halo <hello@yourdomain.com>`. The domain must be verified in Resend |
| `OPENAI_API_KEY` | Halo AI | Secret |
| `PUBLIC_APP_URL` | Links in emails | Only if the address isn't your Vercel production domain |

Anything starting with `VITE_` is readable by every visitor. Never put a secret in one.

If something isn't set up, Halo says so instead of pretending. `/api/health` shows what is configured.

## Update a live site

The migration closes the database to the old version, so do these in order:

1. Add `SUPABASE_SERVICE_ROLE_KEY` and `EMAIL_FROM` in Vercel.
2. Run `backend/migrations/001_core_journey.sql` in Supabase. It deletes no customer data.
3. Deploy the new version straight away. Everyone has to sign in again once.

The task clock needs one more step: run `backend/migrations/002_task_clock.sql` before deploying a version that has it. It only adds an empty list, so the version already running is not affected.

The shared team needs `backend/migrations/003_shared_team.sql` in the same way. It only adds three empty tables.

## Where things are

| Folder | What it does |
|---|---|
| `shared/` | The rules for money, availability, booking and merging changes. Used by both the app and the server |
| `server/` | The API. `api/index.ts` runs it on Vercel and `backend/server.ts` runs it locally |
| `services/` | How the browser talks to the server and keeps data in step |
| `components/` | The screens |
| `tests/` | Run with `npm test`. Uses a real Postgres and real browsers, never your data |
