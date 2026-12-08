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
