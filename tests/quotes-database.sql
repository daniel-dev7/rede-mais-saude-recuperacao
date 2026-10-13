begin;
create temp table quote_test_fixture as select gen_random_uuid() as uid,gen_random_uuid() as unit,gen_random_uuid() as other_unit,gen_random_uuid() as quote;
grant select on quote_test_fixture to authenticated;
insert into auth.users(id,aud,role,raw_app_meta_data) select uid,'authenticated','authenticated','{"must_change_password":false}'::jsonb from quote_test_fixture;
insert into public.operator_profiles(user_id,display_name,role,active) select uid,'Synthetic quote operator','operator',true from quote_test_fixture;
insert into public.clinic_units(id,name) select unit,'Synthetic quote unit '||unit from quote_test_fixture union all select other_unit,'Synthetic other unit '||other_unit from quote_test_fixture;
insert into public.operator_units(user_id,unit_id) select uid,unit from quote_test_fixture;
select set_config('request.jwt.claims',json_build_object('sub',uid,'role','authenticated')::text,true) is not null as test_session from quote_test_fixture;
set local role authenticated;
do $$ begin
 assert public.record_quote_contact((select quote from quote_test_fixture),(select unit from quote_test_fixture),'pending','pending','whatsapp_open_requested');
 assert (select status='pending' from public.quote_recovery where quote_id=(select quote from quote_test_fixture));
 assert public.record_quote_contact((select quote from quote_test_fixture),(select unit from quote_test_fixture),'contacted','pending','status_updated');
 assert not public.record_quote_contact((select quote from quote_test_fixture),(select unit from quote_test_fixture),'recovered','pending','status_updated');
 assert (select count(*)=2 from public.quote_contact_events where quote_id=(select quote from quote_test_fixture));
 begin
  perform public.record_quote_contact((select quote from quote_test_fixture),(select other_unit from quote_test_fixture),'contacted','pending','status_updated');
  raise exception 'Cross-unit write accepted';
 exception when insufficient_privilege then null;end;
 assert not has_table_privilege('anon','public.quote_recovery','SELECT');
 assert not has_table_privilege('authenticated','public.quote_recovery','DELETE');
end $$;
reset role;
update auth.users set raw_app_meta_data='{"must_change_password":true}'::jsonb where id=(select uid from quote_test_fixture);
set local role authenticated;
do $$ begin
 assert (select count(*)=0 from public.quote_recovery where quote_id=(select quote from quote_test_fixture));
 begin
  perform public.record_quote_contact((select quote from quote_test_fixture),(select unit from quote_test_fixture),'recovered','contacted','status_updated');
  raise exception 'Provisional-password write accepted';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'quote contact security checks passed; fixtures rolled back' as result;
rollback;
