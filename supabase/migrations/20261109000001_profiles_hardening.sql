-- Trigger-only function: nobody should call it over the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
-- Keep extensions out of the exposed public schema.
create schema if not exists extensions;
alter extension citext set schema extensions;
