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
