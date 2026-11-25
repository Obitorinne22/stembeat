-- Team accounts (developer, testers) get Pro for free: the app reads profiles.is_staff after
-- sign-in and switches the plan to Pro. Only the database owner / service role can change it;
-- a user updating their own profile from the app cannot turn it on.
alter table public.profiles add column if not exists is_staff boolean not null default false;

create or replace function public.profiles_keep_staff()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.is_staff := false;
    else
      new.is_staff := old.is_staff;
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.profiles_keep_staff() from public, anon, authenticated;

drop trigger if exists profiles_keep_staff on public.profiles;
create trigger profiles_keep_staff
  before insert or update on public.profiles
  for each row execute function public.profiles_keep_staff();

-- To give someone free Pro (SQL editor in the Supabase dashboard):
--   update public.profiles set is_staff = true
--   where id = (select id from auth.users where email = 'their@mail');
