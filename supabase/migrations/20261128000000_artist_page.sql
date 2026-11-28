-- Artist page like Spotify / SoundCloud (user asked, 2026-11-28): a wide header picture on the
-- profile, play counts on published tracks, «Топ треки» sorted by plays.

-- 1. Header picture. Stored in the public «avatars» bucket under <uid>/banner-*.jpg, the same
--    folder rules as the avatar, so no new storage policies are needed.
alter table public.profiles add column if not exists banner_url text
  check (banner_url is null or char_length(banner_url) <= 1024);

-- 2. Play counter on posts. Server-owned: the app cannot write it directly, only through count_play().
alter table public.posts add column if not exists play_count bigint not null default 0;
create index if not exists posts_user_plays_idx on public.posts (user_id, play_count desc);

create or replace function public.posts_keep_plays() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.play_count := 0;
    else
      new.play_count := old.play_count;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.posts_keep_plays() from public, anon, authenticated;
drop trigger if exists posts_keep_plays on public.posts;
create trigger posts_keep_plays before insert or update on public.posts
  for each row execute function public.posts_keep_plays();

-- Who listened when: a signed-in listener counts at most once per post per 30 minutes, so replays
-- and seeking back do not inflate the number. Guests count each listen (the app only reports a
-- listen after 30 seconds of playback). Private table: no policies, only count_play() writes it.
create table if not exists public.post_plays (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  played_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_plays enable row level security;

create or replace function public.count_play(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  last timestamptz;
begin
  if uid is not null then
    select played_at into last from public.post_plays where post_id = p_post and user_id = uid;
    if last is not null and last > now() - interval '30 minutes' then
      return;
    end if;
    insert into public.post_plays (post_id, user_id, played_at) values (p_post, uid, now())
      on conflict (post_id, user_id) do update set played_at = excluded.played_at;
  end if;
  update public.posts set play_count = play_count + 1 where id = p_post;
end $$;
revoke execute on function public.count_play(uuid) from public;
grant execute on function public.count_play(uuid) to anon, authenticated;

notify pgrst, 'reload schema';
