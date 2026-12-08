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

-- ===== 20261209000000_messages_friends_duels.sql =====

-- Runaway: Messages tab, friend codes, blocking and reporting, and 1v1 challenges sent in a chat.
--  * Everyone has a private friend code (letters and numbers, case sensitive) they can copy or replace.
--    Friend requests go through functions, never straight into the table.
--  * Friends can message each other one to one.
--  * A 1v1 challenge ("duel") is a challenge with an opponent. It is sent as a card in the chat and
--    the opponent accepts or declines it. Only one open 1v1 between the same two people at a time.
--  * Blocking ends the friendship and hides the two people from each other everywhere.
--  * Reports are saved for review in Supabase (there is no moderation screen yet).

-- ---------------------------------------------------------------------------
-- Blocks
-- ---------------------------------------------------------------------------
create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
create policy "see own blocks" on public.blocks for select using (blocker_id = auth.uid());
create policy "unblock" on public.blocks for delete using (blocker_id = auth.uid());

-- True when either person has blocked the other.
create function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from blocks
    where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
$$;

create function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships
    where status = 'accepted'
      and ((requester_id = a and addressee_id = b) or (requester_id = b and addressee_id = a))
  );
$$;

-- People who blocked each other can't see each other's profile, runs or photos anywhere.
create or replace function public.shares_space_with(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select other = auth.uid()
    or (
      not public.is_blocked_between(auth.uid(), other)
      and (
        exists (
          select 1 from participants a join participants b on a.challenge_id = b.challenge_id
          where a.user_id = auth.uid() and b.user_id = other
        )
        or exists (
          select 1 from group_members a join group_members b on a.group_id = b.group_id
          where a.user_id = auth.uid() and b.user_id = other
        )
        or public.are_friends(auth.uid(), other)
      )
    );
$$;

-- Messages from someone you blocked (or who blocked you) are hidden in challenge chats too.
drop policy if exists "members read the challenge chat" on public.challenge_messages;
create policy "members read the challenge chat" on public.challenge_messages
  for select using (
    (public.is_participant(challenge_id) or public.is_challenge_creator(challenge_id))
    and not public.is_blocked_between(auth.uid(), user_id)
  );

-- ---------------------------------------------------------------------------
-- Friend codes
-- ---------------------------------------------------------------------------
create table public.friend_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now()
);
alter table public.friend_codes enable row level security;
create policy "see own friend code" on public.friend_codes for select using (user_id = auth.uid());

-- 8 letters and numbers, case sensitive. Leaves out look-alikes (0 O o 1 l I).
create function public.random_friend_code() returns text
language plpgsql volatile set search_path = public, extensions as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  bytes bytea := gen_random_bytes(8);
  result text := '';
begin
  for i in 0..7 loop
    result := result || substr(alphabet, 1 + (get_byte(bytes, i) % length(alphabet)), 1);
  end loop;
  return result;
end;
$$;

-- Your friend code, made the first time you ask for it.
create function public.my_friend_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  existing text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select code into existing from friend_codes where user_id = auth.uid();
  if existing is not null then return existing; end if;
  loop
    begin
      insert into friend_codes (user_id, code) values (auth.uid(), public.random_friend_code())
      returning code into existing;
      return existing;
    exception when unique_violation then
      -- someone else has that code (or a double tap made the row already): try again
      select code into existing from friend_codes where user_id = auth.uid();
      if existing is not null then return existing; end if;
    end;
  end loop;
end;
$$;

-- A new code; the old one stops working straight away.
create function public.new_friend_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  fresh text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  loop
    begin
      fresh := public.random_friend_code();
      insert into friend_codes (user_id, code) values (auth.uid(), fresh)
      on conflict (user_id) do update set code = excluded.code, created_at = now();
      return fresh;
    exception when unique_violation then
      null; -- code taken by someone else: try another
    end;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Friend requests
-- ---------------------------------------------------------------------------
-- Requests and answers go through the functions below, so the table can't be used to
-- add strangers or to accept on someone else's behalf. Removing a friendship stays direct.
drop policy if exists "send friend requests" on public.friendships;
drop policy if exists "answer friend requests" on public.friendships;

-- Shared by the two ways of adding someone. Not callable from the app on its own.
-- Returns 'sent', or 'accepted' when they had already asked you.
create function public.request_friend(target uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in'; end if;
  if target = me then raise exception 'That''s your own code.'; end if;
  if public.are_friends(me, target) then raise exception 'You''re already friends.'; end if;
  if exists (select 1 from friendships where requester_id = target and addressee_id = me and status = 'pending') then
    update friendships set status = 'accepted' where requester_id = target and addressee_id = me;
    return 'accepted';
  end if;
  insert into friendships (requester_id, addressee_id, status) values (me, target, 'pending')
  on conflict (requester_id, addressee_id) do update set status = 'pending', created_at = now();
  return 'sent';
end;
$$;
revoke execute on function public.request_friend(uuid) from public, anon, authenticated;

create function public.send_friend_request(friend_code text) returns text
language plpgsql security definer set search_path = public as $$
declare
  target uuid;
begin
  select user_id into target from friend_codes where code = btrim(friend_code);
  -- Someone who blocked you looks the same as a wrong code.
  if target is null or public.is_blocked_between(auth.uid(), target) then
    raise exception 'No one has that friend code. Codes are case sensitive.';
  end if;
  return public.request_friend(target);
end;
$$;

-- "Add friend" on someone's page, for people you share a challenge with.
create function public.send_friend_request_to(target uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.shares_space_with(target) then raise exception 'You can''t add this person.'; end if;
  return public.request_friend(target);
end;
$$;

create function public.respond_to_friend_request(requester uuid, accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if accept then
    update friendships set status = 'accepted'
    where requester_id = requester and addressee_id = auth.uid() and status = 'pending';
  else
    delete from friendships
    where requester_id = requester and addressee_id = auth.uid() and status = 'pending';
  end if;
  if not found then raise exception 'That friend request is no longer open.'; end if;
end;
$$;

-- Names on friend requests. A request alone doesn't make someone's profile visible.
create function public.friend_request_profiles()
returns table (user_id uuid, display_name text, avatar_url text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.avatar_url, f.created_at
  from friendships f
  join profiles p on p.id = case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
  where f.status = 'pending'
    and auth.uid() in (f.requester_id, f.addressee_id)
    and not public.is_blocked_between(f.requester_id, f.addressee_id)
  order by f.created_at desc;
$$;

-- ---------------------------------------------------------------------------
-- 1v1 challenges
-- ---------------------------------------------------------------------------
alter table public.challenges
  add column kind text not null default 'group' check (kind in ('group', 'duel')),
  add column opponent_id uuid references public.profiles (id) on delete cascade,
  add column invite_status text check (invite_status in ('pending', 'accepted', 'declined', 'cancelled')),
  -- How it was set to start: now, manual (creator presses Start), scheduled, or on_accept (1v1 only).
  add column start_mode text check (start_mode in ('now', 'manual', 'scheduled', 'on_accept'));

alter table public.challenges add constraint challenges_duel_check check (
  (kind = 'duel') = (opponent_id is not null)
  and (kind = 'duel') = (invite_status is not null)
  and (opponent_id is null or opponent_id <> creator_id)
  and (start_mode is distinct from 'on_accept' or kind = 'duel')
);
create index challenges_duel_pair_idx on public.challenges (creator_id, opponent_id) where kind = 'duel';

-- The opponent can see a 1v1 they've been invited to before accepting it.
drop policy if exists "participants and creators see challenges" on public.challenges;
create policy "participants and creators see challenges" on public.challenges
  for select using (
    creator_id = auth.uid()
    or opponent_id = auth.uid()
    or public.is_participant(id)
    or (group_id is not null and exists (
      select 1 from group_members where group_id = challenges.group_id and user_id = auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- Direct messages between two friends. A 1v1 invite is a message too.
-- ---------------------------------------------------------------------------
create table public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  -- text: a normal message. duel_invite: the challenge card. duel_update: "accepted", "declined" or "cancelled".
  kind text not null default 'text' check (kind in ('text', 'duel_invite', 'duel_update')),
  body text not null default '' check (char_length(body) <= 1000),
  challenge_id uuid references public.challenges (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id),
  check ((kind = 'text') = (challenge_id is null)),
  check (kind <> 'text' or char_length(btrim(body)) >= 1)
);
create index direct_messages_sender_idx on public.direct_messages (sender_id, created_at desc);
create index direct_messages_recipient_idx on public.direct_messages (recipient_id, created_at desc);

alter table public.direct_messages enable row level security;
create policy "read own direct messages" on public.direct_messages
  for select using (
    auth.uid() in (sender_id, recipient_id)
    and not public.is_blocked_between(sender_id, recipient_id)
  );
-- Only text, only to friends. Invites and their answers come from the functions below.
create policy "message friends" on public.direct_messages
  for insert with check (
    sender_id = auth.uid() and kind = 'text' and public.are_friends(sender_id, recipient_id)
  );
create policy "delete own direct messages" on public.direct_messages
  for delete using (sender_id = auth.uid());

alter publication supabase_realtime add table public.direct_messages;

-- True when the two people have a 1v1 that's waiting for an answer or hasn't finished.
-- (A Race to Distance with no time limit ends when someone reaches the distance, which the
-- app works out; the app checks that case before sending.)
create function public.has_open_duel(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from challenges
    where kind = 'duel'
      and ((creator_id = a and opponent_id = b) or (creator_id = b and opponent_id = a))
      and (
        (invite_status = 'pending' and not (start_mode = 'scheduled' and starts_at <= now()))
        or (invite_status = 'accepted' and (starts_at is null or grace_ends_at > now()))
      )
  );
$$;

-- Send a 1v1 challenge to a friend. The app works out the window from the start option
-- (none for "Start later" and "Start on acceptance").
create function public.create_duel(
  p_opponent uuid,
  p_title text,
  p_description text,
  p_format text,
  p_rules jsonb,
  p_duration jsonb,
  p_start_mode text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_grace_ends_at timestamptz,
  p_time_zone text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  new_id uuid;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if not public.are_friends(me, p_opponent) then raise exception 'You can only challenge friends.'; end if;
  if public.has_open_duel(me, p_opponent) then
    raise exception 'You already have a 1v1 with them. Finish that one first.';
  end if;
  if p_start_mode = 'scheduled' and (p_starts_at is null or p_starts_at <= now()) then
    raise exception 'Pick a start time in the future.';
  end if;

  insert into challenges (
    creator_id, kind, opponent_id, invite_status, start_mode, title, description, format, rules, duration,
    starts_at, ends_at, grace_ends_at, time_zone
  ) values (
    me, 'duel', p_opponent, 'pending', p_start_mode, p_title, p_description, p_format, p_rules, p_duration,
    p_starts_at, p_ends_at, p_grace_ends_at, coalesce(p_time_zone, 'UTC')
  ) returning id into new_id;

  insert into participants (challenge_id, user_id) values (new_id, me);
  insert into direct_messages (sender_id, recipient_id, kind, body, challenge_id)
  values (me, p_opponent, 'duel_invite', p_title, new_id);
  return new_id;
end;
$$;

-- The opponent accepts or declines. A scheduled invite expires once its start time passes.
create function public.respond_to_duel(challenge uuid, accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  ch challenges;
  ends timestamptz;
begin
  select * into ch from challenges where id = challenge and kind = 'duel' for update;
  if ch is null or ch.opponent_id <> auth.uid() then raise exception 'Challenge not found'; end if;
  if ch.invite_status <> 'pending' then raise exception 'This challenge invite is no longer open.'; end if;
  if ch.start_mode = 'scheduled' and ch.starts_at <= now() then
    raise exception 'This invite expired: its start time has passed.';
  end if;

  if not accept then
    update challenges set invite_status = 'declined' where id = ch.id;
  else
    insert into participants (challenge_id, user_id) values (ch.id, auth.uid())
    on conflict (challenge_id, user_id) do update set status = 'active', joined_at = now();
    update challenges set invite_status = 'accepted' where id = ch.id;
    if ch.start_mode = 'on_accept' then
      if ch.duration is null then
        ends := null;
      elsif ch.duration ->> 'unit' = 'months' then
        ends := now() + make_interval(months => (ch.duration ->> 'count')::int);
      elsif ch.duration ->> 'unit' = 'hours' then
        ends := now() + make_interval(hours => (ch.duration ->> 'count')::int);
      else
        ends := now() + make_interval(days => (ch.duration ->> 'count')::int);
      end if;
      update challenges set starts_at = now(), ends_at = ends, grace_ends_at = ends + interval '24 hours'
      where id = ch.id;
    end if;
  end if;

  insert into direct_messages (sender_id, recipient_id, kind, body, challenge_id)
  values (auth.uid(), ch.creator_id, 'duel_update', case when accept then 'accepted' else 'declined' end, ch.id);
end;
$$;

-- The sender takes back an invite that hasn't been answered.
create function public.cancel_duel(challenge uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  ch challenges;
begin
  select * into ch from challenges where id = challenge and kind = 'duel' for update;
  if ch is null or ch.creator_id <> auth.uid() then raise exception 'Challenge not found'; end if;
  if ch.invite_status <> 'pending' then raise exception 'This challenge invite is no longer open.'; end if;
  update challenges set invite_status = 'cancelled' where id = ch.id;
  insert into direct_messages (sender_id, recipient_id, kind, body, challenge_id)
  values (auth.uid(), ch.opponent_id, 'duel_update', 'cancelled', ch.id);
end;
$$;

-- A "Start later" 1v1 can only be started once it's been accepted.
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
  if ch.kind = 'duel' and ch.invite_status <> 'accepted' then
    raise exception 'wait for your opponent to accept first';
  end if;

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

-- ---------------------------------------------------------------------------
-- Block and report
-- ---------------------------------------------------------------------------
-- Ends the friendship (and any request), and takes back unanswered 1v1 invites between you.
create function public.block_user(target uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in'; end if;
  if target = me then raise exception 'You can''t block yourself.'; end if;
  insert into blocks (blocker_id, blocked_id) values (me, target) on conflict do nothing;
  delete from friendships
  where (requester_id = me and addressee_id = target) or (requester_id = target and addressee_id = me);
  update challenges set invite_status = 'cancelled'
  where kind = 'duel' and invite_status = 'pending'
    and ((creator_id = me and opponent_id = target) or (creator_id = target and opponent_id = me));
end;
$$;

-- The people you've blocked, with their names, so you can unblock them.
create function public.list_blocked()
returns table (user_id uuid, display_name text, blocked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.blocked_id, p.display_name, b.created_at
  from blocks b join profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 60),
  details text check (char_length(details) <= 1000),
  created_at timestamptz not null default now(),
  check (reporter_id <> reported_id)
);
alter table public.reports enable row level security;
-- Write-only from the app: reports are read in the Supabase dashboard.
create policy "send reports" on public.reports for insert with check (reporter_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Grants (this project doesn't grant new tables to the API roles automatically)
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.blocks, public.friend_codes, public.direct_messages, public.reports
  to anon, authenticated;
grant execute on function
  public.is_blocked_between(uuid, uuid),
  public.are_friends(uuid, uuid),
  public.shares_space_with(uuid),
  public.my_friend_code(),
  public.new_friend_code(),
  public.send_friend_request(text),
  public.send_friend_request_to(uuid),
  public.respond_to_friend_request(uuid, boolean),
  public.friend_request_profiles(),
  public.has_open_duel(uuid, uuid),
  public.create_duel(uuid, text, text, text, jsonb, jsonb, text, timestamptz, timestamptz, timestamptz, text),
  public.respond_to_duel(uuid, boolean),
  public.cancel_duel(uuid),
  public.start_challenge(uuid),
  public.block_user(uuid),
  public.list_blocked()
  to authenticated;
-- Internal helpers: called only by the functions above.
revoke execute on function public.request_friend(uuid) from public, anon, authenticated;
revoke execute on function public.random_friend_code() from public, anon, authenticated;

-- ===== 20261210000000_message_likes.sql =====

-- Runaway: double-tap to like a message, in one-to-one chats and challenge group chats.
-- Anyone who can see a message can like it; likes are seen by everyone who can see the message.

create table public.message_likes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  direct_message_id uuid references public.direct_messages (id) on delete cascade,
  challenge_message_id uuid references public.challenge_messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((direct_message_id is null) <> (challenge_message_id is null))
);
create unique index message_likes_direct_once on public.message_likes (direct_message_id, user_id)
  where direct_message_id is not null;
create unique index message_likes_challenge_once on public.message_likes (challenge_message_id, user_id)
  where challenge_message_id is not null;

alter table public.message_likes enable row level security;

-- The checks below read the message tables with your own access, so you only see (and can only
-- like) messages you can already read.
create policy "see likes on messages you can see" on public.message_likes
  for select using (
    exists (select 1 from public.direct_messages m where m.id = direct_message_id)
    or exists (select 1 from public.challenge_messages m where m.id = challenge_message_id)
  );
create policy "like messages you can see" on public.message_likes
  for insert with check (
    user_id = auth.uid()
    and (
      exists (select 1 from public.direct_messages m where m.id = direct_message_id)
      or exists (select 1 from public.challenge_messages m where m.id = challenge_message_id)
    )
  );
create policy "unlike" on public.message_likes for delete using (user_id = auth.uid());

-- Hearts appear live in an open chat.
alter publication supabase_realtime add table public.message_likes;

-- This project doesn't grant new tables to the API roles automatically.
grant select, insert, delete on public.message_likes to anon, authenticated;
