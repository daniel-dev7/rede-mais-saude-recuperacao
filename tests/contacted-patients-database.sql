-- Somente fixtures fictícias, executadas localmente com rollback.
begin;
create temp table fixture as select gen_random_uuid() uid,gen_random_uuid() other_uid,gen_random_uuid() unit,gen_random_uuid() other_unit,gen_random_uuid() patient,gen_random_uuid() appointment,gen_random_uuid() quote,gen_random_uuid() request_id;
grant select on fixture to authenticated;
insert into auth.users(id,raw_app_meta_data) select uid,'{}'::jsonb from fixture union all select other_uid,'{}'::jsonb from fixture;
insert into public.operator_profiles(user_id,display_name,role,active) select uid,'Equipe fictícia','operator',true from fixture union all select other_uid,'Outra equipe fictícia','operator',true from fixture;
insert into public.clinic_units(id,name) select unit,'Unidade fictícia A' from fixture union all select other_unit,'Unidade fictícia B' from fixture;
insert into public.operator_units select uid,unit from fixture union all select other_uid,other_unit from fixture;
insert into public.missed_appointments(id,unit_id,drclick_patient_id,patient_name,patient_phone,status,appointment_at)
select appointment,unit,patient,'Paciente fictício','5591999999999','attended','2026-10-01T12:00:00Z' from fixture;
insert into public.contact_events(appointment_id,operator_id,outcome,notes,created_at)
select appointment,uid,'contacted','platform_contact_confirmed','2026-10-15T12:00:00Z' from fixture;
insert into public.imported_quotes(quote_id,unit_id,patient_id,patient_name,code,created_at)
select quote,unit,patient,'Paciente fictício','SYN','2026-09-01T12:00:00Z' from fixture;
insert into public.quote_recovery(quote_id,unit_id,status) select quote,unit,'contacted' from fixture;
insert into public.quote_contact_events(quote_id,unit_id,operator_id,action,status,created_at)
select quote,unit,uid,'status_updated','contacted','2026-10-15T13:00:00Z' from fixture;
insert into public.imported_cancelled_appointments(external_id,unit_id,patient_id,patient_name,phone,specialty,appointment_at)
select 'cancelled-synthetic',unit,patient,'Paciente fictício','5591999999999','Consulta','2026-10-01T12:00:00Z'::timestamptz from fixture
union all select 'cancelled-other',other_unit,patient,'Paciente fictício','5591999999999','Consulta','2026-10-01T12:00:00Z'::timestamptz from fixture;
-- Registros anônimos de identidade, com o mesmo nome, NÃO podem ser unidos.
insert into public.missed_appointments(id,unit_id,patient_name,status) select gen_random_uuid(),unit,'Mesmo nome fictício','pending' from fixture cross join generate_series(1,2);
insert into public.contact_events(appointment_id,operator_id,outcome,notes,created_at)
select a.id,f.uid,'contacted','platform_contact_confirmed','2026-10-15T14:00:00Z' from public.missed_appointments a cross join fixture f where a.drclick_patient_id is null;
-- Apenas WhatsApp, comparecimento ou reset não comprovam abordagem da equipe.
insert into public.missed_appointments(id,unit_id,patient_name,status) select gen_random_uuid(),unit,'Paciente sem contato fictício','attended' from fixture;
insert into public.contact_events(appointment_id,operator_id,outcome,notes)
select a.id,f.uid,v.outcome,v.notes from public.missed_appointments a cross join fixture f cross join (values('whatsapp_open_requested',null),('contacted','platform_status:attended'),('contacted','platform_status:pending')) v(outcome,notes) where a.patient_name='Paciente sem contato fictício';
-- Outro paciente/unidade que não pode aparecer para o primeiro operador.
insert into public.missed_appointments(id,unit_id,drclick_patient_id,patient_name,status) select gen_random_uuid(),other_unit,patient,'Paciente de outra unidade fictício','pending' from fixture;
insert into public.contact_events(appointment_id,operator_id,outcome,notes) select a.id,f.other_uid,'contacted','platform_contact_confirmed' from public.missed_appointments a cross join fixture f where a.unit_id=f.other_unit;
select set_config('request.jwt.claims',json_build_object('sub',uid)::text,true) from fixture;
set local role authenticated;
do $$declare result jsonb; saved uuid;begin
 saved:=public.record_cancelled_contact((select unit from fixture),'cancelled-synthetic',(select request_id from fixture));
 assert saved=public.record_cancelled_contact((select unit from fixture),'cancelled-synthetic',(select request_id from fixture));
 result:=public.contacted_patients(null,null,null,'all','',1);
 assert (result->>'total')::int=3;
 assert (select (r->>'contactCount')::int=3 and jsonb_array_length(r->'sources')=3 from jsonb_array_elements(result->'contacts') r where r->>'patientName'='Paciente fictício');
 assert (select count(*)=1 from public.cancelled_contact_events);
 assert not result::text like '%Paciente sem contato fictício%';
 assert not result::text like '%outra unidade%';
 assert not result::text like '%5591999999999%';
 result:=public.contacted_patients(null,'2026-10-15','2026-10-15','quote','',1);
 assert (result->>'total')::int=1;assert (result->'contacts'->0->>'contactCount')::int=1;
 -- Busca aplicada depois de agrupar, antes de paginar.
 result:=public.contacted_patients(null,null,null,'all','Mesmo nome',1);assert (result->>'total')::int=2;
 begin perform public.record_cancelled_contact((select other_unit from fixture),'cancelled-other',gen_random_uuid());raise exception 'Unauthorized write';exception when insufficient_privilege then null;end;
 begin perform public.contacted_patients((select other_unit from fixture),null,null,'all','',1);raise exception 'Unauthorized read';exception when insufficient_privilege then null;end;
 begin perform public.record_cancelled_contact((select unit from fixture),'missing',gen_random_uuid());raise exception 'Missing accepted';exception when no_data_found then null;end;
 assert not has_table_privilege('authenticated','public.cancelled_contact_events','INSERT');
 assert not has_function_privilege('anon','public.contacted_patients(uuid,date,date,text,text,integer)','EXECUTE');
 assert not has_function_privilege('anon','private.record_cancelled_contact(uuid,text,uuid)','EXECUTE');
end $$;
reset role;
update public.missed_appointments set contact_blocked=true where id=(select appointment from fixture);
set local role authenticated;
do $$begin
 begin perform public.record_cancelled_contact((select unit from fixture),'cancelled-synthetic',gen_random_uuid());raise exception 'Blocked accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
update public.operator_profiles set active=false where user_id=(select uid from fixture);
set local role authenticated;
do $$begin assert (public.contacted_patients(null,null,null,'all','',1)->>'total')::int=0;end $$;
reset role;
update public.operator_profiles set active=true where user_id=(select uid from fixture);
update auth.users set raw_app_meta_data='{"must_change_password":true}' where id=(select uid from fixture);
set local role authenticated;
do $$begin assert (public.contacted_patients(null,null,null,'all','',1)->>'total')::int=0;end $$;
reset role;
-- Orçamentos antigos sem cópia importada continuam representados sem inventar identidade.
update auth.users set raw_app_meta_data='{}'::jsonb where id=(select uid from fixture);
insert into public.quote_recovery(quote_id,unit_id,status) select gen_random_uuid(),unit,'contacted' from fixture;
insert into public.quote_contact_events(quote_id,unit_id,operator_id,action,status)
select q.quote_id,q.unit_id,f.uid,'status_updated','contacted' from public.quote_recovery q cross join fixture f where q.quote_id<>f.quote;
set local role authenticated;
do $$declare result jsonb;begin
 result:=public.contacted_patients(null,null,null,'quote','',1);
 assert (result->>'total')::int=2;
 assert result::text like '%orçamento sem dados salvos%';
end $$;
reset role;
-- Cancelado que deixou de ser elegível não apaga a prova de contato.
delete from public.imported_cancelled_appointments where unit_id=(select unit from fixture);
set local role authenticated;
do $$begin assert (public.contacted_patients(null,null,null,'cancelled','',1)->>'total')::int=1;end $$;
reset role;
-- Paginação ocorre após agrupamento e o histórico por paciente tem limite de dez eventos.
insert into public.contact_events(appointment_id,operator_id,outcome,notes)
select appointment,uid,'contacted','platform_contact_confirmed' from fixture cross join generate_series(1,12);
insert into public.missed_appointments(id,unit_id,patient_name,status)
select gen_random_uuid(),unit,'Página fictícia '||i,'pending' from fixture cross join generate_series(1,25) i;
insert into public.contact_events(appointment_id,operator_id,outcome,notes)
select a.id,f.uid,'contacted','platform_contact_confirmed' from public.missed_appointments a cross join fixture f where a.patient_name like 'Página fictícia%';
set local role authenticated;
do $$declare result jsonb;begin
 result:=public.contacted_patients(null,null,null,'all','',2);
 assert (result->>'total')::int=29;assert jsonb_array_length(result->'contacts')=9;
 result:=public.contacted_patients(null,null,null,'all','Paciente fictício',1);
 assert (result->'contacts'->0->>'contactCount')::int=15;
 assert jsonb_array_length(result->'contacts'->0->'history')=10;
end $$;
reset role;
rollback;
