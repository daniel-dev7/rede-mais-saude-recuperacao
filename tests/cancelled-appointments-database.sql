-- Somente em banco de testes após a migração; dados fictícios e rollback no fim.
begin;
create temp table cancelled_fixture as select gen_random_uuid() uid,gen_random_uuid() unit,gen_random_uuid() other_unit;
grant select on cancelled_fixture to authenticated,service_role;
insert into auth.users(id,aud,role,raw_app_meta_data) select uid,'authenticated','authenticated','{}'::jsonb from cancelled_fixture;
insert into public.operator_profiles(user_id,display_name,role,active) select uid,'Operador fictício','operator',true from cancelled_fixture;
insert into public.clinic_units(id,name) select unit,'Synthetic cancellation '||unit from cancelled_fixture union all select other_unit,'Synthetic cancellation '||other_unit from cancelled_fixture;
insert into public.operator_units(user_id,unit_id) select uid,unit from cancelled_fixture;
set local role service_role;
select public.save_imported_cancelled(unit,'2020-01-01','2020-01-15',clock_timestamp(),array['synthetic-active'],
 jsonb_build_array(jsonb_build_object('external_id','synthetic-active','patient_name','Paciente fictício','specialty','Consulta','appointment_at','2020-01-10T12:00:00Z')),1) from cancelled_fixture;
select public.save_imported_cancelled(unit,'2020-01-01','2020-01-15',clock_timestamp(),array['synthetic-active'],
 jsonb_build_array(jsonb_build_object('external_id','synthetic-active','patient_name','Paciente fictício','specialty','Consulta','appointment_at','2020-01-10T12:00:00Z')),1) from cancelled_fixture;
select public.save_imported_cancelled(other_unit,'2020-01-01','2020-01-15',clock_timestamp(),array['synthetic-active'],
 jsonb_build_array(jsonb_build_object('external_id','synthetic-active','patient_name','Paciente fictício','specialty','Consulta','appointment_at','2020-01-10T12:00:00Z')),1) from cancelled_fixture;
reset role;
do $$begin
 assert (select count(*)=1 from public.imported_cancelled_appointments where unit_id=(select unit from cancelled_fixture));
 assert not has_function_privilege('authenticated','public.save_imported_cancelled(uuid,date,date,timestamptz,text[],jsonb,integer)','EXECUTE');
 assert not has_table_privilege('anon','public.imported_cancelled_appointments','SELECT');
 assert not has_table_privilege('authenticated','public.imported_cancelled_appointments','INSERT');
end$$;
select set_config('request.jwt.claims',json_build_object('sub',uid,'role','authenticated')::text,true) from cancelled_fixture;
set local role authenticated;
do $$begin
 assert (select count(*)=1 from public.imported_cancelled_appointments);
 assert (select count(*)=0 from public.imported_cancelled_appointments where unit_id=(select other_unit from cancelled_fixture));
 assert (select count(*)=1 from public.cancelled_import_runs);
end$$;
reset role;
-- Um lote inválido não altera registros já salvos nem o carimbo da última execução.
do $$declare blocked boolean=false;begin
 begin
  perform public.save_imported_cancelled(unit,'2020-01-01','2020-01-15',clock_timestamp(),array['synthetic-active'],
   jsonb_build_array(jsonb_build_object('external_id','synthetic-active','patient_name',null,'specialty','Consulta','appointment_at','2020-01-10T12:00:00Z')),1) from cancelled_fixture;
 exception when raise_exception then blocked=true;end;
 assert blocked;
 blocked=false;
 begin
  perform public.save_imported_cancelled(unit,'2020-01-01','2020-01-15',clock_timestamp(),array[]::text[],'[]',10001) from cancelled_fixture;
 exception when raise_exception then blocked=true;end;
 assert blocked;
 blocked=false;
 begin
  perform public.save_imported_cancelled(unit,current_date-1,current_date,clock_timestamp(),array[]::text[],'[]',0) from cancelled_fixture;
 exception when raise_exception then blocked=true;end;
 assert blocked;
 assert (select patient_name='Paciente fictício' from public.imported_cancelled_appointments where unit_id=(select unit from cancelled_fixture));
 blocked=false;
 begin
  perform public.save_imported_cancelled(unit,'2020-01-01','2020-01-15',now()-interval '1 day',array[]::text[],'[]',0) from cancelled_fixture;
 exception when raise_exception then blocked=true;end;
 assert blocked;
end$$;
-- Falha na auditoria reverte também alterações e metadados da mesma unidade.
alter table public.audit_events add constraint cancelled_fixture_audit_failure check(action not like 'cancelled_daily_import:%') not valid;
do $$declare blocked boolean=false;begin
 begin
  perform public.save_imported_cancelled(unit,'2020-01-01','2020-01-15',clock_timestamp(),array['synthetic-active'],
   jsonb_build_array(jsonb_build_object('external_id','synthetic-active','patient_name','Must roll back','specialty','Consulta','appointment_at','2020-01-10T12:00:00Z')),1) from cancelled_fixture;
 exception when check_violation then blocked=true;end;
 assert blocked;
 assert (select patient_name='Paciente fictício' from public.imported_cancelled_appointments where unit_id=(select unit from cancelled_fixture));
end$$;
alter table public.audit_events drop constraint cancelled_fixture_audit_failure;
set local role service_role;
-- Resposta vazia não comprova mudança de status: preserva ausência desconhecida.
select public.save_imported_cancelled(unit,'2020-01-01','2020-01-15',clock_timestamp(),array[]::text[],'[]',0) from cancelled_fixture;
reset role;
do $$begin assert (select count(*)=1 from public.imported_cancelled_appointments where unit_id=(select unit from cancelled_fixture));end$$;
set local role service_role;
-- ID retornado mas inelegível (pago/zerado/fora do serviço) deixa de ser exibido.
select public.save_imported_cancelled(unit,'2020-01-01','2020-01-15',clock_timestamp(),array['synthetic-active'],'[]',1) from cancelled_fixture;
reset role;
do $$begin
 assert (select count(*)=0 from public.imported_cancelled_appointments where unit_id=(select unit from cancelled_fixture));
 assert (select count(*)=1 from public.imported_cancelled_appointments where unit_id=(select other_unit from cancelled_fixture));
 assert (select removed=1 from public.cancelled_import_runs where unit_id=(select unit from cancelled_fixture));
end$$;
rollback;
