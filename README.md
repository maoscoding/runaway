# Runaway

Running challenges between friends. Small groups set a challenge, log their runs, and race up a live leaderboard, with photos, links and reactions in a shared feed. Runaway doesn't record runs itself: it sits on top of whatever people already run with.

The product concept doc (Claude Doc "Run Rivals: product concept") is the source of truth for scope and rules.

## What's here

| Area | Where | Status |
| --- | --- | --- |
| Core rules: scoring for Race to Distance, Most Distance and Most Activities; start options (now, later with a Start button, or at a set time); eligibility (window, joining late, late syncs, minimum run, activity types, Require Strava link); trust badges; pace and outlier checks; units | `src/domain/` | Built and tested |
| Database: tables from the data model, members-only row level security, invite join and start functions, members-only challenge chat, photo storage, realtime | `supabase/migrations/` | Written, not yet applied to a project |
| Data layer: one `Repository` interface with a demo backend (sample friends, in memory) and a Supabase backend | `src/data/` | Built |
| Screens: feed, challenges list, create challenge, challenge leaderboard and results with Rematch, manual run logging with photos and links, run detail with reactions and comments, profile with units and connections, invite landing, email sign-in | `src/app/` | Built |
| Apple Health and Garmin Connect sync (optional, secondary) | `src/integrations/` | Interface only, see below |

Decisions baked in:

- **Manual logging is the primary input.** Each run gets a trust badge: ✅ Verified, ☑️ Synced, 📎 Manual + proof, ✏️ Manual. Creators can switch on "Require Strava link" per challenge: then a run only counts with a Strava activity link attached. The app only checks that it is a Strava activity link; friends check each other's activities. There are no stakes, to stay clear of gambling laws.
- **Strava is links only.** No Strava API: its terms forbid showing one user's data to others. A Strava (or Garmin or parkrun) link on a manual run counts as proof.
- **No in-app GPS tracker** in the MVP.
- **Kilometres by default**, with miles and feet as a per-person setting. Everything is stored in metres and seconds.
- **Members only**: profiles and runs are visible only to people who share a challenge, group or accepted friendship.

## Run it

Needs Node 20+.

```bash
npm install
npx expo start
```

Open it in Expo Go on your phone (scan the QR code) or press `w` for the browser. With no `.env` the app runs in **demo mode** with sample friends and nothing is saved.

### Use a real backend

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the schema: with the [Supabase CLI](https://supabase.com/docs/guides/cli), `supabase link` then `supabase db push`. Or paste each file in `supabase/migrations/` into the SQL editor, oldest first.
3. Copy `.env.example` to `.env` and fill in the project URL and publishable (anon) key.
4. In Supabase Auth settings, add `runaway://` to the redirect URLs so email sign-in links open the app.

## Checks

```bash
npm test           # domain rules (vitest)
npm run typecheck  # TypeScript
npm run lint       # ESLint (Expo config)
```

## Project layout

```
src/
  app/            screens (Expo Router: every file is a route)
    (tabs)/       Home feed, Challenges, Log run, Profile
    challenge/    new challenge, challenge home / results
    run/          run detail
    invite/       invite link landing (runaway://invite/<code>)
  components/     shared UI
  domain/         pure rules: scoring, eligibility, trust, units, links (no React)
  data/           Repository interface, demo and Supabase backends
  integrations/   optional sync sources (Apple Health, Garmin Connect)
  lib/            Supabase client
supabase/
  migrations/     database schema and security policies
```

Adding a challenge format means adding one scoring function in `src/domain/scoring/` and registering it; the database stores rules as JSON, so no schema change.

## Next steps

- Apply the schema to a Supabase project and try the app with real accounts.
- Sign in with Apple and Google (needs those providers set up in Supabase and the app stores).
- Move "enter run into challenges" and leaderboard caching into a Supabase Edge Function, so scoring runs on the server.
- Push notifications (overtakes, close to finish, weekly recap) with Expo Notifications.
- Friends and the inbox: the `friendships` and `notifications` tables exist; screens don't yet.
- Link previews for pasted URLs (server-side fetch).
- Apple Health sync: add a HealthKit library and switch to a development build (it won't run in Expo Go).
- Garmin Connect sync: apply to Garmin's developer program, then receive activities with a webhook.
- Groups, rival head-to-head and Pro are v1.1 in the concept doc.
