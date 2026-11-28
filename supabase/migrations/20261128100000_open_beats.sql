-- «Сцена» = open beats (plan point 3, 2026-11-28): a song recorded over an open beat from «Сцена»
-- credits it. The app reads it separately (fetchCredit), so the feed works before this is applied.
alter table public.posts add column if not exists based_on uuid references public.posts (id) on delete set null;
create index if not exists posts_based_on_idx on public.posts (based_on) where based_on is not null;

-- Only an open-stems track can be credited as a beat: someone else's closed track cannot be claimed.
create or replace function public.posts_check_based_on() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.based_on is not null and not exists (
    select 1 from public.posts p where p.id = new.based_on and p.open_stems and p.kind = 'track'
  ) then
    new.based_on := null;
  end if;
  return new;
end $$;
revoke execute on function public.posts_check_based_on() from public, anon, authenticated;
drop trigger if exists posts_check_based_on on public.posts;
create trigger posts_check_based_on before insert or update of based_on on public.posts
  for each row execute function public.posts_check_based_on();
