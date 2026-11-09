-- «Сцена»: published tracks and DJ sets, likes and follows (user asked, 2026-11-09).
-- Only the author's own music is published: the app asks for rights_confirmed before upload.

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'track' check (kind in ('track', 'set')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  genre text check (genre is null or char_length(genre) <= 30),
  bpm int check (bpm is null or bpm between 40 and 250),
  duration real check (duration is null or duration > 0),
  audio_path text not null,
  cover_path text,
  open_stems boolean not null default false,
  -- DJ sets: [{ "at": seconds, "title": "...", "artist": "..." }]
  tracklist jsonb not null default '[]'::jsonb check (jsonb_typeof(tracklist) = 'array'),
  rights_confirmed boolean not null check (rights_confirmed),
  like_count int not null default 0,
  created_at timestamptz not null default now()
);

create index posts_created_idx on public.posts (created_at desc);
create index posts_user_idx on public.posts (user_id, created_at desc);

alter table public.posts enable row level security;
create policy "posts are readable by everyone" on public.posts for select using (true);
create policy "users publish as themselves" on public.posts for insert with check ((select auth.uid()) = user_id);
create policy "users edit their own posts" on public.posts for update
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "users delete their own posts" on public.posts for delete using ((select auth.uid()) = user_id);

-- Counters and timestamps are server-owned.
create or replace function public.posts_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.like_count := 0;
    new.created_at := now();
  else
    new.like_count := old.like_count;
    new.created_at := old.created_at;
    new.user_id := old.user_id;
  end if;
  return new;
end $$;
revoke execute on function public.posts_defaults() from public, anon, authenticated;
create trigger posts_defaults before insert or update on public.posts
  for each row when (pg_trigger_depth() = 0) execute function public.posts_defaults();

create table public.likes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index likes_post_idx on public.likes (post_id);
alter table public.likes enable row level security;
create policy "likes are readable by everyone" on public.likes for select using (true);
create policy "users like as themselves" on public.likes for insert with check ((select auth.uid()) = user_id);
create policy "users unlike their own likes" on public.likes for delete using ((select auth.uid()) = user_id);

create or replace function public.likes_count() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set like_count = like_count + 1 where id = new.post_id;
  else
    update public.posts set like_count = greatest(0, like_count - 1) where id = old.post_id;
  end if;
  return null;
end $$;
revoke execute on function public.likes_count() from public, anon, authenticated;
create trigger likes_count after insert or delete on public.likes
  for each row execute function public.likes_count();

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on public.follows (followee_id);
alter table public.follows enable row level security;
create policy "follows are readable by everyone" on public.follows for select using (true);
create policy "users follow as themselves" on public.follows for insert with check ((select auth.uid()) = follower_id);
create policy "users unfollow as themselves" on public.follows for delete using ((select auth.uid()) = follower_id);

-- Audio and covers of published posts: public buckets (read by public URL, no listing), each user
-- writes only into <uid>/...
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('tracks', 'tracks', true, 52428800, array['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/aac']),
  ('covers', 'covers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "users upload their own scene files" on storage.objects for insert
  with check (bucket_id in ('tracks', 'covers') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "users update their own scene files" on storage.objects for update
  using (bucket_id in ('tracks', 'covers') and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "users delete their own scene files" on storage.objects for delete
  using (bucket_id in ('tracks', 'covers') and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Storage needs select on the owner's own files for update and delete; public files are read by URL.
create policy "users see their own scene files" on storage.objects for select
  using (bucket_id in ('tracks', 'covers') and (storage.foldername(name))[1] = (select auth.uid())::text);
