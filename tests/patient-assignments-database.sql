begin;
create temp table assignment_fixture as select gen_random_uuid() operator_id,gen_random_uuid() other_operator_id,
 gen_random_uuid() admin_id,gen_random_uuid() unit_id,gen_random_uuid() other_unit_id,
 gen_random_uuid() patient_id,gen_random_uuid() appointment_id,gen_random_uuid() quote_id;
grant select on assignment_fixture to authenticated;
insert into auth.users(id,raw_app_meta_data)
 select operator_id,'{}'::jsonb from assignment_fixture union all
 select other_operator_id,'{}'::jsonb from assignment_fixture union all
 select admin_id,'{}'::jsonb from assignment_fixture;
insert into public.operator_profiles(user_id,display_name,role,active)
 select operator_id,'Operador fictício','operator',true from assignment_fixture union all
 select other_operator_id,'Outro operador fictício','operator',true from assignment_fixture union all
 select admin_id,'Administrador fictício','admin',true from assignment_fixture;
insert into public.clinic_units(id,name)
 select unit_id,'Unidade fictícia A' from assignment_fixture union all
 select other_unit_id,'Unidade fictícia B' from assignment_fixture;
insert into public.operator_units(user_id,unit_id)
 select operator_id,unit_id from assignment_fixture union all
 select other_operator_id,unit_id from assignment_fixture;
insert into public.missed_appointments(id,unit_id,drclick_patient_id,patient_name,patient_phone,status,appointment_at)
 select appointment_id,unit_id,patient_id,'Paciente fictício','5591999999999','pending','2026-10-01T12:00:00Z' from assignment_fixture;
insert into public.imported_quotes(quote_id,unit_id,patient_id,patient_name,code,created_at)
 select quote_id,unit_id,patient_id,'Paciente fictício','SYN','2026-10-01T12:00:00Z' from assignment_fixture;
insert into public.imported_cancelled_appointments(external_id,unit_id,patient_id,patient_name,phone,specialty,appointment_at)
 select 'cancelled-synthetic',unit_id,patient_id,'Paciente fictício','5591999999999','Consulta','2026-10-01T12:00:00Z' from assignment_fixture;

select set_config('request.jwt.claims',json_build_object('sub',operator_id)::text,true) from assignment_fixture;
set local role authenticated;
do $$declare assignments integer;owner uuid;begin
 perform public.claim_patient_contact((select unit_id from assignment_fixture),'missed',(select appointment_id::text from assignment_fixture));
 select count(*),max(operator_id) into assignments,owner from public.active_patient_contact_assignments((select unit_id from assignment_fixture));
 assert assignments=1 and owner=(select operator_id from assignment_fixture);
end $$;
reset role;

select set_config('request.jwt.claims',json_build_object('sub',other_operator_id)::text,true) from assignment_fixture;
set local role authenticated;
do $$begin
 begin
  perform public.claim_patient_contact((select unit_id from assignment_fixture),'cancelled','cancelled-synthetic');
  raise exception 'Another operator claimed an active patient';
 exception when lock_not_available then null;end;
end $$;
reset role;

select set_config('request.jwt.claims',json_build_object('sub',admin_id)::text,true) from assignment_fixture;
set local role authenticated;
do $$declare owner uuid;begin
 perform public.claim_patient_contact((select unit_id from assignment_fixture),'quote',(select quote_id::text from assignment_fixture));
 select operator_id into owner from public.active_patient_contact_assignments((select unit_id from assignment_fixture));
 assert owner=(select admin_id from assignment_fixture);
 assert public.release_patient_contact((select unit_id from assignment_fixture),'patient:'||(select patient_id::text from assignment_fixture));
 assert not exists(select 1 from public.active_patient_contact_assignments((select unit_id from assignment_fixture)));
end $$;
reset role;

select set_config('request.jwt.claims',json_build_object('sub',operator_id)::text,true) from assignment_fixture;
set local role authenticated;
do $$begin
 perform public.claim_patient_contact((select unit_id from assignment_fixture),'missed',(select appointment_id::text from assignment_fixture));
 begin
  perform public.release_patient_contact((select other_unit_id from assignment_fixture),'patient:'||(select patient_id::text from assignment_fixture));
  raise exception 'Cross-unit access accepted';
 exception when insufficient_privilege then null;end;
 assert not has_table_privilege('authenticated','public.patient_contact_assignments','INSERT');
 assert not has_function_privilege('anon','public.claim_patient_contact(uuid,text,text)','EXECUTE');
end $$;
reset role;
rollback;
