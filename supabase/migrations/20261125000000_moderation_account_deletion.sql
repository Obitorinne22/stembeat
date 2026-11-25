-- App Store / Google Play requirements (user asked for the release step, 2026-11-25):
-- 1. Users can report a post or a profile and block an author (Apple guideline 1.2, user content).
-- 2. Users can delete their account from inside the app (Apple 5.1.1(v), Google Play account deletion).

-- Hidden posts: set automatically after reports from 3 different people, or by hand in the dashboard
-- (copyright claims). The author still sees their own hidden post.
alter table public.posts add column if not exists hidden boolean not null default false;

drop policy if exists "posts are readable by everyone" on public.posts;
create policy "visible posts are readable by everyone" on public.posts for select
  using (not hidden or (select auth.uid()) = user_id);

-- Authors cannot unhide their own posts: hidden is server-owned like the counters.
create or replace function public.posts_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.like_count := 0;
    new.created_at := now();
    new.hidden := false;
  else
    new.like_count := old.like_count;
    new.created_at := old.created_at;
    new.user_id := old.user_id;
    new.hidden := old.hidden;
  end if;
  return new;
end $$;
revoke execute on function public.posts_defaults() from public, anon, authenticated;

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid references public.posts (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('copyright', 'offensive', 'spam', 'impersonation', 'other')),
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'open' check (status in ('open', 'resolved', 'rejected')),
  created_at timestamptz not null default now(),
  check (post_id is not null or profile_id is not null)
);
create index reports_open_idx on public.reports (created_at desc) where status = 'open';
create unique index reports_once_per_post on public.reports (reporter_id, post_id) where post_id is not null;

alter table public.reports enable row level security;
-- People only file reports; reading and resolving them is done in the dashboard (service role).
create policy "users report as themselves" on public.reports for insert
  with check ((select auth.uid()) = reporter_id and status = 'open');

create or replace function public.reports_autohide() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.post_id is not null
     and (select count(distinct reporter_id) from public.reports where post_id = new.post_id and status = 'open') >= 3 then
    update public.posts set hidden = true where id = new.post_id;
  end if;
  return null;
end $$;
revoke execute on function public.reports_autohide() from public, anon, authenticated;
create trigger reports_autohide after insert on public.reports
  for each row execute function public.reports_autohide();

create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
create policy "users see their own blocks" on public.blocks for select using ((select auth.uid()) = blocker_id);
create policy "users block as themselves" on public.blocks for insert with check ((select auth.uid()) = blocker_id);
create policy "users unblock as themselves" on public.blocks for delete using ((select auth.uid()) = blocker_id);

-- Blocking also ends the follow in both directions.
create or replace function public.blocks_unfollow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and followee_id = new.blocked_id)
     or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  return null;
end $$;
revoke execute on function public.blocks_unfollow() from public, anon, authenticated;
create trigger blocks_unfollow after insert on public.blocks
  for each row execute function public.blocks_unfollow();

-- Account deletion. The app first removes the user's files from Storage (Storage forbids deleting
-- objects with SQL), then calls this. Deleting the auth user cascades to profiles and from there to
-- posts, likes, follows, collections, reports and blocks.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = uid;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
