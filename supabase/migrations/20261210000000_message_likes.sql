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
