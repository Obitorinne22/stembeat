-- «Сцена»: albums and playlists (user asked, 2026-11-09). An album holds only its author's own
-- posts; a playlist can hold anyone's. Everyone can read them; only the owner edits.

create table public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('album', 'playlist')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text check (description is null or char_length(description) <= 300),
  item_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index collections_user_idx on public.collections (user_id, updated_at desc);

alter table public.collections enable row level security;
create policy "collections are readable by everyone" on public.collections for select using (true);
create policy "users create their own collections" on public.collections for insert
  with check ((select auth.uid()) = user_id);
create policy "users edit their own collections" on public.collections for update
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "users delete their own collections" on public.collections for delete
  using ((select auth.uid()) = user_id);

-- Counter, owner and timestamps are server-owned.
create or replace function public.collections_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.item_count := 0;
    new.created_at := now();
  else
    new.item_count := old.item_count;
    new.created_at := old.created_at;
    new.user_id := old.user_id;
    new.kind := old.kind;
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.collections_defaults() from public, anon, authenticated;
create trigger collections_defaults before insert or update on public.collections
  for each row when (pg_trigger_depth() = 0) execute function public.collections_defaults();

create table public.collection_items (
  collection_id uuid not null references public.collections (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  position int not null default 0,
  added_at timestamptz not null default now(),
  primary key (collection_id, post_id)
);
create index collection_items_post_idx on public.collection_items (post_id);

alter table public.collection_items enable row level security;
create policy "collection items are readable by everyone" on public.collection_items for select using (true);
create policy "owners add to their collections" on public.collection_items for insert
  with check (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid())));
create policy "owners reorder their collections" on public.collection_items for update
  using (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid())));
create policy "owners remove from their collections" on public.collection_items for delete
  using (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid())));

-- Albums take only the owner's own posts; a new item goes to the end; the counter follows.
create or replace function public.collection_items_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  select kind, user_id into c from public.collections where id = new.collection_id;
  if c.kind = 'album' and not exists (select 1 from public.posts p where p.id = new.post_id and p.user_id = c.user_id) then
    raise exception 'album holds only its author''s own posts' using errcode = '42501';
  end if;
  new.position := coalesce((select max(position) + 1 from public.collection_items where collection_id = new.collection_id), 0);
  new.added_at := now();
  return new;
end $$;
revoke execute on function public.collection_items_check() from public, anon, authenticated;
create trigger collection_items_check before insert on public.collection_items
  for each row execute function public.collection_items_check();

create or replace function public.collection_items_count() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.collections set item_count = item_count + 1, updated_at = now() where id = new.collection_id;
  else
    update public.collections set item_count = greatest(0, item_count - 1), updated_at = now() where id = old.collection_id;
  end if;
  return null;
end $$;
revoke execute on function public.collection_items_count() from public, anon, authenticated;
create trigger collection_items_count after insert or delete on public.collection_items
  for each row execute function public.collection_items_count();
