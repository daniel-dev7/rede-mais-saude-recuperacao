-- Executar somente em banco de testes após aplicar a migração; todos os dados são fictícios.
begin;
create temp table import_fixture as select gen_random_uuid() uid,gen_random_uuid() unit,gen_random_uuid() other_unit,gen_random_uuid() quote;
grant select on import_fixture to authenticated,service_role;
insert into auth.users(id,aud,role,raw_app_meta_data) select uid,'authenticated','authenticated','{"must_change_password":false}'::jsonb from import_fixture;
insert into public.operator_profiles(user_id,display_name,role,active) select uid,'Operador fictício','operator',true from import_fixture;
insert into public.clinic_units(id,name) select unit,'Synthetic import '||unit from import_fixture union all select other_unit,'Synthetic import '||other_unit from import_fixture;
insert into public.operator_units(user_id,unit_id) select uid,unit from import_fixture;
set local role service_role;
select public.save_imported_quotes(jsonb_build_array(jsonb_build_object('quote_id',quote,'unit_id',unit,'code','SYNTHETIC','patient_name','Paciente fictício','created_at','2026-10-10T12:00:00Z','amount',300)),uid) from import_fixture;
select public.save_imported_quotes(jsonb_build_array(jsonb_build_object('quote_id',quote,'unit_id',unit,'code','SYNTHETIC','patient_name','Paciente fictício','created_at','2026-10-10T12:00:00Z','amount',400)),uid) from import_fixture;
select public.save_imported_quotes(jsonb_build_array(jsonb_build_object('quote_id',gen_random_uuid(),'unit_id',other_unit,'code','OTHER','patient_name','Paciente fictício','created_at','2026-10-10T12:00:00Z','amount',300)),uid) from import_fixture;
reset role;
do $$begin
 assert (select count(*)=1 from public.imported_quotes where quote_id=(select quote from import_fixture));
 assert (select amount=400 from public.imported_quote_amounts where quote_id=(select quote from import_fixture));
 assert not has_function_privilege('authenticated','public.save_imported_quotes(jsonb,uuid)','EXECUTE');
 assert not has_table_privilege('anon','public.imported_quotes','SELECT');
 assert not has_table_privilege('authenticated','public.imported_quotes','INSERT');
end$$;
select set_config('request.jwt.claims',json_build_object('sub',uid,'role','authenticated')::text,true) from import_fixture;
set local role authenticated;
do $$begin
 assert (select count(*)=0 from public.imported_quotes where unit_id=(select other_unit from import_fixture));
 assert (select count(*)=1 from public.imported_quotes where quote_id=(select quote from import_fixture));
 assert (select count(*)=0 from public.imported_quote_amounts);
 assert public.record_quote_contact((select quote from import_fixture),(select unit from import_fixture),'contacted','pending','status_updated');
end$$;
reset role;
set local role service_role;
select public.save_imported_quotes(jsonb_build_array(jsonb_build_object('quote_id',quote,'unit_id',unit,'code','SYNTHETIC','patient_name','Paciente fictício','created_at','2026-10-10T12:00:00Z','amount',400)),uid) from import_fixture;
reset role;
do $$begin
 assert (select status='contacted' from public.quote_recovery where quote_id=(select quote from import_fixture));
 assert (select count(*)=1 from public.quote_contact_events where quote_id=(select quote from import_fixture));
end$$;
update public.operator_profiles set role='admin' where user_id=(select uid from import_fixture);
set local role authenticated;
do $$begin assert (select amount=400 from public.imported_quote_amounts where quote_id=(select quote from import_fixture));end$$;
reset role;
-- Falha na gravação financeira reverte também os metadados na mesma RPC.
do $$begin
 begin
  perform public.save_imported_quotes(jsonb_build_array(jsonb_build_object('quote_id',quote,'unit_id',unit,'code','MUST ROLLBACK','patient_name','Paciente fictício','created_at','2026-10-10T12:00:00Z','amount',1)),uid) from import_fixture;
  raise exception 'Invalid amount accepted';
 exception when check_violation then null;end;
 assert (select code='SYNTHETIC' from public.imported_quotes where quote_id=(select quote from import_fixture));
 assert (select status='contacted' from public.quote_recovery where quote_id=(select quote from import_fixture));
end$$;
rollback;
