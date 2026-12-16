begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

select ok(
  has_function_privilege('authenticated', 'public.get_duo_streaks(text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.get_duo_streaks(text)', 'EXECUTE')
  and not has_function_privilege('public', 'public.get_duo_streaks(text)', 'EXECUTE')
  and not has_function_privilege('service_role', 'public.get_duo_streaks(text)', 'EXECUTE'),
  'duo streaks are executable only by signed-in clients');
select ok(
  (select prosecdef and provolatile = 's' and proconfig = array['search_path=""']::text[]
     from pg_proc where oid = 'public.get_duo_streaks(text)'::regprocedure),
  'duo streaks are a read-only definer with a pinned search path');

-- a: caller. b: main partner. c: partner across a timezone boundary.
-- d: b's other partner. e: partner seen only today. f: only interrupted rounds with a.
insert into auth.users(id, email) values
 ('00000000-0000-4000-8000-00000000d5a1', 'streak-a@example.invalid'),
 ('00000000-0000-4000-8000-00000000d5b1', 'streak-b@example.invalid'),
 ('00000000-0000-4000-8000-00000000d5c1', 'streak-c@example.invalid'),
 ('00000000-0000-4000-8000-00000000d5d1', 'streak-d@example.invalid'),
 ('00000000-0000-4000-8000-00000000d5e1', 'streak-e@example.invalid'),
 ('00000000-0000-4000-8000-00000000d5f1', 'streak-f@example.invalid');

-- Days are Los Angeles calendar days relative to now(), which is fixed for the transaction.
create temp table fixture(n int, members text[], completed boolean, ended_at timestamptz) on commit drop;
create function pg_temp.la(days_ago int, local_time time) returns timestamptz language sql stable as $$
  select (((now() at time zone 'America/Los_Angeles')::date - days_ago) + local_time) at time zone 'America/Los_Angeles'
$$;
insert into fixture values
 -- a+b: current run yesterday, 2 (twice) and 3 days ago, older run of 5 days.
 (1, '{a,b}', true, pg_temp.la(1, '12:00')),
 (2, '{a,b}', true, pg_temp.la(2, '18:00')),
 (3, '{a,b}', true, pg_temp.la(2, '12:00')),
 (4, '{a,b}', true, pg_temp.la(3, '12:00')),
 (5, '{a,b}', true, pg_temp.la(10, '12:00')),
 (6, '{a,b}', true, pg_temp.la(11, '12:00')),
 (7, '{a,b}', true, pg_temp.la(12, '12:00')),
 (8, '{a,b}', true, pg_temp.la(13, '12:00')),
 (9, '{a,b}', true, pg_temp.la(14, '12:00')),
 -- Neither an interrupted duo round today nor a's solo rounds extend a+b.
 (10, '{a,b}', false, now()),
 (11, '{a}', true, now()),
 (12, '{a}', true, pg_temp.la(4, '12:00')),
 -- Other pairs on the bridging days.
 (13, '{a,c}', true, pg_temp.la(4, '12:00')),
 (14, '{b,d}', true, pg_temp.la(4, '12:00')),
 (15, '{b,d}', true, now()),
 -- One Los Angeles day that spans two UTC days.
 (16, '{a,c}', true, pg_temp.la(20, '00:30')),
 (17, '{a,c}', true, pg_temp.la(20, '23:30')),
 (18, '{a,e}', true, now()),
 (19, '{a,f}', false, now());
insert into public.sessions(id, room_code, focus_duration, break_duration, actual_focus, completed, started_at, ended_at)
select ('50000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'streak-test', 1500, 300, 1000 + n, completed,
       ended_at - interval '25 minutes', ended_at
  from fixture;
insert into public.session_participants(session_id, user_id)
select ('50000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, ('00000000-0000-4000-8000-00000000d5' || m || '1')::uuid
  from fixture, unnest(members) m;

set local role anon;
select throws_ok($$select * from public.get_duo_streaks('UTC')$$, '42501', null, 'anonymous callers are refused');

set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$select * from public.get_duo_streaks('UTC')$$, '42501', 'Not authenticated', 'a missing user is refused');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d5a1', true);
select throws_ok($$select * from public.get_duo_streaks('Not/A_Zone')$$, '22023', 'Invalid timezone', 'an unknown timezone is rejected');
select throws_ok($$select * from public.get_duo_streaks(null)$$, '22023', 'Invalid timezone', 'a null timezone is rejected');

select results_eq(
  $$select partner_id, current_streak, best_streak, sessions_together from public.get_duo_streaks('America/Los_Angeles') order by partner_id$$,
  $$values ('00000000-0000-4000-8000-00000000d5b1'::uuid, 3, 5, 9::bigint),
           ('00000000-0000-4000-8000-00000000d5c1'::uuid, 0, 1, 3::bigint),
           ('00000000-0000-4000-8000-00000000d5e1'::uuid, 1, 1, 1::bigint)$$,
  'streaks count distinct local days of completed rounds with that partner only, kept alive through yesterday');

select results_eq(
  $$select partner_id, partner_name, total_co_focus_time, sessions_together from public.get_duo_streaks('America/Los_Angeles') order by partner_id$$,
  $$select partner_id, partner_name, total_co_focus_time, sessions_together from public.get_duo_stats() order by partner_id$$,
  'milestone totals match get_duo_stats');

select is(
  (select best_streak from public.get_duo_streaks('UTC') where partner_id = '00000000-0000-4000-8000-00000000d5c1'),
  2, 'the same rounds fall on two consecutive days in UTC');
select is(
  (select best_streak from public.get_duo_streaks() where partner_id = '00000000-0000-4000-8000-00000000d5c1'),
  2, 'the timezone defaults to UTC');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d5b1', true);
select results_eq(
  $$select partner_id, current_streak, best_streak, sessions_together from public.get_duo_streaks('America/Los_Angeles') order by partner_id$$,
  $$values ('00000000-0000-4000-8000-00000000d5a1'::uuid, 3, 5, 9::bigint),
           ('00000000-0000-4000-8000-00000000d5d1'::uuid, 1, 1, 2::bigint)$$,
  'both partners see the same pair streak, and each pair is counted separately');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000d5f1', true);
select is_empty($$select * from public.get_duo_streaks('UTC')$$, 'interrupted-only partners have no row');

reset role;
select * from finish();
rollback;
