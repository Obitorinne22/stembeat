-- Consents given in the app: which version of the documents a person accepted and when (user,
-- 2026-12-25). A table of its own because profiles are public. One row per version, never edited by
-- the app directly: only through accept_documents(), so the time always comes from the server.
create table public.consents (
  user_id uuid not null references auth.users (id) on delete cascade,
  terms_version text not null check (char_length(terms_version) between 1 and 40),
  consent_version text not null check (char_length(consent_version) between 1 and 40),
  consent_accepted_at timestamptz not null default now(),
  public_profile_consent_at timestamptz,
  primary key (user_id, terms_version, consent_version)
);

alter table public.consents enable row level security;
revoke all on public.consents from anon, authenticated;
grant select on public.consents to authenticated;
create policy "people see their own consents" on public.consents for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.accept_documents(terms_version text, consent_version text, public_profile boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or public.is_anonymous_user() then
    raise exception 'not signed in';
  end if;
  insert into public.consents as c (user_id, terms_version, consent_version, public_profile_consent_at)
  values (uid, accept_documents.terms_version, accept_documents.consent_version, case when public_profile then now() end)
  -- Accepting again keeps the first date.
  on conflict on constraint consents_pkey do update
    set public_profile_consent_at = coalesce(c.public_profile_consent_at, excluded.public_profile_consent_at);
end $$;
revoke execute on function public.accept_documents(text, text, boolean) from public, anon;
grant execute on function public.accept_documents(text, text, boolean) to authenticated;
