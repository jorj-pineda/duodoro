begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

-- A and B are friends. D has a pending request to A. C knows neither.
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-00000000a501', 'card-a@example.com'),
 ('00000000-0000-0000-0000-00000000b501', 'card-b@example.com'),
 ('00000000-0000-0000-0000-00000000c501', 'card-c@example.com'),
 ('00000000-0000-0000-0000-00000000d501', 'card-d@example.com');
insert into friendships(id, requester_id, addressee_id, status) values
 ('10000000-0000-0000-0000-0000000005ab', '00000000-0000-0000-0000-00000000a501', '00000000-0000-0000-0000-00000000b501', 'accepted'),
 ('10000000-0000-0000-0000-0000000005da', '00000000-0000-0000-0000-00000000d501', '00000000-0000-0000-0000-00000000a501', 'pending');

-- Clients have no direct path to the table; each RPC is definer-owned and pinned.
select ok((select relrowsecurity from pg_class where oid = 'public.postcards'::regclass), 'postcards enforce RLS');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'postcards'), 0,
  'no client policy: reads go through list_postcards');
select ok(not has_table_privilege(grantee, 'public.postcards', privilege), format('%s has no %s on postcards', grantee, privilege))
  from unnest(array['anon', 'authenticated']) grantee, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) privilege;
select ok(
  not has_function_privilege('anon', signature, 'EXECUTE')
  and has_function_privilege('authenticated', signature, 'EXECUTE')
  and (select prosecdef from pg_proc where oid = signature::regprocedure)
  and (select proconfig from pg_proc where oid = signature::regprocedure) = array['search_path=""']::text[],
  format('%s: authenticated only, definer, pinned search path', signature))
  from unnest(array['public.send_postcard(uuid,uuid,text,text)', 'public.list_postcards()',
    'public.mark_postcard_read(uuid)', 'public.dismiss_postcard(uuid)']) signature;
select is(
  (select array_agg(c.conname::text order by c.conname) from pg_constraint c
    where c.conrelid = 'public.postcards'::regclass and c.contype = 'f'
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
        and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey::int2[])),
  null, 'every postcard foreign key has an index led by its column');
select throws_ok(
  $$insert into postcards(id, friendship_id, sender_id, recipient_id, stamp) values
    (gen_random_uuid(), '10000000-0000-0000-0000-0000000005ab', '00000000-0000-0000-0000-00000000a501', '00000000-0000-0000-0000-00000000b501', 'heart')$$,
  '23514', null, 'an undismissed card must keep its text');
select throws_ok(
  $$insert into postcards(id, friendship_id, sender_id, recipient_id, stamp, message) values
    (gen_random_uuid(), '10000000-0000-0000-0000-0000000005ab', '00000000-0000-0000-0000-00000000a501', '00000000-0000-0000-0000-00000000b501', 'heart', repeat('x', 201))$$,
  '23514', null, 'the table bounds text at 200 characters');

set local role anon;
select throws_ok($$select list_postcards()$$, '42501', null, 'anonymous cannot list postcards');
select throws_ok($$select send_postcard(gen_random_uuid(), '00000000-0000-0000-0000-00000000b501', 'heart', 'hi')$$,
  '42501', null, 'anonymous cannot send');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$select list_postcards()$$, '42501', 'Not authenticated', 'a token without a user cannot list');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a501', true);
select throws_ok($$select * from postcards$$, '42501', null, 'no direct reads');
select throws_ok($$insert into postcards(id, friendship_id, sender_id, recipient_id, stamp, message) values
  (gen_random_uuid(), '10000000-0000-0000-0000-0000000005ab', '00000000-0000-0000-0000-00000000a501', '00000000-0000-0000-0000-00000000b501', 'heart', 'hi')$$,
  '42501', null, 'no direct inserts');
select throws_ok($$update postcards set read_at = now()$$, '42501', null, 'no direct updates');
select throws_ok($$delete from postcards$$, '42501', null, 'no direct deletes');

select throws_ok(format($$select send_postcard(gen_random_uuid(), %L, 'heart', 'hi')$$, '00000000-0000-0000-0000-00000000a501'),
  '22023', 'Invalid postcard', 'cannot send to yourself');
select throws_ok($$select send_postcard(gen_random_uuid(), '00000000-0000-0000-0000-00000000c501', 'heart', 'hi')$$,
  'P0002', 'Friend unavailable', 'cannot send to a stranger');
select throws_ok($$select send_postcard(gen_random_uuid(), '00000000-0000-0000-0000-00000000d501', 'heart', 'hi')$$,
  'P0002', 'Friend unavailable', 'a pending request is not a friendship');
select throws_ok(format($$select send_postcard(gen_random_uuid(), '00000000-0000-0000-0000-00000000b501', %L, %L)$$, stamp, message),
  '22023', 'Invalid postcard', reason)
  from (values
    ('star', 'hi', 'unknown stamps are rejected'),
    ('heart', E' \n\t ', 'blank text is rejected'),
    ('heart', repeat('x', 201), 'text over 200 characters is rejected'),
    ('heart', E'1\n2\n3\n4\n5\n6\n7', 'more than six lines is rejected'),
    ('heart', E'ring\x07', 'control characters are rejected'),
    ('heart', U&'abc\202Edef', 'bidirectional overrides are rejected')
  ) bad(stamp, message, reason);

select is(send_postcard('20000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-00000000b501', 'heart', E'  Proud of you!\r\n  '),
  '20000000-0000-0000-0000-000000000501'::uuid, 'sending to an accepted friend returns the card id');
select is(send_postcard('20000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-00000000b501', 'heart', 'Proud of you!'),
  '20000000-0000-0000-0000-000000000501'::uuid, 'an identical retry returns the same card');
select throws_ok($$select send_postcard('20000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-00000000b501', 'heart', 'Changed')$$,
  'PT409', 'Postcard request changed', 'a retry cannot change the text');
select throws_ok($$select send_postcard('20000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-00000000b501', 'moon', 'Proud of you!')$$,
  'PT409', 'Postcard request changed', 'a retry cannot change the stamp');
select is(send_postcard('20000000-0000-0000-0000-000000000502', '00000000-0000-0000-0000-00000000b501', 'sprout', repeat('é', 200)),
  '20000000-0000-0000-0000-000000000502'::uuid, 'exactly 200 characters fit');
select is((select count(*) from list_postcards()), 0::bigint, 'senders cannot read the cards they sent');
reset role;
select is((select count(*) from postcards), 2::bigint, 'the retry stored one card');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000c501', true);
select is((select count(*) from list_postcards()), 0::bigint, 'an outsider sees nothing');
select throws_ok($$select mark_postcard_read('20000000-0000-0000-0000-000000000501')$$,
  'P0002', 'Postcard unavailable', 'an outsider cannot open a card');
select lives_ok($$select dismiss_postcard('20000000-0000-0000-0000-000000000501')$$, 'an outsider dismiss changes nothing');
select throws_ok($$select send_postcard('20000000-0000-0000-0000-000000000501', '00000000-0000-0000-0000-00000000b501', 'heart', 'Proud of you!')$$,
  'PT409', 'Postcard request changed', 'an outsider cannot replay another sender''s card');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a501', true);
select throws_ok($$select mark_postcard_read('20000000-0000-0000-0000-000000000501')$$,
  'P0002', 'Postcard unavailable', 'the sender cannot mark a card read');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000b501', true);
select is(
  (select array_agg(message || ':' || stamp || ':' || (read_at is null) order by created_at desc, id desc) from list_postcards()),
  array[repeat('é', 200) || ':sprout:true', 'Proud of you!:heart:true'],
  'the recipient sees trimmed, unread cards, newest first');
select ok((select read_at is not null from mark_postcard_read('20000000-0000-0000-0000-000000000501')), 'the recipient opens a card');
select lives_ok($$select mark_postcard_read('20000000-0000-0000-0000-000000000501')$$, 'opening again is harmless');
select is(send_postcard('20000000-0000-0000-0000-000000000509', '00000000-0000-0000-0000-00000000a501', 'moon', 'Back at you'),
  '20000000-0000-0000-0000-000000000509'::uuid, 'either friend can send');

-- Five unopened cards per friend: the read card no longer counts.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a501', true);
select is((select array_agg(message) from list_postcards()), array['Back at you'], 'each inbox holds only its own cards');
select is(send_postcard(('20000000-0000-0000-0000-00000000050' || n)::uuid, '00000000-0000-0000-0000-00000000b501', 'sun', 'card ' || n),
  ('20000000-0000-0000-0000-00000000050' || n)::uuid, format('unopened card %s fits', n))
  from generate_series(3, 6) n;
select throws_ok($$select send_postcard('20000000-0000-0000-0000-000000000507', '00000000-0000-0000-0000-00000000b501', 'sun', 'card 7')$$,
  'PT429', 'Postcard limit reached', 'a sixth unopened card waits until one is opened');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000b501', true);
select lives_ok($$select dismiss_postcard('20000000-0000-0000-0000-000000000502')$$, 'the recipient dismisses an unopened card');
select lives_ok($$select dismiss_postcard('20000000-0000-0000-0000-000000000502')$$, 'dismissing again is harmless');
select throws_ok($$select mark_postcard_read('20000000-0000-0000-0000-000000000502')$$,
  'P0002', 'Postcard unavailable', 'a dismissed card cannot be opened');
select ok(not exists (select 1 from list_postcards() where id = '20000000-0000-0000-0000-000000000502'), 'a dismissed card leaves the inbox');
reset role;
select ok((select message is null and dismissed_at is not null from postcards where id = '20000000-0000-0000-0000-000000000502'),
  'dismissing erases the text');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a501', true);
select is(send_postcard('20000000-0000-0000-0000-000000000502', '00000000-0000-0000-0000-00000000b501', 'sprout', repeat('é', 200)),
  '20000000-0000-0000-0000-000000000502'::uuid, 'a late retry of a dismissed card succeeds without resending');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000b501', true);
select ok(not exists (select 1 from list_postcards() where id = '20000000-0000-0000-0000-000000000502'), 'the retried card stays dismissed');

-- Twenty sends a day, counting cards the recipient already dismissed.
reset role;
update postcards set message = null, dismissed_at = now() where sender_id = '00000000-0000-0000-0000-00000000a501';
insert into postcards(id, friendship_id, sender_id, recipient_id, stamp, dismissed_at)
  select gen_random_uuid(), '10000000-0000-0000-0000-0000000005ab', '00000000-0000-0000-0000-00000000a501',
    '00000000-0000-0000-0000-00000000b501', 'heart', now() from generate_series(1, 14);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a501', true);
select throws_ok($$select send_postcard(gen_random_uuid(), '00000000-0000-0000-0000-00000000b501', 'heart', 'twenty-one')$$,
  'PT429', 'Postcard limit reached', 'dismissals cannot reset the daily limit');
reset role;
update postcards set created_at = now() - interval '2 days' where stamp = 'heart' and message is null;
-- Expired dismissed text is removed by the next send; old unread cards stay.
insert into postcards(id, friendship_id, sender_id, recipient_id, stamp, message, created_at, dismissed_at) values
 ('20000000-0000-0000-0000-000000000510', '10000000-0000-0000-0000-0000000005ab', '00000000-0000-0000-0000-00000000b501', '00000000-0000-0000-0000-00000000a501', 'moon', null, now() - interval '8 days', now()),
 ('20000000-0000-0000-0000-000000000511', '10000000-0000-0000-0000-0000000005ab', '00000000-0000-0000-0000-00000000b501', '00000000-0000-0000-0000-00000000a501', 'moon', 'still here', now() - interval '8 days', null);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a501', true);
select lives_ok($$select send_postcard(gen_random_uuid(), '00000000-0000-0000-0000-00000000b501', 'sun', 'a new day')$$,
  'sends older than a day no longer count');
reset role;
select is((select array_agg(id::text order by id) from postcards where created_at < now() - interval '7 days'),
  array['20000000-0000-0000-0000-000000000511'], 'week-old dismissed records are purged, unread cards are kept');

-- Unfriending removes every card between the pair; so does deleting an account.
delete from friendships where id = '10000000-0000-0000-0000-0000000005ab';
select is((select count(*) from postcards), 0::bigint, 'unfriending deletes the pair''s postcards');
insert into friendships(requester_id, addressee_id, status) values
 ('00000000-0000-0000-0000-00000000b501', '00000000-0000-0000-0000-00000000a501', 'accepted');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000a501', true);
select lives_ok($$select send_postcard(gen_random_uuid(), '00000000-0000-0000-0000-00000000b501', 'heart', 'again')$$,
  'friends again can send');
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-00000000b501';
select is((select count(*) from postcards), 0::bigint, 'deleting an account deletes its postcards');

select * from finish();
rollback;
