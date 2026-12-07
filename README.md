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

**2. Make sign-in emails show a code.** Friends sign in by typing a 6-digit code from an email, which works in Expo Go with no links to set up.
1. Go to **Authentication** → **Emails** (under Notifications) → **Templates**.
2. Open **Magic link**. Set the subject to `Your Runaway sign-in code` and replace the whole message body with:
   ```html
   <h2>Your Runaway sign-in code</h2>
   <p>Type this code in the app: <strong>{{ .Token }}</strong></p>
   <p>It works for 1 hour.</p>
   ```
   Press **Save changes**.
3. Do the same for **Confirm sign up** (new users get this one on their first sign-in).

**3. Let anyone receive sign-in emails.** Supabase's built-in email only sends to members of your Supabase team, and only 2 emails an hour. To send to friends, use your own email account (for example Gmail):
1. In your Google account, turn on 2-Step Verification, then create an app password at [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) (name it "Runaway"). Copy the 16-letter password.
2. In Supabase go to **Authentication** → **Emails** → **SMTP Settings**, switch on **Enable custom SMTP**, and fill in: sender email = your Gmail address, sender name = `Runaway`, host = `smtp.gmail.com`, port = `465`, username = your Gmail address, password = the app password.
3. Press **Save changes**. Then under **Authentication** → **Rate Limits**, raise "emails sent per hour" if you like (30 is plenty).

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
