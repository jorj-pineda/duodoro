begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- Performance advisor contract: every foreign key has an index led by its
-- columns, and no policy calls an auth function once per row.

select is(
  (
    select coalesce(array_agg(c.conrelid::regclass || '.' || c.conname order by c.conrelid::regclass::text, c.conname), '{}')
      from pg_constraint c
     where c.contype = 'f'
       and c.connamespace = 'public'::regnamespace
       and not exists (
         select 1
           from pg_index i
          where i.indrelid = c.conrelid
            and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey::int2[]
       )
  ),
  '{}'::text[],
  'every public foreign key has an index led by its columns'
);

select is(
  (
    select coalesce(array_agg(tablename || '.' || policyname order by tablename, policyname), '{}')
      from pg_policies
     where schemaname = 'public'
       and regexp_replace(
             coalesce(qual, '') || ' ' || coalesce(with_check, ''),
             '\( SELECT auth\.\w+\(\) AS \w+\)', '', 'g'
           ) ~ 'auth\.\w+\('
  ),
  '{}'::text[],
  'no public policy evaluates an auth function per row'
);

-- The rewritten policies still admit and refuse the same rows.
-- A and B are friends. C has a pending request to A. A is in the live
-- session s1 with B, and has history with C in s2. s3 is C's alone.
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-00000000000a', 'policy-a@example.com'),
 ('00000000-0000-0000-0000-00000000000b', 'policy-b@example.com'),
 ('00000000-0000-0000-0000-00000000000c', 'policy-c@example.com');
insert into public.friendships(id, requester_id, addressee_id, status) values
 ('10000000-0000-0000-0000-0000000000ab', '00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'accepted'),
 ('10000000-0000-0000-0000-0000000000ca', '00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000a', 'pending');
insert into public.premium_grants(user_id, email) values
 ('00000000-0000-0000-0000-00000000000a', 'policy-a@example.com'),
 ('00000000-0000-0000-0000-00000000000b', 'policy-b@example.com');
insert into public.sessions(id, room_code, focus_duration, break_duration, actual_focus, started_at) values
 ('20000000-0000-0000-0000-000000000001', 'room-ab', 1500, 300, 1500, now() - interval '1 hour'),
 ('20000000-0000-0000-0000-000000000002', 'room-ac', 1500, 300, 1500, now() - interval '2 hours'),
 ('20000000-0000-0000-0000-000000000003', 'room-c', 1500, 300, 1500, now() - interval '3 hours');
insert into public.session_participants(session_id, user_id) values
 ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a'),
 ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b'),
 ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a'),
 ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c'),
 ('20000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000c');
update public.profiles set current_session_id = '20000000-0000-0000-0000-000000000001'
 where id = '00000000-0000-0000-0000-00000000000a';
insert into public.shared_daily_goals(id, friendship_id, created_by, target_minutes, timezone) values
 ('30000000-0000-0000-0000-0000000000ab', '10000000-0000-0000-0000-0000000000ab', '00000000-0000-0000-0000-00000000000a', 60, 'UTC'),
 ('30000000-0000-0000-0000-0000000000ca', '10000000-0000-0000-0000-0000000000ca', '00000000-0000-0000-0000-00000000000c', 60, 'UTC');
insert into public.tasks(id, owner_id, content, room_code, is_shared) values
 ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'a personal', null, false),
 ('40000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'a old room', 'room-ac', false),
 ('40000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b', 'b shared now', '20000000-0000-0000-0000-000000000001', true),
 ('40000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000b', 'b private now', '20000000-0000-0000-0000-000000000001', false),
 ('40000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-00000000000c', 'c shared history', 'room-ac', true),
 ('40000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-00000000000c', 'c shared alone', 'room-c', true);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

select is(
  (select array_agg(user_id::text) from public.premium_grants),
  array['00000000-0000-0000-0000-00000000000a'],
  'premium_grants_read_own: only the caller''s grant'
);
select is(
  (select array_agg(id::text order by id) from public.friendships),
  array['10000000-0000-0000-0000-0000000000ab', '10000000-0000-0000-0000-0000000000ca'],
  'friendships_read_own: rows where the caller is requester or addressee'
);
select is(
  (select count(*)::int from public.session_participants),
  4,
  'sp_read_own: own rows and co-participants, not unrelated sessions'
);
select is(
  (select array_agg(id::text) from public.shared_daily_goals),
  array['30000000-0000-0000-0000-0000000000ab'],
  'shared_daily_goals_read: only goals on accepted friendships'
);
select is(
  (select array_agg(content order by content) from public.tasks),
  array['a old room', 'a personal', 'b shared now', 'c shared history'],
  'tasks_read: own tasks, shared tasks in the current session and in shared session history'
);

select throws_ok(
  $$insert into public.profiles(id, username, discriminator) values ('00000000-0000-0000-0000-00000000000c', 'intruder', '0001')$$,
  '42501', null,
  'profiles_insert_own: refuses another user''s id'
);
select throws_ok(
  $$insert into public.profiles(id, username, discriminator) values ('00000000-0000-0000-0000-00000000000a', 'again', '0001')$$,
  '23505', null,
  'profiles_insert_own: admits the caller''s id as far as the primary key'
);
with changed as (
  update public.profiles set avatar_config = '{"hat": "policy"}' returning id
)
select is(
  (select array_agg(id::text) from changed),
  array['00000000-0000-0000-0000-00000000000a'],
  'profiles_update_own: updates only the caller''s profile'
);

select lives_ok(
  $$insert into public.tasks(owner_id, content) values ('00000000-0000-0000-0000-00000000000a', 'a new personal')$$,
  'tasks_insert: own personal task'
);
select lives_ok(
  $$insert into public.tasks(owner_id, content, room_code) values ('00000000-0000-0000-0000-00000000000a', 'a new room', '20000000-0000-0000-0000-000000000001')$$,
  'tasks_insert: own task in the current session'
);
select throws_ok(
  $$insert into public.tasks(owner_id, content) values ('00000000-0000-0000-0000-00000000000b', 'forged')$$,
  '42501', null,
  'tasks_insert: refuses another owner'
);
select throws_ok(
  $$insert into public.tasks(owner_id, content, room_code) values ('00000000-0000-0000-0000-00000000000a', 'elsewhere', 'room-ac')$$,
  '42501', null,
  'tasks_insert: refuses a room outside the current session'
);
with changed as (
  update public.tasks set content = content || '!'
   where id in ('40000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000003')
  returning id
)
select is(
  (select array_agg(id::text) from changed),
  array['40000000-0000-0000-0000-000000000001'],
  'tasks_update: changes the caller''s task, not a visible shared one'
);
select throws_ok(
  $$update public.tasks set content = 'moved' where id = '40000000-0000-0000-0000-000000000002'$$,
  '42501', null,
  'tasks_update: an owned task outside the current session fails the check'
);
with deleted as (
  delete from public.tasks where owner_id <> '00000000-0000-0000-0000-00000000000a' returning id
)
select is((select count(*)::int from deleted), 0, 'tasks_delete: refuses tasks the caller does not own');
with deleted as (
  delete from public.tasks where id = '40000000-0000-0000-0000-000000000001' returning id
)
select is((select count(*)::int from deleted), 1, 'tasks_delete: removes the caller''s task');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
with deleted as (
  delete from public.friendships where id = '10000000-0000-0000-0000-0000000000ca' returning id
)
select is((select count(*)::int from deleted), 0, 'friendships_delete: refuses a friendship the caller is not in');
-- No WHERE or RETURNING, so only the delete policy picks the rows.
delete from public.shared_daily_goals;
reset role;
select is(
  (select array_agg(id::text) from public.shared_daily_goals),
  array['30000000-0000-0000-0000-0000000000ca'],
  'shared_daily_goals_delete: refuses a goal on a friendship the caller is not in'
);
set local role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.shared_daily_goals), 0, 'shared_daily_goals_read: hides goals on pending friendships');
delete from public.shared_daily_goals;
with deleted as (
  delete from public.friendships where id = '10000000-0000-0000-0000-0000000000ca' returning id
)
select is((select count(*)::int from deleted), 1, 'friendships_delete: removes a friendship the caller is in');
reset role;

select is(
  (select count(*)::int from public.shared_daily_goals),
  0,
  'shared_daily_goals_delete: removes the goal on the caller''s pending friendship'
);

select * from finish();
rollback;
