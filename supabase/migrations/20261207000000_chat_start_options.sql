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
