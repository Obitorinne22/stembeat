-- Albums and playlists from Медиатека (user asked, 2026-11-23): own cover, private or public, and
-- the owner sets the track order. Private ones are seen only by their owner, items included.

alter table public.collections
  add column is_public boolean not null default true,
  add column cover_path text check (cover_path is null or char_length(cover_path) <= 200);

drop policy "collections are readable by everyone" on public.collections;
create policy "public collections and my own are readable" on public.collections for select
  using (is_public or (select auth.uid()) = user_id);

-- The subquery sees collections through the policy above, so items of someone's private
-- playlist stay hidden too.
drop policy "collection items are readable by everyone" on public.collection_items;
create policy "items of readable collections are readable" on public.collection_items for select
  using (exists (select 1 from public.collections c where c.id = collection_id));

-- New order in one call: positions follow the array. Runs as the caller, so the
-- "owners reorder their collections" policy limits it to the owner's own collections.
create or replace function public.reorder_collection(p_collection uuid, p_posts uuid[])
returns void language sql security invoker set search_path = '' as $$
  update public.collection_items i
     set position = o.n - 1
    from unnest(p_posts) with ordinality as o(post_id, n)
   where i.collection_id = p_collection and i.post_id = o.post_id;
  update public.collections set updated_at = now() where id = p_collection;
$$;
revoke execute on function public.reorder_collection(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_collection(uuid, uuid[]) to authenticated;
