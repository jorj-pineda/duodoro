begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select no_plan();

select ok(not has_function_privilege('public','public.claim_username(text)','EXECUTE'),'PUBLIC cannot claim usernames');
select ok(not has_function_privilege('anon','public.claim_username(text)','EXECUTE'),'anonymous cannot claim usernames');
select ok(has_function_privilege('authenticated','public.claim_username(text)','EXECUTE'),'signed-in clients can claim usernames');
select ok(has_function_privilege('service_role','public.claim_username(text)','EXECUTE'),'service role keeps claim_username');

select ok(not has_function_privilege(r,'public.generate_discriminator(text)','EXECUTE'),r||' cannot call generate_discriminator')
  from unnest(array['public','anon','authenticated','service_role']) r;
select ok(not has_function_privilege(r,'public.handle_new_user()','EXECUTE'),r||' cannot call handle_new_user')
  from unnest(array['public','anon','authenticated','service_role']) r;

select is(
  (select array_agg(p.oid::regprocedure::text order by 1)
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')),
  null,
  'no public-schema function is executable by anon');

insert into auth.users(id,email,raw_user_meta_data) values
  ('00000000-0000-4000-8000-00000000a971','fnpriv-a@example.invalid',jsonb_build_object('preferred_username','fnpriv_a'));
select ok((select username = 'fnpriv_a' and discriminator ~ '^[0-9]{4}$'
             from profiles where id='00000000-0000-4000-8000-00000000a971'),
  'signup trigger still creates a profile with a discriminator');

set local role anon;
select throws_ok($$select claim_username('fnpriv_anon')$$,'42501',null,'anonymous RPC call is refused');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-00000000a971',true);
select throws_ok($$select generate_discriminator('fnpriv_a')$$,'42501',null,'signed-in caller cannot call generate_discriminator');
select ok((select claim_username('fnpriv_new')->>'discriminator') ~ '^[0-9]{4}$',
  'claim_username still generates a discriminator through its definer');
reset role;
select is((select username from profiles where id='00000000-0000-4000-8000-00000000a971'),'fnpriv_new','claimed username is stored');

select * from finish();
rollback;
