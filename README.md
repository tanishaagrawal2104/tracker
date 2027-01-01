# My Habit

A polished personal habit tracker for desktop and mobile, built with React, Vite, Tailwind CSS, Recharts, Lucide, Supabase, and PostgreSQL.

## Features

- Six responsive sections: Dashboard, Habits, Calendar, Analytics, Reflections, and Settings
- PIN setup, verification, lock, change-PIN, remembered device sessions, and brute-force lockout
- Daily, weekday, and historical habit tracking
- Missed-day reconciliation and current/longest streak calculations
- Supabase cloud storage, PWA installation, and browser reminders
- Local demo storage when Supabase environment variables are absent

## Install

```powershell
npm install
cp .env.example .env
npm run dev
```

Open the URL printed by Vite. Without Supabase credentials, the app runs in demo mode using local storage.

## Supabase setup

1. Create a Supabase project.
2. Run `supabase/migrations/20260101000000_initial_schema.sql` in the Supabase SQL Editor.
3. Run `supabase/migrations/20270101000000_secure_edge_access.sql` in the Supabase SQL Editor. Existing installations must run this migration before deploying the hardened function.
4. Configure Edge Function secrets:

```powershell
supabase secrets set TRACKER_SETUP_SECRET=YOUR_RANDOM_SECRET APP_ORIGINS=https://your-app.example.com APP_ENV=production
```

Generate a unique setup secret with at least 32 characters. Enter it in the application only during initial PIN setup. Remove `TRACKER_SETUP_SECRET` from the function environment after setup succeeds.

5. Install Supabase CLI and log in.
6. Deploy the Edge Function:

```powershell
supabase functions deploy tracker --no-verify-jwt
```

The function requires `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, and `APP_ORIGINS`. Supabase supplies URL/service secrets automatically in hosted Edge Functions. `APP_ENV=production` disables the explicit localhost origins; local Vite development supports `localhost` and `127.0.0.1` on ports 5173 and 4173.

Set the frontend environment variables:

```text
VITE_SUPABASE_URL=https://PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_ANON_KEY
```

Never expose the service-role key in `.env`, frontend code, or Git.

After configuration, open the app and create the initial numeric PIN using the one-time setup secret. Setup is atomic and refuses to replace an existing PIN. PINs use salted Argon2id hashes. Verification and writes use opaque 30-minute server sessions; changing the PIN revokes all sessions.

Existing SHA-256 PIN verifiers are temporarily supported for one successful sign-in so the function can upgrade them to salted Argon2id. Until that successful sign-in, the legacy verifier remains in the database; change the PIN afterwards to revoke any old sessions.

## Database protection

The migration enables RLS on all tables and intentionally supplies no public allow policies. Browser clients access data only through the `tracker` Edge Function. Use the anon key only for frontend Supabase function calls.

## Build and preview

```powershell
npm run build
npm run preview
npm run lint
```

Deploy `dist/` to Vercel, Netlify, Cloudflare Pages, or another static HTTPS host. PWA installation and notifications require HTTPS.

## Known limitations

- Browser notifications work while the app is open or a PWA is running; they cannot be guaranteed while the browser is fully closed.
- The initial local/demo mode stores a PIN hash and app data in browser storage and is for setup/testing only; production access must use Supabase.
- Supabase setup is required for cross-device cloud synchronization.
