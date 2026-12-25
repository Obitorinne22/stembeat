-- People search that forgives typos (user, 2026-12-25): «jonh» also finds «john». Adds one read-only
-- function and one extension; no table changes. The app falls back to a plain search without it.
-- Nicknames were already unique regardless of case (profiles.username is citext + unique).
create extension if not exists fuzzystrmatch with schema extensions;

-- Same letters in another order: the commonest typo, two neighbours swapped.
create or replace function public.same_letters(a text, b text) returns boolean
language sql immutable set search_path = '' as $$
  select (select array_agg(c order by c) from unnest(string_to_array(a, null)) c)
       = (select array_agg(c order by c) from unnest(string_to_array(b, null)) c)
$$;

-- Security invoker: the caller's own rights and blocks apply. Closest first: the same name, then
-- names that start with it, contain it, and last the ones that differ by a letter or two.
create or replace function public.search_people(q text, max_rows int default 12)
returns table (id uuid, username text, first_name text, avatar_url text)
language sql stable security invoker set search_path = '' as $$
  with s as (
    select t, char_length(t) as n, case when char_length(t) >= 7 then 2 when char_length(t) >= 4 then 1 else 0 end as typos
    from (select left(lower(btrim(ltrim(btrim(q), '@'))), 40) as t) x
  ),
  people as (
    select p.id, p.username::text as u, p.first_name as f, p.avatar_url as a, lower(p.first_name) as lf,
           lower(btrim(p.first_name || ' ' || coalesce(p.last_name, ''))) as full_name
    from public.profiles p
    where not exists (
      select 1 from public.blocks b where b.blocker_id = (select auth.uid()) and b.blocked_id = p.id
    )
  ),
  ranked as (
    select people.*, s.t, s.typos, case
        when u = s.t then 0
        when full_name = s.t or lf = s.t then 1
        when starts_with(u, s.t) then 2
        when starts_with(full_name, s.t) then 3
        when strpos(u, s.t) > 0 or strpos(full_name, s.t) > 0 then 4
      end as place, d.away
    from people cross join s
    -- The whole name, or its beginning as long as what is typed so far.
    cross join lateral (
      select min(case when l.v = 2 and public.same_letters(w.word, s.t) then 1 else l.v end) as away
      from (values (u), (left(u, s.n)), (lf), (left(lf, s.n))) w(word)
      cross join lateral (select extensions.levenshtein_less_equal(w.word, s.t, 2) as v) l
      where s.typos > 0 and abs(char_length(w.word) - s.n) <= 2
    ) d
    where s.n >= 2
  )
  select id, u, f, a from ranked
  where place is not null or away <= typos
  order by coalesce(place, 5), away nulls last, char_length(u), u
  limit least(greatest(max_rows, 1), 30)
$$;

revoke execute on function public.same_letters(text, text), public.search_people(text, int) from public;
grant execute on function public.same_letters(text, text), public.search_people(text, int) to anon, authenticated;
