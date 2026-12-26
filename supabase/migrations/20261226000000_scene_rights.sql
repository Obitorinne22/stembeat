-- «Сцена» protection (user asked, 2026-12-26): someone else's song must not go public as the
-- uploader's own; owners can claim a stolen track or beat; confirmed violations lead to a warning,
-- a publishing pause and account closure; every post carries a rights label, the base for future
-- monetisation; authors choose whether others may record over their track.
--
-- 1. Rights label on every post (rights_kind) + the statement the author ticked, kept in a log.
-- 2. Audio fingerprint check: the processing server fingerprints the file before it goes up, compares
--    it with what is already on «Сцена», uploads it and signs a receipt. With the shared key set in
--    Vault (name «scene_check_key») every new post must carry a valid receipt; until then the
--    receipt is optional and the check is advisory.
-- 3. Owner claims, review by a person, counter-statement, strikes (1 warning, 2 = 30 days without
--    publishing, 3 within 12 months = account closed), moderation RPCs for staff.
-- 4. Monetisation base: rights verified by staff on request; no money flows yet.
--
-- The app reads the new columns with their own queries, so the feed keeps working before this is applied.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------------------------
-- 1. Rights label
-- own        my music (also music only inspired by someone else's)
-- licensed   my song over a beat bought or licensed from its author
-- derived    built on someone else's recording: cover, remix, verse over another artist's beat
-- open_beat  over an open beat from «Сцена» (credited through based_on)
-- set        DJ set
alter table public.posts add column if not exists rights_kind text not null default 'own'
  check (rights_kind in ('own', 'licensed', 'derived', 'open_beat', 'set'));
-- Where the original is: link or «Artist — Title» (required for derived and licensed).
alter table public.posts add column if not exists original text
  check (original is null or char_length(original) <= 200);
-- Version of the rules the author agreed to, and the exact text of the box they ticked.
alter table public.posts add column if not exists rules_version text
  check (rules_version is null or char_length(rules_version) <= 20);
alter table public.posts add column if not exists rights_statement text
  check (rights_statement is null or char_length(rights_statement) <= 400);
-- Server-owned: set by staff after checking proof (stems, project file, beat licence, distributor report).
alter table public.posts add column if not exists rights_verified boolean not null default false;
-- Server-owned: result of the fingerprint check (unchecked: no receipt; passed; review: looks like
-- another account's post, waits for a person).
alter table public.posts add column if not exists check_status text not null default 'unchecked'
  check (check_status in ('unchecked', 'passed', 'review'));
-- Server-owned: why it is hidden (claim, reports, review, ban), shown to the author.
alter table public.posts add column if not exists hidden_reason text
  check (hidden_reason is null or hidden_reason in ('claim', 'reports', 'review', 'ban', 'original'));
-- Transient: the signed receipt of the check, consumed by the insert trigger.
alter table public.posts add column if not exists check_receipt text;
-- Empty for now: id of a match in an external recognition service, for a later paid check.
alter table public.posts add column if not exists external_match text;

-- Derived and licensed tracks name their original.
alter table public.posts drop constraint if exists posts_original_required;
alter table public.posts add constraint posts_original_required
  check (rights_kind not in ('derived', 'licensed') or char_length(btrim(coalesce(original, ''))) > 0) not valid;

-- Others may record over a track only when it is the author's own music.
alter table public.posts drop constraint if exists posts_open_only_own;
alter table public.posts add constraint posts_open_only_own
  check (not open_stems or rights_kind in ('own', 'licensed')) not valid;

-- Server-owned fields: only the database (security definer functions, triggers) changes them.
-- Replaces the old posts_defaults, which also ran inside our own RPCs and undid their changes.
create or replace function public.posts_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.like_count := 0;
    new.created_at := now();
    new.hidden := false;
    new.hidden_reason := null;
    new.rights_verified := false;
    new.check_status := 'unchecked';
    new.external_match := null;
  else
    new.like_count := old.like_count;
    new.created_at := old.created_at;
    new.user_id := old.user_id;
    new.hidden := old.hidden;
    new.hidden_reason := old.hidden_reason;
    new.rights_verified := old.rights_verified;
    new.check_status := old.check_status;
    new.external_match := old.external_match;
    -- The label and the file are fixed once published: a new label means a new post.
    new.rights_kind := old.rights_kind;
    new.original := old.original;
    new.rules_version := old.rules_version;
    new.rights_statement := old.rights_statement;
    new.audio_path := old.audio_path;
    new.check_receipt := null;
  end if;
  return new;
end $$;
revoke execute on function public.posts_defaults() from public, anon, authenticated;
drop trigger if exists posts_defaults on public.posts;
create trigger posts_defaults before insert or update on public.posts
  for each row execute function public.posts_defaults();

-- Statement log: kept for 3 years even after the post or the account is deleted (no foreign keys).
create table if not exists public.rights_log (
  id bigint generated always as identity primary key,
  post_id uuid not null,
  user_id uuid not null,
  rights_kind text not null,
  original text,
  rules_version text,
  rights_statement text,
  audio_path text,
  check_status text,
  created_at timestamptz not null default now()
);
create index if not exists rights_log_post_idx on public.rights_log (post_id);
alter table public.rights_log enable row level security; -- no policies: staff reads it in the dashboard

-- ---------------------------------------------------------------------------------------------
-- 2. Fingerprints and the signed receipt
create table if not exists public.post_fingerprints (
  post_id uuid primary key references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Chromaprint raw fingerprint, little-endian uint32 values, base64.
  fp text not null,
  duration real,
  created_at timestamptz not null default now()
);
alter table public.post_fingerprints enable row level security;
-- The processing server reads them with the caller's own token to compare a new file.
-- Fingerprints cannot be turned back into sound.
drop policy if exists "fingerprints readable by signed-in users" on public.post_fingerprints;
create policy "fingerprints readable by signed-in users" on public.post_fingerprints for select
  to authenticated using (true);

-- The shared key between the processing server and the database. Null until set in Vault:
--   select vault.create_secret('<long random string>', 'scene_check_key');
-- and the same value as SCENE_CHECK_KEY in the Modal secret «stembeat-scene».
create or replace function public.scene_check_key() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  k text;
begin
  begin
    execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into k using 'scene_check_key';
  exception when others then
    k := null;
  end;
  return nullif(k, '');
end $$;
revoke execute on function public.scene_check_key() from public, anon, authenticated;

create or replace function public.b64url_decode(s text) returns bytea
language sql immutable set search_path = '' as $$
  select decode(rpad(translate(s, '-_', '+/'), ((char_length(s) + 3) / 4) * 4, '='), 'base64')
$$;
revoke execute on function public.b64url_decode(text) from public, anon, authenticated;

-- Receipt = base64url(json) || '.' || hex(hmac_sha256(key, base64url(json))).
-- json: { uid, path, verdict: passed|review, kinds: [...], fp, dur, exp, match_post?, match_user? }
create or replace function public.posts_check_receipt() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k text := public.scene_check_key();
  part text[];
  body jsonb;
begin
  -- Inserts from the app carry the user's token; the dashboard and service jobs do not.
  -- (current_user is the function owner here, so the token is how the app is recognised.)
  if auth.uid() is null then
    return new;
  end if;
  if new.check_receipt is null then
    if k is not null then
      raise exception 'Трек не прошёл проверку перед публикацией. Обнови приложение и попробуй ещё раз'
        using errcode = 'P0001';
    end if;
    return new;
  end if;
  part := string_to_array(new.check_receipt, '.');
  if array_length(part, 1) <> 2 then
    raise exception 'Неверная квитанция проверки' using errcode = 'P0001';
  end if;
  if k is not null and encode(extensions.hmac(part[1], k, 'sha256'), 'hex') <> part[2] then
    raise exception 'Неверная квитанция проверки' using errcode = 'P0001';
  end if;
  body := convert_from(public.b64url_decode(part[1]), 'UTF8')::jsonb;
  if k is not null then
    if body->>'uid' is distinct from auth.uid()::text
       or body->>'path' is distinct from new.audio_path
       or (body->>'exp')::bigint < extract(epoch from now())::bigint then
      raise exception 'Квитанция проверки устарела, попробуй ещё раз' using errcode = 'P0001';
    end if;
    if not (coalesce(body->'kinds', '[]'::jsonb) ? new.rights_kind) then
      raise exception 'Этот файл нельзя выложить с такой отметкой' using errcode = 'P0001';
    end if;
    new.check_status := case when body->>'verdict' = 'review' then 'review' else 'passed' end;
  elsif body->>'verdict' = 'review' and body->>'uid' = auth.uid()::text then
    -- Unsigned receipts are trusted only for what holds the uploader back.
    new.check_status := 'review';
  end if;
  if new.check_status = 'review' then
    new.hidden := true;
    new.hidden_reason := 'review';
  end if;
  return new;
end $$;
revoke execute on function public.posts_check_receipt() from public, anon, authenticated;
drop trigger if exists posts_verify_receipt on public.posts;
-- Named to run after posts_defaults, which clears these fields for app inserts (triggers fire in name order).
create trigger posts_verify_receipt before insert on public.posts
  for each row execute function public.posts_check_receipt();

-- After insert: keep the fingerprint, log the statement, queue a review, drop the receipt.
create or replace function public.posts_after_publish() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  body jsonb;
begin
  if new.check_receipt is not null then
    begin
      body := convert_from(public.b64url_decode(split_part(new.check_receipt, '.', 1)), 'UTF8')::jsonb;
      if body ? 'fp' then
        insert into public.post_fingerprints (post_id, user_id, fp, duration)
        values (new.id, new.user_id, body->>'fp', nullif(body->>'dur', '')::real)
        on conflict (post_id) do nothing;
      end if;
    exception when others then
      body := null;
    end;
    update public.posts set check_receipt = null where id = new.id;
  end if;
  insert into public.rights_log (post_id, user_id, rights_kind, original, rules_version, rights_statement, audio_path, check_status)
  values (new.id, new.user_id, new.rights_kind, new.original, new.rules_version, new.rights_statement, new.audio_path, new.check_status);
  if new.check_status = 'review' then
    insert into public.reports (reporter_id, post_id, reason, kind, details, review_due)
    values (new.user_id, new.id, 'copyright', 'auto',
            'Похож на трек другого аккаунта на Сцене: ' || coalesce(body->>'match_post', '?'),
            now() + interval '3 days');
  end if;
  return null;
end $$;
revoke execute on function public.posts_after_publish() from public, anon, authenticated;
drop trigger if exists posts_after_publish on public.posts;
create trigger posts_after_publish after insert on public.posts
  for each row execute function public.posts_after_publish();

-- A published file cannot be swapped after the check: no overwriting in the «tracks» bucket.
drop policy if exists "users update their own scene files" on storage.objects;
create policy "users update their own scene files" on storage.objects for update
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------------------------
-- 3. Claims, review, strikes
alter table public.reports add column if not exists kind text not null default 'report'
  check (kind in ('report', 'claim', 'auto'));
-- What was taken (claims): the whole track, the beat, the vocals, something else.
alter table public.reports add column if not exists taken text
  check (taken is null or taken in ('track', 'beat', 'vocals', 'other'));
alter table public.reports add column if not exists claimant_name text
  check (claimant_name is null or char_length(claimant_name) <= 120);
alter table public.reports add column if not exists claimant_contact text
  check (claimant_contact is null or char_length(claimant_contact) <= 200);
alter table public.reports add column if not exists original_url text
  check (original_url is null or char_length(original_url) <= 500);
-- «I own the rights or act for the owner, the information is true» + consent to process the data.
alter table public.reports add column if not exists sworn boolean not null default false;
alter table public.reports add column if not exists review_due timestamptz;
alter table public.reports add column if not exists appeal text
  check (appeal is null or char_length(appeal) <= 1000);
alter table public.reports add column if not exists appeal_at timestamptz;
alter table public.reports add column if not exists resolution_note text
  check (resolution_note is null or char_length(resolution_note) <= 500);
alter table public.reports add column if not exists resolved_at timestamptz;
alter table public.reports add column if not exists resolved_by uuid;
-- Kept after the post is deleted (3-year log): who and what it was about.
alter table public.reports add column if not exists post_author_id uuid;
alter table public.reports add column if not exists post_title text;

alter table public.reports drop constraint if exists reports_post_id_fkey;
alter table public.reports add constraint reports_post_id_fkey
  foreign key (post_id) references public.posts (id) on delete set null;
alter table public.reports drop constraint if exists reports_check;
alter table public.reports drop constraint if exists reports_target;
alter table public.reports add constraint reports_target
  check (post_id is not null or profile_id is not null or post_author_id is not null);
alter table public.reports drop constraint if exists reports_claim_complete;
alter table public.reports add constraint reports_claim_complete
  check (kind <> 'claim' or (sworn and taken is not null
    and char_length(btrim(coalesce(claimant_name, ''))) > 0
    and char_length(btrim(coalesce(claimant_contact, ''))) > 0)) not valid;

drop policy if exists "users report as themselves" on public.reports;
create policy "users report as themselves" on public.reports for insert
  with check ((select auth.uid()) = reporter_id and status = 'open' and kind in ('report', 'claim')
    and (kind <> 'claim' or post_id is not null) and appeal is null and resolved_at is null and resolution_note is null);

-- Snapshot of the post on every report; a claim hides the post at once (it must be gone within
-- 24 hours of a notice) and gives the author 3 days for a counter-statement before a person decides.
create or replace function public.reports_before() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.post_id is not null then
    select p.user_id, p.title into new.post_author_id, new.post_title from public.posts p where p.id = new.post_id;
  end if;
  if new.kind = 'claim' then
    new.review_due := now() + interval '3 days';
  end if;
  return new;
end $$;
revoke execute on function public.reports_before() from public, anon, authenticated;
drop trigger if exists reports_before on public.reports;
create trigger reports_before before insert on public.reports
  for each row execute function public.reports_before();

create or replace function public.reports_autohide() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.post_id is null then
    return null;
  end if;
  if new.kind = 'claim' then
    update public.posts set hidden = true, hidden_reason = coalesce(hidden_reason, 'claim') where id = new.post_id;
  elsif new.kind = 'report'
     and (select count(distinct reporter_id) from public.reports
          where post_id = new.post_id and status = 'open' and kind = 'report') >= 3 then
    update public.posts set hidden = true, hidden_reason = coalesce(hidden_reason, 'reports') where id = new.post_id;
  end if;
  return null;
end $$;
revoke execute on function public.reports_autohide() from public, anon, authenticated;

-- Strikes: confirmed violations. Expire after 12 months.
create table if not exists public.strikes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  report_id uuid references public.reports (id) on delete set null,
  post_title text,
  reason text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '12 months',
  revoked boolean not null default false
);
create index if not exists strikes_user_idx on public.strikes (user_id, created_at desc);
alter table public.strikes enable row level security;
drop policy if exists "users see their own strikes" on public.strikes;
create policy "users see their own strikes" on public.strikes for select using ((select auth.uid()) = user_id);

-- Account state. Written only by the moderation functions.
create table if not exists public.account_status (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  publish_paused_until timestamptz,
  closed_at timestamptz,
  note text
);
alter table public.account_status enable row level security;
drop policy if exists "users see their own status" on public.account_status;
create policy "users see their own status" on public.account_status for select using ((select auth.uid()) = user_id);

-- What the author sees: active strikes, pause, closure.
create or replace function public.my_standing() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'strikes', (select count(*) from public.strikes s
                where s.user_id = auth.uid() and not s.revoked and s.expires_at > now()),
    'paused_until', (select a.publish_paused_until from public.account_status a where a.user_id = auth.uid()),
    'closed', (select a.closed_at is not null from public.account_status a where a.user_id = auth.uid())
  )
$$;
revoke execute on function public.my_standing() from public, anon;
grant execute on function public.my_standing() to authenticated;

create or replace function public.can_publish(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from public.account_status a
    where a.user_id = uid and (a.closed_at is not null or a.publish_paused_until > now())
  )
$$;
revoke execute on function public.can_publish(uuid) from public, anon;
grant execute on function public.can_publish(uuid) to authenticated;

drop policy if exists "users publish as themselves" on public.posts;
create policy "users publish as themselves" on public.posts for insert
  with check ((select auth.uid()) = user_id and public.can_publish((select auth.uid())));

-- Claims about the author's own posts, without the claimant's personal data.
create or replace function public.my_claims() returns table (
  id uuid, post_id uuid, post_title text, kind text, reason text, taken text, original_url text,
  status text, created_at timestamptz, review_due timestamptz, appeal text, resolution_note text
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.post_id, r.post_title, r.kind, r.reason, r.taken, r.original_url,
         r.status, r.created_at, r.review_due, r.appeal, r.resolution_note
  from public.reports r
  where r.post_author_id = auth.uid() and r.kind in ('claim', 'auto')
  order by r.created_at desc
  limit 50
$$;
revoke execute on function public.my_claims() from public, anon;
grant execute on function public.my_claims() to authenticated;

-- Counter-statement: the author says the track is theirs or used with permission. Open claims and
-- claims upheld in the last 14 days can be disputed once.
create or replace function public.appeal_claim(p_report uuid, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if char_length(btrim(coalesce(p_text, ''))) < 10 then
    raise exception 'Опиши подробнее, почему трек твой' using errcode = 'P0001';
  end if;
  update public.reports
     set appeal = left(btrim(p_text), 1000), appeal_at = now(),
         status = 'open', review_due = greatest(coalesce(review_due, now()), now() + interval '1 day')
   where id = p_report and post_author_id = auth.uid() and kind in ('claim', 'auto') and appeal is null
     and (status = 'open' or (status = 'resolved' and resolved_at > now() - interval '14 days'));
  if not found then
    raise exception 'Эту жалобу уже нельзя оспорить' using errcode = 'P0001';
  end if;
end $$;
revoke execute on function public.appeal_claim(uuid, text) from public, anon;
grant execute on function public.appeal_claim(uuid, text) to authenticated;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_staff from public.profiles p where p.id = auth.uid()), false)
$$;
revoke execute on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated;

-- Moderation queue for staff (Profile → Модерация).
create or replace function public.staff_reports() returns table (
  id uuid, kind text, reason text, taken text, details text, claimant_name text, claimant_contact text,
  original_url text, status text, created_at timestamptz, review_due timestamptz, appeal text,
  post_id uuid, post_title text, post_author_id uuid, author_username text, profile_id uuid,
  author_strikes bigint
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;
  return query
    select r.id, r.kind, r.reason, r.taken, r.details, r.claimant_name, r.claimant_contact,
           r.original_url, r.status, r.created_at, r.review_due, r.appeal,
           r.post_id, r.post_title, r.post_author_id, pr.username::text, r.profile_id,
           (select count(*) from public.strikes s where s.user_id = r.post_author_id and not s.revoked and s.expires_at > now())
    from public.reports r
    left join public.profiles pr on pr.id = coalesce(r.post_author_id, r.profile_id)
    where r.status = 'open'
    order by (r.kind = 'claim') desc, r.created_at
    limit 100;
end $$;
revoke execute on function public.staff_reports() from public, anon;
grant execute on function public.staff_reports() to authenticated;

-- Apply the strike ladder after a new strike.
create or replace function public.apply_strikes(uid uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  select count(*) into n from public.strikes where user_id = uid and not revoked and expires_at > now();
  if n >= 3 then
    insert into public.account_status (user_id, closed_at, note) values (uid, now(), '3 нарушения за 12 месяцев')
      on conflict (user_id) do update set closed_at = now(), note = excluded.note;
    update public.posts set hidden = true, hidden_reason = coalesce(hidden_reason, 'ban') where user_id = uid;
  elsif n = 2 then
    insert into public.account_status (user_id, publish_paused_until, note) values (uid, now() + interval '30 days', '2 нарушения')
      on conflict (user_id) do update set publish_paused_until = excluded.publish_paused_until, note = excluded.note;
  end if;
  return n;
end $$;
revoke execute on function public.apply_strikes(uuid) from public, anon, authenticated;

-- A person decides: upheld (the post stays hidden, the author gets a strike, tracks recorded over it
-- are hidden too) or rejected (the post comes back if nothing else holds it).
create or replace function public.resolve_report(p_report uuid, p_upheld boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.reports;
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;
  select * into r from public.reports where id = p_report for update;
  if r.id is null then
    raise exception 'no such report';
  end if;
  update public.reports
     set status = case when p_upheld then 'resolved' else 'rejected' end,
         resolved_at = now(), resolved_by = auth.uid(), resolution_note = left(p_note, 500)
   where id = p_report;
  if p_upheld then
    if r.post_id is not null then
      update public.posts set hidden = true, hidden_reason = coalesce(hidden_reason, 'claim') where id = r.post_id;
      update public.posts set hidden = true, hidden_reason = 'original' where based_on = r.post_id;
    end if;
    -- An upheld auto-check or report about content counts as a violation; a profile report is handled by hand.
    if r.post_author_id is not null then
      insert into public.strikes (user_id, report_id, post_title, reason)
      values (r.post_author_id, r.id, r.post_title, r.reason);
      perform public.apply_strikes(r.post_author_id);
    end if;
  else
    -- A counter-statement won after the strike was given: the strike goes too.
    if exists (select 1 from public.strikes s where s.report_id = r.id and not s.revoked) then
      update public.strikes set revoked = true where report_id = r.id;
      perform public.relax_standing(r.post_author_id);
    end if;
  end if;
  if not p_upheld and r.post_id is not null and not exists (
    select 1 from public.reports o where o.post_id = r.post_id and o.status = 'open' and o.kind in ('claim', 'auto')
  ) and not exists (
    select 1 from public.account_status a where a.user_id = r.post_author_id and a.closed_at is not null
  ) then
    update public.posts set hidden = false, hidden_reason = null,
           check_status = case when check_status = 'review' then 'passed' else check_status end
     where id = r.post_id and hidden_reason in ('claim', 'reports', 'review');
  end if;
end $$;
revoke execute on function public.resolve_report(uuid, boolean, text) from public, anon;
grant execute on function public.resolve_report(uuid, boolean, text) to authenticated;

-- Lift a pause or closure that no longer has enough active strikes behind it.
create or replace function public.relax_standing(uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  select count(*) into n from public.strikes where user_id = uid and not revoked and expires_at > now();
  if n < 3 then
    update public.account_status set closed_at = null where user_id = uid and closed_at is not null;
    update public.posts set hidden = false, hidden_reason = null where user_id = uid and hidden_reason = 'ban';
  end if;
  if n < 2 then
    update public.account_status set publish_paused_until = null where user_id = uid;
  end if;
end $$;
revoke execute on function public.relax_standing(uuid) from public, anon, authenticated;

-- Staff can lift a strike (mistake, successful counter-statement found later).
create or replace function public.revoke_strike(p_strike uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid;
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;
  update public.strikes set revoked = true where id = p_strike returning user_id into uid;
  if uid is not null then
    perform public.relax_standing(uid);
  end if;
end $$;
revoke execute on function public.revoke_strike(uuid) from public, anon;
grant execute on function public.revoke_strike(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Monetisation base: the author asks to verify rights with proof; staff confirms.
create table if not exists public.rights_requests (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  proof text not null check (char_length(btrim(proof)) between 10 and 1000),
  status text not null default 'open' check (status in ('open', 'approved', 'rejected')),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index if not exists rights_requests_open_once on public.rights_requests (post_id) where status = 'open';
alter table public.rights_requests enable row level security;
drop policy if exists "authors see their own rights requests" on public.rights_requests;
create policy "authors see their own rights requests" on public.rights_requests for select
  using ((select auth.uid()) = user_id);
drop policy if exists "authors ask for their own posts" on public.rights_requests;
create policy "authors ask for their own posts" on public.rights_requests for insert
  with check ((select auth.uid()) = user_id and status = 'open' and note is null and resolved_at is null
    and exists (select 1 from public.posts p where p.id = post_id and p.user_id = (select auth.uid())
                and p.rights_kind in ('own', 'licensed')));

create or replace function public.staff_rights_requests() returns table (
  id uuid, post_id uuid, post_title text, rights_kind text, original text, username text, proof text, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;
  return query
    select q.id, q.post_id, p.title, p.rights_kind, p.original, pr.username::text, q.proof, q.created_at
    from public.rights_requests q
    join public.posts p on p.id = q.post_id
    join public.profiles pr on pr.id = q.user_id
    where q.status = 'open'
    order by q.created_at
    limit 100;
end $$;
revoke execute on function public.staff_rights_requests() from public, anon;
grant execute on function public.staff_rights_requests() to authenticated;

create or replace function public.resolve_rights_request(p_request uuid, p_ok boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  pid uuid;
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;
  update public.rights_requests
     set status = case when p_ok then 'approved' else 'rejected' end, note = left(p_note, 500), resolved_at = now()
   where id = p_request and status = 'open'
   returning post_id into pid;
  if pid is not null and p_ok then
    update public.posts set rights_verified = true where id = pid;
  end if;
end $$;
revoke execute on function public.resolve_rights_request(uuid, boolean, text) from public, anon;
grant execute on function public.resolve_rights_request(uuid, boolean, text) to authenticated;

-- Can this post earn money later? Own or licensed, rights verified, visible, no open claim, author
-- in good standing. Read as a computed field: posts?select=id,monetizable
create or replace function public.monetizable(p public.posts) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.rights_kind in ('own', 'licensed') and p.rights_verified and not p.hidden
    and p.check_status <> 'review'
    and not exists (select 1 from public.reports r where r.post_id = p.id and r.status = 'open' and r.kind in ('claim', 'auto'))
    and public.can_publish(p.user_id)
$$;
revoke execute on function public.monetizable(public.posts) from public;
grant execute on function public.monetizable(public.posts) to anon, authenticated;

notify pgrst, 'reload schema';
