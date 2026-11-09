-- Public user profiles for StemBeat: first name (required), last name (optional), unique nickname.
create extension if not exists citext;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 40),
  last_name text check (last_name is null or char_length(last_name) <= 40),
  username citext not null unique check (username ~ '^[a-z0-9_.]{3,24}$'),
  bio text check (bio is null or char_length(bio) <= 160),
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Profiles are public (shared tracks show the author); only the owner can write.
create policy "profiles are readable by everyone" on public.profiles for select using (true);
create policy "users insert their own profile" on public.profiles for insert with check ((select auth.uid()) = id);
create policy "users update their own profile" on public.profiles for update using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Email sign-up passes first_name/last_name/username in user metadata: create the profile right away,
-- even before the email is confirmed. Apple/Google users have no username yet and fill it in onboarding.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  uname text := lower(new.raw_user_meta_data ->> 'username');
  fname text := btrim(coalesce(new.raw_user_meta_data ->> 'first_name', ''));
begin
  if uname ~ '^[a-z0-9_.]{3,24}$' and fname <> '' then
    insert into public.profiles (id, first_name, last_name, username)
    values (new.id, fname, nullif(btrim(new.raw_user_meta_data ->> 'last_name'), ''), uname)
    on conflict do nothing;
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Avatars: public bucket, each user writes only into their own folder <uid>/...
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict (id) do nothing;

create policy "avatar images are public" on storage.objects for select using (bucket_id = 'avatars');
create policy "users upload their own avatar" on storage.objects for insert
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "users update their own avatar" on storage.objects for update
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "users delete their own avatar" on storage.objects for delete
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
