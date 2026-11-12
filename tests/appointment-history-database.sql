-- Executar após a migração. Usa apenas dados fictícios e desfaz todas as alterações ao terminar.
begin;
create temp table activity_fixture as select gen_random_uuid() uid,gen_random_uuid() second_uid,gen_random_uuid() unit,gen_random_uuid() other_unit,gen_random_uuid() appointment,gen_random_uuid() other_appointment,gen_random_uuid() quote;
grant select on activity_fixture to authenticated;
insert into auth.users(id,aud,role,raw_app_meta_data)
select uid,'authenticated','authenticated','{"must_change_password":false}'::jsonb from activity_fixture
union all select second_uid,'authenticated','authenticated','{"must_change_password":false}'::jsonb from activity_fixture;
insert into public.operator_profiles(user_id,display_name,role,active)
select uid,'Operador fictício A','operator',true from activity_fixture
union all select second_uid,'Operador fictício B','operator',true from activity_fixture;
insert into public.clinic_units(id,name) select unit,'Unidade fictícia '||unit from activity_fixture union all select other_unit,'Unidade fictícia '||other_unit from activity_fixture;
insert into public.operator_units(user_id,unit_id) select uid,unit from activity_fixture union all select second_uid,unit from activity_fixture;
insert into public.missed_appointments(id,external_id,unit_id,patient_name,patient_phone,specialty,appointment_at,consultation_price,paid_amount,status)
select appointment,'activity-test-'||appointment,unit,'Paciente fictício','91999999999','Consulta',now(),100,0,'pending' from activity_fixture
union all select other_appointment,'activity-test-'||other_appointment,other_unit,'Paciente fictício','91999999999','Consulta',now(),100,0,'pending' from activity_fixture;
insert into public.imported_quotes(quote_id,unit_id,code,patient_name,phone,created_at,item_count) select quote,unit,'fixture-'||quote,'Paciente fictício','91999999999',now(),1 from activity_fixture;
select set_config('request.jwt.claims',json_build_object('sub',uid,'role','authenticated')::text,true) from activity_fixture;
set local role authenticated;
do $$ begin
 assert public.record_appointment_activity((select appointment from activity_fixture),'pending','pending','contact_recorded');
 assert public.record_appointment_activity((select appointment from activity_fixture),'pending','rescheduled','status_updated');
 assert public.record_quote_contact((select quote from activity_fixture),(select unit from activity_fixture),'contacted','pending','status_updated');
 begin perform public.record_appointment_activity((select appointment from activity_fixture),'pending','attended','status_updated'); raise exception 'Manual attended update accepted'; exception when invalid_parameter_value then null; end;
 assert (select count(*)=2 from public.appointment_contact_history(array[(select appointment from activity_fixture)]));
 assert (select count(*)=0 from public.appointment_contact_history(array[(select other_appointment from activity_fixture)]));
 begin
  perform public.record_appointment_activity((select other_appointment from activity_fixture),'pending','rescheduled','status_updated');
  raise exception 'Unauthorized unit was accepted';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
select set_config('request.jwt.claims',json_build_object('sub',second_uid,'role','authenticated')::text,true) from activity_fixture;
set local role authenticated;
do $$ begin
 begin perform public.record_appointment_activity((select appointment from activity_fixture),'rescheduled','attended','status_updated'); raise exception 'Manual attended update accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.record_quote_contact((select quote from activity_fixture),(select unit from activity_fixture),'recovered','contacted','status_updated'); raise exception 'Cross-operator contact accepted'; exception when lock_not_available then null; end;
 
 assert (select count(distinct operator_name)=1 from public.quote_activity_history((select unit from activity_fixture),array[(select quote from activity_fixture)]));
 begin
  perform * from public.quote_activity_history((select other_unit from activity_fixture),array[(select quote from activity_fixture)]);
  raise exception 'Unauthorized quote history was accepted';
 exception when insufficient_privilege then null;end;
 assert (select count(distinct operator_name)=1 from public.appointment_contact_history(array[(select appointment from activity_fixture)]));
 assert (select count(*)=0 from public.appointment_contact_history(array[(select appointment from activity_fixture)]) where marker='platform_status:attended');
end $$;
reset role;
do $$ begin
 assert not has_function_privilege('anon','public.appointment_contact_history(uuid[])','EXECUTE');
 assert not has_function_privilege('anon','public.record_appointment_activity(uuid,text,text,text)','EXECUTE');
 assert not has_function_privilege('anon','public.quote_activity_history(uuid,uuid[])','EXECUTE');
 assert (select status='rescheduled' from public.missed_appointments where id=(select appointment from activity_fixture));
 assert (select count(*)=2 from public.contact_events where appointment_id=(select appointment from activity_fixture));
end $$;
rollback;
