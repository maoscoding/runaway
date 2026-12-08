# Runaway

Running challenges between friends. Small groups set a challenge, log their runs, and race up a live leaderboard, with photos, links and reactions in a shared feed. Runaway doesn't record runs itself: it sits on top of whatever people already run with.

The product concept doc (Claude Doc "Run Rivals: product concept") is the source of truth for scope and rules.

## What's here

| Area | Where | Status |
| --- | --- | --- |
| Core rules: scoring for Race to Distance, Most Distance and Most Activities; start options (now, later with a Start button, or at a set time); eligibility (window, joining late, late syncs, minimum run, activity types, Require Strava link); trust badges; pace and outlier checks; units | `src/domain/` | Built and tested |
| Database: tables from the data model, members-only row level security, invite join and start functions, members-only challenge chat, photo storage, realtime | `supabase/migrations/` | Written; apply with `supabase/setup.sql` |
| Data layer: one `Repository` interface with a demo backend (sample friends, in memory) and a Supabase backend | `src/data/` | Built |
| Screens: feed, challenges list, create challenge, challenge leaderboard and results with Rematch, manual run logging with photos and links, run detail with reactions and comments, profile with units and connections, invite landing, email sign-in | `src/app/` | Built |
| Social: Messages tab (one-to-one and challenge group chats, newest first), friend codes (copy, paste, replace), friend requests, info page with 1v1 score, 1v1 challenges sent as chat cards (accept, decline, expire, "Copy last settings"), report and block | `src/app/(tabs)/messages.tsx`, `src/app/chat/`, `src/app/user/`, `src/app/friends.tsx`, `src/domain/duel.ts` | Built and tested |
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

Open it in Expo Go on your phone (scan the QR code) or press `w` for the browser. The app talks to the Supabase project set in `app.json` (`extra.supabaseUrl` and `extra.supabaseKey`). To run in **demo mode** with sample friends instead, create a `.env` with `EXPO_PUBLIC_DEMO_MODE=1`.

### Supabase setup (once per project)

The app is already pointed at the Runaway Supabase project. These steps set up its database and sign-in. Everything happens in the browser at [supabase.com/dashboard](https://supabase.com/dashboard), in the Runaway project.

**1. Create the database.**
1. Open `supabase/setup.sql` in this repository (on GitHub, click the file, then the copy button at the top right of the file view, "Copy raw file").
2. In Supabase, click **SQL Editor** in the left sidebar, then **+ New query**.
3. Paste, then press **Run** (bottom right). You should see "Success. No rows returned".
4. Run it only once. If it fails part-way, nothing is saved, so fix the problem and run it again.

This creates all the tables, the members-only security rules, challenge chat, start options, the photo bucket, and turns on live updates (Realtime) for chat messages.

**2. Turn on guest sign-in.** While testing, friends sign in by just typing their name (Supabase "anonymous sign-ins"). No emails are involved.
1. Go to **Authentication** → **Sign In / Providers**.
2. Switch on **Allow anonymous sign-ins** and press **Save changes**.

A guest account lives on that phone only: signing out or deleting Expo Go loses it.

**3. (Optional) Email sign-in.** The sign-in screen also has "Sign in with email instead", which emails a 6-digit code. Supabase's built-in email only sends to members of your Supabase team, 2 emails an hour, so this is mainly for you. To use it, go to **Authentication** → **Emails** → **Templates**, and in both **Magic link** and **Confirm sign up** replace the body with:
```html
<h2>Your Runaway sign-in code</h2>
<p>Type this code in the app: <strong>{{ .Token }}</strong></p>
```
To send to anyone, set up your own sender under **Authentication** → **Emails** → **SMTP Settings** (for example Gmail with an app password: host `smtp.gmail.com`, port `465`).

**4. Share it.** `npx eas-cli@latest update --branch preview --environment preview --message "Test"`. The Supabase URL and key travel inside the update from `app.json`, so you don't need a `.env` or any EAS environment variables.

To change the database later, add a file to `supabase/migrations/`, run `npm run db:setup-sql` to rebuild `supabase/setup.sql`, and run just the new migration in the SQL editor.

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

- Sign in with Apple and Google (needs those providers set up in Supabase and the app stores).
- Move "enter run into challenges" and leaderboard caching into a Supabase Edge Function, so scoring runs on the server.
- Push notifications (overtakes, close to finish, weekly recap) with Expo Notifications.
- Friends and the inbox: the `friendships` and `notifications` tables exist; screens don't yet.
- Link previews for pasted URLs (server-side fetch).
- Apple Health sync: add a HealthKit library and switch to a development build (it won't run in Expo Go).
- Garmin Connect sync: apply to Garmin's developer program, then receive activities with a webhook.
- Groups, rival head-to-head and Pro are v1.1 in the concept doc.
