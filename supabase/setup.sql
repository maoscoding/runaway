-- Runaway: complete database setup for a NEW, empty Supabase project.
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run. Run it once only.
-- Generated from supabase/migrations/ by `npm run db:setup-sql`. Do not edit by hand.

-- ===== 20261203000000_init.sql =====

-- Runaway: initial schema.
-- Mirrors the data model in the concept doc. Distances in metres, durations in seconds,
-- times as timestamptz (UTC) plus each challenge's own time zone.
-- Privacy: profiles and runs are visible only to people who share a challenge or group (members only at launch).

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text,
  units text not null default 'km' check (units in ('km', 'mi')),
  time_zone text not null default 'UTC',
  created_at timestamptz not null default now()
);

-- Create a profile automatically when someone signs up.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, 'Runner'), '@', 1)));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Friends (add each other in the app; invites land in the inbox)
-- ---------------------------------------------------------------------------
create table public.friendships (
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'blocked')),
  created_at timestamptz not null default now(),
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

-- ---------------------------------------------------------------------------
-- Optional sync connections. Manual entry is the primary input and needs no row here.
-- Strava is links only, so it is never a connection.
-- ---------------------------------------------------------------------------
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null check (provider in ('apple_health', 'garmin_connect')),
  status text not null default 'active' check (status in ('active', 'paused', 'revoked', 'error')),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, provider)
);

-- ---------------------------------------------------------------------------
-- Runs belong to a user, not a challenge. One run can count in several challenges.
-- ---------------------------------------------------------------------------
create table public.runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  source text not null default 'manual' check (source in ('manual', 'apple_health', 'garmin_connect')),
  source_external_id text,
  activity_type text not null default 'run'
    check (activity_type in ('run', 'trail_run', 'treadmill', 'walk', 'hike')),
  start_time timestamptz not null,
  duration_s integer not null check (duration_s > 0),
  distance_m integer not null check (distance_m > 0),
  elevation_m integer,
  trust_level text not null default 'manual'
    check (trust_level in ('verified', 'synced', 'manual_proof', 'manual')),
  route_polyline text,
  device_name text,
  note text check (char_length(note) <= 500),
  mood text check (mood in ('easy', 'steady', 'brutal', 'pb')),
  created_at timestamptz not null default now(),
  -- the same run arriving twice from one source is a no-op
  unique (user_id, source, source_external_id)
);
create index runs_user_start_idx on public.runs (user_id, start_time desc);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete cascade,
  kind text not null check (kind in ('photo', 'link')),
  url text not null,
  preview_title text,
  preview_image_url text,
  position smallint not null default 0,
  created_at timestamptz not null default now()
);
create index attachments_run_idx on public.attachments (run_id);

-- ---------------------------------------------------------------------------
-- Groups (standing crews; v1.1 UI, but challenges can already point at one)
-- ---------------------------------------------------------------------------
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  cover_url text,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Challenges: one format plus rules as JSON. Scoring lives in code, one function per format.
-- ---------------------------------------------------------------------------
create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups (id) on delete set null,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  format text not null check (format in ('race_to', 'most_distance', 'streak')),
  rules jsonb not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  grace_ends_at timestamptz not null,
  time_zone text not null default 'UTC',
  stakes_text text check (char_length(stakes_text) <= 140),
  cover_url text,
  visibility text not null default 'private' check (visibility in ('private', 'group')),
  rematch_of uuid references public.challenges (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and grace_ends_at >= ends_at)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  name text not null,
  colour text
);

create table public.participants (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  team_id uuid references public.teams (id) on delete set null,
  joined_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'left', 'removed')),
  -- caches so leaderboards are instant; recomputed whenever an entry changes
  score_cache numeric,
  rank_cache integer,
  finished_at timestamptz,
  primary key (challenge_id, user_id)
);
create index participants_user_idx on public.participants (user_id);

create table public.challenge_entries (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  run_id uuid not null references public.runs (id) on delete cascade,
  counted_value numeric,
  status text not null default 'counted' check (status in ('counted', 'flagged', 'excluded')),
  excluded_reason text,
  created_at timestamptz not null default now(),
  primary key (challenge_id, run_id)
);

create table public.invites (
  code text primary key default encode(gen_random_bytes(6), 'hex'),
  challenge_id uuid references public.challenges (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz,
  max_uses integer,
  uses integer not null default 0,
  created_at timestamptz not null default now(),
  check ((challenge_id is null) <> (group_id is null))
);

-- ---------------------------------------------------------------------------
-- Social
-- ---------------------------------------------------------------------------
create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('fire', 'clap', 'laugh', 'eyes', 'skull', 'respect')),
  created_at timestamptz not null default now(),
  unique (run_id, user_id, emoji)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  parent_id uuid references public.comments (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies don't recurse)
-- ---------------------------------------------------------------------------
create function public.is_participant(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from participants where challenge_id = c and user_id = auth.uid() and status = 'active'
  );
$$;

create function public.is_challenge_creator(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from challenges where id = c and creator_id = auth.uid());
$$;

-- True when the current user shares any challenge or group with `other`, or is them.
create function public.shares_space_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select other = auth.uid()
    or exists (
      select 1 from participants a join participants b on a.challenge_id = b.challenge_id
      where a.user_id = auth.uid() and b.user_id = other
    )
    or exists (
      select 1 from group_members a join group_members b on a.group_id = b.group_id
      where a.user_id = auth.uid() and b.user_id = other
    )
    or exists (
      select 1 from friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = other)
          or (f.addressee_id = auth.uid() and f.requester_id = other))
    );
$$;

create function public.can_see_run(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from runs where id = r and public.shares_space_with(user_id));
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.connections enable row level security;
alter table public.runs enable row level security;
alter table public.attachments enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.challenges enable row level security;
alter table public.teams enable row level security;
alter table public.participants enable row level security;
alter table public.challenge_entries enable row level security;
alter table public.invites enable row level security;
alter table public.reactions enable row level security;
alter table public.comments enable row level security;
alter table public.notifications enable row level security;

-- profiles
create policy "see people you share a space with" on public.profiles
  for select using (public.shares_space_with(id));
create policy "edit own profile" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- friendships
create policy "see own friendships" on public.friendships
  for select using (auth.uid() in (requester_id, addressee_id));
create policy "send friend requests" on public.friendships
  for insert with check (requester_id = auth.uid() and status = 'pending');
create policy "answer friend requests" on public.friendships
  for update using (addressee_id = auth.uid());
create policy "remove friendships" on public.friendships
  for delete using (auth.uid() in (requester_id, addressee_id));

-- connections: private to their owner
create policy "own connections" on public.connections
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- runs
create policy "see runs of people you share a space with" on public.runs
  for select using (public.shares_space_with(user_id));
create policy "log own runs" on public.runs
  for insert with check (user_id = auth.uid());
-- Manual runs can be edited for 1 hour; synced runs' numbers can't be edited at all.
create policy "edit own manual runs for an hour" on public.runs
  for update using (user_id = auth.uid() and source = 'manual' and created_at > now() - interval '1 hour')
  with check (user_id = auth.uid());
create policy "delete own runs" on public.runs
  for delete using (user_id = auth.uid());

-- attachments follow their run
create policy "see attachments" on public.attachments
  for select using (public.can_see_run(run_id));
create policy "attach to own runs" on public.attachments
  for all using (exists (select 1 from runs where id = run_id and user_id = auth.uid()))
  with check (exists (select 1 from runs where id = run_id and user_id = auth.uid()));

-- groups
create policy "members see groups" on public.groups
  for select using (
    owner_id = auth.uid()
    or exists (select 1 from group_members where group_id = id and user_id = auth.uid())
  );
create policy "create groups" on public.groups for insert with check (owner_id = auth.uid());
create policy "owners edit groups" on public.groups for update using (owner_id = auth.uid());
create policy "see group members" on public.group_members
  for select using (public.shares_space_with(user_id));
create policy "join or leave groups" on public.group_members
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- challenges
create policy "participants and creators see challenges" on public.challenges
  for select using (
    creator_id = auth.uid()
    or public.is_participant(id)
    or (group_id is not null and exists (
      select 1 from group_members where group_id = challenges.group_id and user_id = auth.uid()))
  );
create policy "create challenges" on public.challenges for insert with check (creator_id = auth.uid());
create policy "creators edit challenges" on public.challenges for update using (creator_id = auth.uid());
create policy "creators delete challenges" on public.challenges for delete using (creator_id = auth.uid());

create policy "see teams" on public.teams
  for select using (public.is_participant(challenge_id) or public.is_challenge_creator(challenge_id));
create policy "creators manage teams" on public.teams
  for all using (public.is_challenge_creator(challenge_id)) with check (public.is_challenge_creator(challenge_id));

-- participants
create policy "see fellow participants" on public.participants
  for select using (
    user_id = auth.uid() or public.is_participant(challenge_id) or public.is_challenge_creator(challenge_id)
  );
-- Joining by invite goes through the join_challenge() function below; creators can add themselves directly.
create policy "creators join their own challenge" on public.participants
  for insert with check (user_id = auth.uid() and public.is_challenge_creator(challenge_id));
create policy "leave, or creators remove people" on public.participants
  for update using (user_id = auth.uid() or public.is_challenge_creator(challenge_id));

-- entries
create policy "participants see entries" on public.challenge_entries
  for select using (public.is_participant(challenge_id) or public.is_challenge_creator(challenge_id));
create policy "runners enter their own runs" on public.challenge_entries
  for insert with check (
    public.is_participant(challenge_id)
    and exists (select 1 from runs where id = run_id and user_id = auth.uid())
  );
create policy "creators exclude runs" on public.challenge_entries
  for update using (public.is_challenge_creator(challenge_id));

-- invites: readable by code through join_challenge(); creators manage their own
create policy "creators manage invites" on public.invites
  for all using (created_by = auth.uid()) with check (created_by = auth.uid());

-- reactions and comments
create policy "see reactions" on public.reactions for select using (public.can_see_run(run_id));
create policy "react" on public.reactions
  for insert with check (user_id = auth.uid() and public.can_see_run(run_id));
create policy "unreact" on public.reactions for delete using (user_id = auth.uid());

create policy "see comments" on public.comments for select using (public.can_see_run(run_id));
create policy "comment" on public.comments
  for insert with check (user_id = auth.uid() and public.can_see_run(run_id));
create policy "delete own comments" on public.comments for delete using (user_id = auth.uid());

-- notifications: private
create policy "own notifications" on public.notifications
  for select using (user_id = auth.uid());
create policy "mark own notifications read" on public.notifications
  for update using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- RPC: preview and join a challenge from an invite code
-- ---------------------------------------------------------------------------
create function public.preview_invite(invite_code text)
returns table (challenge_id uuid, title text, format text, starts_at timestamptz, ends_at timestamptz, participant_count bigint)
language sql stable security definer set search_path = public as $$
  select c.id, c.title, c.format, c.starts_at, c.ends_at,
    (select count(*) from participants p where p.challenge_id = c.id and p.status = 'active')
  from invites i join challenges c on c.id = i.challenge_id
  where i.code = invite_code
    and (i.expires_at is null or i.expires_at > now())
    and (i.max_uses is null or i.uses < i.max_uses);
$$;

create function public.join_challenge(invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inv invites;
  ch challenges;
begin
  select * into inv from invites where code = invite_code for update;
  if inv is null or inv.challenge_id is null then raise exception 'invite not found'; end if;
  if inv.expires_at is not null and inv.expires_at <= now() then raise exception 'invite expired'; end if;
  if inv.max_uses is not null and inv.uses >= inv.max_uses then raise exception 'invite used up'; end if;

  select * into ch from challenges where id = inv.challenge_id;
  if now() >= coalesce((ch.rules ->> 'joinCutoff')::timestamptz, ch.ends_at) then
    raise exception 'joining has closed';
  end if;

  insert into participants (challenge_id, user_id) values (ch.id, auth.uid())
  on conflict (challenge_id, user_id) do update set status = 'active';
  update invites set uses = uses + 1 where code = invite_code;
  return ch.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Storage: run photos, one folder per user
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('run-photos', 'run-photos', false)
on conflict (id) do nothing;

create policy "upload own run photos" on storage.objects
  for insert with check (bucket_id = 'run-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "read run photos" on storage.objects
  for select using (bucket_id = 'run-photos' and public.shares_space_with(((storage.foldername(name))[1])::uuid));
create policy "delete own run photos" on storage.objects
  for delete using (bucket_id = 'run-photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Live leaderboards
alter publication supabase_realtime add table public.challenge_entries, public.participants, public.runs;

-- ===== 20261207000000_chat_start_options.sql =====

-- Runaway: challenge group chat, start options, and the reshaped New challenge form.
--  * Stakes are removed completely (gambling-law concerns).
--  * Formats are race_to, most_distance and most_activities ("streak" is gone).
--  * A challenge can start now, at a set time, or later when its creator presses Start,
--    so starts_at / ends_at / grace_ends_at may be null. ends_at is null for "no time limit".
--  * Each challenge has a members-only group chat.

-- ---------------------------------------------------------------------------
-- Challenges
-- ---------------------------------------------------------------------------
alter table public.challenges drop column if exists stakes_text;

alter table public.challenges
  add column description text check (char_length(description) <= 500),
  -- {"unit": "days" | "months", "count": n}; null = no time limit (race_to only)
  add column duration jsonb check (
    duration is null or (
      duration ->> 'unit' in ('days', 'months')
      and jsonb_typeof(duration -> 'count') = 'number'
      and (duration ->> 'count')::numeric > 0
    )
  );

-- Existing rows: keep their window length.
update public.challenges
set duration = jsonb_build_object('unit', 'days', 'count', greatest(1, round(extract(epoch from ends_at - starts_at) / 86400)))
where duration is null;

-- "Most run days" becomes "Most Activities".
update public.challenges set format = 'most_activities' where format = 'streak';
update public.challenges set rules = (rules - 'streakDayMinM' - 'allowManual' - 'allowedTrust')
  || jsonb_build_object('requireStravaLink', false);

alter table public.challenges drop constraint if exists challenges_format_check;
alter table public.challenges add constraint challenges_format_check
  check (format in ('race_to', 'most_distance', 'most_activities'));

alter table public.challenges
  alter column starts_at drop not null,
  alter column ends_at drop not null,
  alter column grace_ends_at drop not null;

alter table public.challenges drop constraint if exists challenges_check;
alter table public.challenges add constraint challenges_window_check check (
  (ends_at is null or (starts_at is not null and ends_at > starts_at))
  and ((ends_at is null) = (grace_ends_at is null))
  and (grace_ends_at is null or grace_ends_at >= ends_at)
  -- only Race to Distance may run with no time limit
  and (duration is not null or format = 'race_to')
);

-- ---------------------------------------------------------------------------
-- RPC: the creator starts a challenge that was made with "Start later".
-- Uses the server clock, and works out the end from the challenge's duration.
-- ---------------------------------------------------------------------------
create function public.start_challenge(challenge uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  ch challenges;
  ends timestamptz;
begin
  select * into ch from challenges where id = challenge for update;
  if ch is null then raise exception 'challenge not found'; end if;
  if ch.creator_id <> auth.uid() then raise exception 'only the creator can start this challenge'; end if;
  if ch.starts_at is not null then raise exception 'this challenge has already started'; end if;

  if ch.duration is null then
    ends := null;
  elsif ch.duration ->> 'unit' = 'months' then
    ends := now() + make_interval(months => (ch.duration ->> 'count')::int);
  else
    ends := now() + make_interval(days => (ch.duration ->> 'count')::int);
  end if;

  update challenges
  set starts_at = now(), ends_at = ends, grace_ends_at = ends + interval '24 hours'
  where id = challenge;
end;
$$;

-- Joining stays open until the join cutoff or the end; with no end, it never closes.
create or replace function public.join_challenge(invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inv invites;
  ch challenges;
  cutoff timestamptz;
begin
  select * into inv from invites where code = invite_code for update;
  if inv is null or inv.challenge_id is null then raise exception 'invite not found'; end if;
  if inv.expires_at is not null and inv.expires_at <= now() then raise exception 'invite expired'; end if;
  if inv.max_uses is not null and inv.uses >= inv.max_uses then raise exception 'invite used up'; end if;

  select * into ch from challenges where id = inv.challenge_id;
  cutoff := coalesce((ch.rules ->> 'joinCutoff')::timestamptz, ch.ends_at);
  if cutoff is not null and now() >= cutoff then
    raise exception 'joining has closed';
  end if;

  insert into participants (challenge_id, user_id) values (ch.id, auth.uid())
  on conflict (challenge_id, user_id) do update set status = 'active';
  update invites set uses = uses + 1 where code = invite_code;
  return ch.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Group chat: one per challenge, for its members only (same rule as the leaderboard).
-- ---------------------------------------------------------------------------
create table public.challenge_messages (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index challenge_messages_challenge_idx on public.challenge_messages (challenge_id, created_at);

alter table public.challenge_messages enable row level security;

create policy "members read the challenge chat" on public.challenge_messages
  for select using (public.is_participant(challenge_id) or public.is_challenge_creator(challenge_id));
create policy "members post in the challenge chat" on public.challenge_messages
  for insert with check (
    user_id = auth.uid()
    and (public.is_participant(challenge_id) or public.is_challenge_creator(challenge_id))
  );
create policy "delete own messages" on public.challenge_messages
  for delete using (user_id = auth.uid());

-- New messages arrive live in the app. Realtime applies the select policy above per subscriber.
alter publication supabase_realtime add table public.challenge_messages;

-- ===== 20261207100000_api_grants.sql =====

-- Runaway: let the app's API roles use the tables and functions.
-- Newer Supabase projects no longer grant these automatically, which showed up as
-- "permission denied for table profiles". Row level security still decides which rows
-- each person can see or change; these grants only open the door for the API.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;

-- Same for anything added by later migrations.
alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated;
alter default privileges in schema public grant usage, select on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;

-- ===== 20261208000000_custom_duration_start_now_remove.sql =====

-- Runaway: custom durations in hours, "Start now" for scheduled challenges,
-- and creators removing people from their challenge.

-- Durations may now be a number of hours (the "Custom" option), as well as days or months.
alter table public.challenges drop constraint if exists challenges_duration_check;
alter table public.challenges add constraint challenges_duration_check check (
  duration is null or (
    duration ->> 'unit' in ('hours', 'days', 'months')
    and jsonb_typeof(duration -> 'count') = 'number'
    and (duration ->> 'count')::numeric > 0
  )
);

-- The creator starts a challenge now: one made with "Start later", or a scheduled one, early.
create or replace function public.start_challenge(challenge uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  ch challenges;
  ends timestamptz;
begin
  select * into ch from challenges where id = challenge for update;
  if ch is null then raise exception 'challenge not found'; end if;
  if ch.creator_id <> auth.uid() then raise exception 'only the creator can start this challenge'; end if;
  if ch.starts_at is not null and ch.starts_at <= now() then raise exception 'this challenge has already started'; end if;

  if ch.duration is null then
    ends := null;
  elsif ch.duration ->> 'unit' = 'months' then
    ends := now() + make_interval(months => (ch.duration ->> 'count')::int);
  elsif ch.duration ->> 'unit' = 'hours' then
    ends := now() + make_interval(hours => (ch.duration ->> 'count')::int);
  else
    ends := now() + make_interval(days => (ch.duration ->> 'count')::int);
  end if;

  update challenges
  set starts_at = now(), ends_at = ends, grace_ends_at = ends + interval '24 hours'
  where id = challenge;
end;
$$;

-- The creator removes someone (not themselves). They drop off the leaderboard and lose access.
create or replace function public.remove_participant(challenge uuid, member uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_challenge_creator(challenge) then
    raise exception 'only the creator can remove people';
  end if;
  if member = auth.uid() then raise exception 'you can''t remove yourself from your own challenge'; end if;
  update participants set status = 'removed'
  where challenge_id = challenge and user_id = member and status = 'active';
  if not found then raise exception 'that person isn''t in this challenge'; end if;
end;
$$;

-- People may only change their own row to leave; removing goes through remove_participant,
-- so a removed person can't put themselves back.
drop policy if exists "leave, or creators remove people" on public.participants;
create policy "people leave challenges" on public.participants
  for update using (user_id = auth.uid() and status = 'active')
  with check (user_id = auth.uid() and status = 'left');

-- Removed people can't rejoin with the invite.
create or replace function public.join_challenge(invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inv invites;
  ch challenges;
  cutoff timestamptz;
begin
  select * into inv from invites where code = invite_code for update;
  if inv is null or inv.challenge_id is null then raise exception 'invite not found'; end if;
  if inv.expires_at is not null and inv.expires_at <= now() then raise exception 'invite expired'; end if;
  if inv.max_uses is not null and inv.uses >= inv.max_uses then raise exception 'invite used up'; end if;

  select * into ch from challenges where id = inv.challenge_id;
  if exists (
    select 1 from participants where challenge_id = ch.id and user_id = auth.uid() and status = 'removed'
  ) then
    raise exception 'you were removed from this challenge';
  end if;
  cutoff := coalesce((ch.rules ->> 'joinCutoff')::timestamptz, ch.ends_at);
  if cutoff is not null and now() >= cutoff then
    raise exception 'joining has closed';
  end if;

  insert into participants (challenge_id, user_id) values (ch.id, auth.uid())
  on conflict (challenge_id, user_id) do update set status = 'active';
  update invites set uses = uses + 1 where code = invite_code;
  return ch.id;
end;
$$;

grant execute on function public.start_challenge(uuid) to authenticated;
grant execute on function public.remove_participant(uuid, uuid) to authenticated;
grant execute on function public.join_challenge(text) to authenticated;
