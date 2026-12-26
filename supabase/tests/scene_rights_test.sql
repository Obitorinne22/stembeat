-- Scenario test for 20261226000000_scene_rights.sql. Run with supabase/tests/run.sh (local Postgres).
\set ON_ERROR_STOP 1
\set QUIET 1
insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', '{"username":"author","first_name":"A"}'),
  ('00000000-0000-0000-0000-00000000000b', '{"username":"owner","first_name":"B"}'),
  ('00000000-0000-0000-0000-00000000000c', '{"username":"staff","first_name":"S"}');
update public.profiles set is_staff = true where username = 'staff';

create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'is_anonymous', false)::text, false);
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;
create or replace function pg_temp.receipt(body jsonb, k text) returns text language sql as $$
  select p || '.' || encode(extensions.hmac(p, k, 'sha256'), 'hex')
  from (select rtrim(translate(encode(convert_to(body::text, 'UTF8'), 'base64'), E'+/\n', '-_'), '=') as p) x
$$;
grant all on all tables in schema public to authenticated;

-- 1. Without a key: publishing works without a receipt, server-owned fields are reset.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
insert into public.posts (user_id, title, audio_path, rights_confirmed, rights_kind, rights_verified, hidden, check_status, rules_version, rights_statement)
values (auth.uid(), 'Own', '00000000-0000-0000-0000-00000000000a/1.mp3', true, 'own', true, true, 'passed', '2026-12-26', 'Это моя музыка');
reset role;
select pg_temp.check((select not rights_verified and not hidden and check_status = 'unchecked' from public.posts where title = 'Own'), 'app cannot set server-owned fields');
select pg_temp.check((select count(*) = 1 from public.rights_log where rights_statement = 'Это моя музыка'), 'statement logged');

-- derived without the original is refused; open stems only for own music
set role authenticated;
do $$ begin
  insert into public.posts (user_id, title, audio_path, rights_confirmed, rights_kind) values (auth.uid(), 'D', 'x/2.mp3', true, 'derived');
  raise exception 'derived without original went in';
exception when check_violation then null; end $$;
do $$ begin
  insert into public.posts (user_id, title, audio_path, rights_confirmed, rights_kind, original, open_stems) values (auth.uid(), 'D', 'x/2.mp3', true, 'derived', 'Artist — Song', true);
  raise exception 'open stems on derived went in';
exception when check_violation then null; end $$;
insert into public.posts (user_id, title, audio_path, rights_confirmed, rights_kind, original) values (auth.uid(), 'Cover', 'x/3.mp3', true, 'derived', 'Artist — Song');
-- the label cannot be changed later
update public.posts set rights_kind = 'own', original = null where title = 'Cover';
reset role;
select pg_temp.check((select rights_kind = 'derived' from public.posts where title = 'Cover'), 'label fixed after publishing');

-- An unsigned receipt is trusted only for a «review» verdict (it holds the uploader back).
set role authenticated;
insert into public.posts (user_id, title, audio_path, rights_confirmed, check_receipt)
values (auth.uid(), 'UnsignedReview', 'x/u.mp3', true,
  rtrim(translate(encode(convert_to('{"uid":"00000000-0000-0000-0000-00000000000a","path":"x/u.mp3","verdict":"review","kinds":["own"],"fp":"BBBB","exp":9999999999}', 'UTF8'), 'base64'), E'+/\n', '-_'), '=') || '.unsigned');
insert into public.posts (user_id, title, audio_path, rights_confirmed, check_receipt)
values (auth.uid(), 'UnsignedPass', 'x/v.mp3', true,
  rtrim(translate(encode(convert_to('{"uid":"00000000-0000-0000-0000-00000000000a","path":"x/v.mp3","verdict":"passed","kinds":["own"],"exp":9999999999}', 'UTF8'), 'base64'), E'+/\n', '-_'), '=') || '.unsigned');
reset role;
select pg_temp.check((select hidden and check_status = 'review' from public.posts where title = 'UnsignedReview'), 'unsigned review verdict hides');
select pg_temp.check((select not hidden and check_status = 'unchecked' from public.posts where title = 'UnsignedPass'), 'unsigned pass is not trusted');
delete from public.reports where post_title = 'UnsignedReview';
delete from public.posts where title in ('UnsignedReview', 'UnsignedPass');

-- 2. With a key: a receipt is required and checked.
insert into vault.secrets_t values ('scene_check_key', 'k3y');
set role authenticated;
do $$ begin
  insert into public.posts (user_id, title, audio_path, rights_confirmed) values (auth.uid(), 'NoReceipt', 'x/4.mp3', true);
  raise exception 'no receipt went in';
exception when raise_exception then
  if sqlerrm like 'no receipt%' then raise; end if;
end $$;
do $$ begin
  insert into public.posts (user_id, title, audio_path, rights_confirmed, check_receipt)
  values (auth.uid(), 'Forged', 'x/5.mp3', true, pg_temp.receipt('{"uid":"00000000-0000-0000-0000-00000000000a","path":"x/5.mp3","verdict":"passed","kinds":["own"],"exp":9999999999}', 'wrong'));
  raise exception 'forged receipt went in';
exception when raise_exception then
  if sqlerrm like 'forged%' then raise; end if;
end $$;
insert into public.posts (user_id, title, audio_path, rights_confirmed, check_receipt)
values (auth.uid(), 'Checked', '00000000-0000-0000-0000-00000000000a/6.mp3', true,
  pg_temp.receipt('{"uid":"00000000-0000-0000-0000-00000000000a","path":"00000000-0000-0000-0000-00000000000a/6.mp3","verdict":"passed","kinds":["own","licensed"],"fp":"AAAA","dur":12.5,"exp":9999999999}', 'k3y'));
do $$ begin
  insert into public.posts (user_id, title, audio_path, rights_confirmed, rights_kind, original, check_receipt)
  values (auth.uid(), 'WrongKind', 'x/7.mp3', true, 'derived', 'A — B',
    pg_temp.receipt('{"uid":"00000000-0000-0000-0000-00000000000a","path":"x/7.mp3","verdict":"passed","kinds":["own"],"exp":9999999999}', 'k3y'));
  raise exception 'kind outside the receipt went in';
exception when raise_exception then
  if sqlerrm like 'kind outside%' then raise; end if;
end $$;
reset role;
select pg_temp.check((select check_status = 'passed' and check_receipt is null from public.posts where title = 'Checked'), 'receipt accepted and consumed');
select pg_temp.check((select fp = 'AAAA' from public.post_fingerprints f join public.posts p on p.id = f.post_id where p.title = 'Checked'), 'fingerprint stored');

-- review verdict: hidden, queued for a person
set role authenticated;
insert into public.posts (user_id, title, audio_path, rights_confirmed, check_receipt)
values (auth.uid(), 'Lookalike', '00000000-0000-0000-0000-00000000000a/8.mp3', true,
  pg_temp.receipt('{"uid":"00000000-0000-0000-0000-00000000000a","path":"00000000-0000-0000-0000-00000000000a/8.mp3","verdict":"review","kinds":["own"],"match_post":"p1","exp":9999999999}', 'k3y'));
reset role;
select pg_temp.check((select hidden and hidden_reason = 'review' from public.posts where title = 'Lookalike'), 'lookalike hidden for review');
select pg_temp.check((select count(*) = 1 from public.reports where kind = 'auto' and post_title = 'Lookalike'), 'review queued');
delete from vault.secrets_t;

-- 3. Owner claim: hidden at once, author sees it without the claimant's data, can appeal.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
set role authenticated;
do $$ begin
  insert into public.reports (reporter_id, post_id, reason, kind) values (auth.uid(), (select id from public.posts where title = 'Own'), 'copyright', 'claim');
  raise exception 'incomplete claim went in';
exception when check_violation then null; end $$;
insert into public.reports (reporter_id, post_id, reason, kind, taken, claimant_name, claimant_contact, original_url, sworn)
values (auth.uid(), (select id from public.posts where title = 'Own'), 'copyright', 'claim', 'beat', 'B Owner', 'b@example.com', 'https://example.com/beat', true);
reset role;
select pg_temp.check((select hidden and hidden_reason = 'claim' from public.posts where title = 'Own'), 'claim hides the post at once');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
select pg_temp.check((select count(*) = 1 from public.my_claims() where kind = 'claim' and review_due > now()), 'author sees the claim');
select public.appeal_claim((select id from public.my_claims() where kind = 'claim'), 'Это мой бит, есть файл проекта');
do $$ begin perform public.staff_reports(); raise exception 'non-staff read the queue';
exception when insufficient_privilege then null; end $$;
reset role;

-- 4. Staff upholds: strike 1 = warning; 2 = 30-day pause; 3 = closed.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
set role authenticated;
select pg_temp.check((select count(*) >= 2 from public.staff_reports()), 'staff sees the queue');
select public.resolve_report((select id from public.staff_reports() where kind = 'claim'), true, 'Подтверждено');
reset role;
select pg_temp.check((select count(*) = 1 from public.strikes where user_id = '00000000-0000-0000-0000-00000000000a'), 'strike given');
select pg_temp.check(public.can_publish('00000000-0000-0000-0000-00000000000a'), 'one strike = warning only');
set role authenticated;
select public.resolve_report((select id from public.staff_reports() where kind = 'auto'), true, null);
reset role;
select pg_temp.check(not public.can_publish('00000000-0000-0000-0000-00000000000a'), 'two strikes = publishing paused');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
do $$ begin
  insert into public.posts (user_id, title, audio_path, rights_confirmed) values (auth.uid(), 'Paused', 'x/9.mp3', true);
  raise exception 'paused author published';
exception when insufficient_privilege then null; end $$;
select pg_temp.check((select (public.my_standing()->>'strikes')::int = 2), 'author sees 2 strikes');
reset role;

-- rejected on appeal later: strike revoked, pause lifted
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
select public.appeal_claim((select id from public.my_claims() where kind = 'auto'), 'Это мой трек, на Сцене его перезалил другой человек');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
set role authenticated;
select public.resolve_report((select id from public.staff_reports() where kind = 'auto'), false, 'Встречное заявление принято');
reset role;
select pg_temp.check(public.can_publish('00000000-0000-0000-0000-00000000000a'), 'won appeal lifts the pause');
select pg_temp.check((select not hidden from public.posts where title = 'Lookalike'), 'won appeal brings the post back');

-- 5. Monetisation base
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
set role authenticated;
insert into public.rights_requests (post_id, user_id, proof) values ((select id from public.posts where title = 'Checked'), auth.uid(), 'Файл проекта и стемы, ссылка на дистрибьютора');
do $$ begin
  insert into public.rights_requests (post_id, user_id, proof) values ((select id from public.posts where title = 'Cover'), auth.uid(), 'Кавер, но очень хочу денег');
  raise exception 'derived asked for monetisation';
exception when insufficient_privilege then null; end $$;
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
set role authenticated;
select public.resolve_rights_request((select id from public.staff_rights_requests() limit 1), true, null);
reset role;
select pg_temp.check((select public.monetizable(p) from public.posts p where title = 'Checked'), 'verified own track can earn');
select pg_temp.check((select not public.monetizable(p) from public.posts p where title = 'Cover'), 'cover cannot earn');

-- deleting a post keeps the report and the statement log
delete from public.posts where title = 'Own';
select pg_temp.check((select count(*) = 1 from public.reports where kind = 'claim' and post_id is null and post_title = 'Own'), 'report kept after delete');
select pg_temp.check((select count(*) >= 1 from public.rights_log where rights_statement = 'Это моя музыка'), 'statement kept after delete');
\echo ALL SCENE RIGHTS CHECKS PASSED
