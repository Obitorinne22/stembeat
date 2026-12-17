-- Guests («Без аккаунта») get a Supabase anonymous session so the processing server can count
-- their Free quota (app: lib/auth.ts ensureServerSession). Anonymous users have the role
-- `authenticated`, so the existing «as themselves» policies would let them like, follow, report,
-- publish or create a profile. These RESTRICTIVE policies keep guests read-only in Supabase.
--
-- Prerequisite in the dashboard (not done by this file): Authentication → Sign In / Providers →
-- «Allow anonymous sign-ins» ON. Keep CAPTCHA / the default per-IP rate limit for anonymous sign-ins.
-- NOT APPLIED automatically: apply after review, before enabling anonymous sign-ins.

create or replace function public.is_anonymous_user() returns boolean
language sql stable
set search_path = ''
as $$ select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) $$;

do $$
declare
  t text;
  op text;
begin
  foreach t in array array['profiles', 'posts', 'likes', 'follows', 'collections', 'collection_items', 'reports', 'blocks']
  loop
    if to_regclass('public.' || t) is null then
      continue;  -- a table from a migration that is not applied yet
    end if;
    foreach op in array array['insert', 'update', 'delete']
    loop
      execute format('drop policy if exists %I on public.%I', 'guests are read-only ' || op, t);
      if op = 'insert' then
        execute format(
          'create policy %I on public.%I as restrictive for insert to authenticated with check (not public.is_anonymous_user())',
          'guests are read-only ' || op, t);
      else
        execute format(
          'create policy %I on public.%I as restrictive for %s to authenticated using (not public.is_anonymous_user())',
          'guests are read-only ' || op, t, op);
      end if;
    end loop;
  end loop;
end $$;

-- Avatars and «Сцена» files.
drop policy if exists "guests upload nothing" on storage.objects;
create policy "guests upload nothing" on storage.objects as restrictive for insert to authenticated
  with check (not public.is_anonymous_user());
drop policy if exists "guests change nothing" on storage.objects;
create policy "guests change nothing" on storage.objects as restrictive for update to authenticated
  using (not public.is_anonymous_user());
drop policy if exists "guests delete nothing" on storage.objects;
create policy "guests delete nothing" on storage.objects as restrictive for delete to authenticated
  using (not public.is_anonymous_user());
