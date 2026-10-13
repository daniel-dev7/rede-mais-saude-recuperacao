-- Run after the migration inside the same transaction, replacing its COMMIT with this script.
-- Uses synthetic fixtures only and ends with ROLLBACK. Never commit the test fixtures.
create temp table security_test_fixture as select gen_random_uuid() as uid,gen_random_uuid() as unit,gen_random_uuid() as patient,gen_random_uuid() as miss1,gen_random_uuid() as miss2;
grant select on security_test_fixture to authenticated,service_role;
insert into auth.users(id,aud,role,raw_app_meta_data) select uid,'authenticated','authenticated','{"must_change_password":false}'::jsonb from security_test_fixture;
insert into public.operator_profiles(user_id,display_name,role,active) select uid,'Security test fixture','admin',true from security_test_fixture;
insert into public.clinic_units(id,name) select unit,'Security test '||unit from security_test_fixture;
insert into public.operator_units(user_id,unit_id) select uid,unit from security_test_fixture;
insert into public.missed_appointments(id,external_id,unit_id,drclick_patient_id,patient_name,patient_phone,specialty,appointment_at,consultation_price,paid_amount,status)
select miss1,'security-test-'||miss1,unit,patient,'Synthetic test','91999999999','Consulta Geral','2026-10-01T12:00:00Z'::timestamptz,100,20,'rescheduled' from security_test_fixture
union all select miss2,'security-test-'||miss2,unit,patient,'Synthetic test','91999999999','Consulta Geral','2026-10-01T12:00:00Z'::timestamptz,100,20,'rescheduled' from security_test_fixture;

do $$ begin
 assert not has_table_privilege('authenticated','public.missed_appointments','TRUNCATE');
 assert not has_column_privilege('authenticated','public.missed_appointments','consultation_price','SELECT');
 assert not has_column_privilege('authenticated','public.missed_appointments','paid_amount','SELECT');
 assert not has_column_privilege('authenticated','public.missed_appointments','unit_id','UPDATE');
 assert has_column_privilege('authenticated','public.missed_appointments','status','UPDATE');
 assert not has_function_privilege('authenticated','public.confirm_drclick_attendance(uuid,uuid,text,text,uuid,timestamptz,text)','EXECUTE');
 assert not has_function_privilege('anon','public.appointment_financials(uuid[])','EXECUTE');
end $$;

select set_config('request.jwt.claims',json_build_object('sub',uid,'role','authenticated')::text,true) is not null as session_initialized from security_test_fixture;
set local role authenticated;
do $$ begin
 assert private.is_admin();
 assert (select count(*)=1 from public.appointment_financials(array[(select miss1 from security_test_fixture)]));
end $$;
reset role;

update public.operator_profiles set role='operator' where user_id=(select uid from security_test_fixture);
set local role authenticated;
do $$ begin
 assert not private.is_admin();
 assert private.has_unit_access((select unit from security_test_fixture));
 assert (select count(*)=1 from public.missed_appointments where id=(select miss1 from security_test_fixture));
 begin
  perform * from public.appointment_financials(array[(select miss1 from security_test_fixture)]);
  raise exception 'Operator financial access was allowed';
 exception when insufficient_privilege then null;
 end;
 begin
  perform consultation_price from public.missed_appointments limit 1;
  raise exception 'Direct financial access was allowed';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

update auth.users set raw_app_meta_data='{"must_change_password":true}'::jsonb where id=(select uid from security_test_fixture);
set local role authenticated;
do $$ begin
 assert not private.has_unit_access((select unit from security_test_fixture));
 assert (select count(*)=0 from public.missed_appointments where id=(select miss1 from security_test_fixture));
end $$;
reset role;

set local role service_role;
do $$ declare a boolean; begin
 a:=public.confirm_drclick_attendance((select miss1 from security_test_fixture),(select unit from security_test_fixture),'rescheduled','security-attendance',(select patient from security_test_fixture),'2026-10-01T02:59:00Z','Consulta Geral');
 assert not a;
 a:=public.confirm_drclick_attendance((select miss1 from security_test_fixture),(select unit from security_test_fixture),'rescheduled','security-attendance',(select patient from security_test_fixture),'2026-10-01T11:00:00Z','Consulta Geral');
 assert a;
 a:=public.confirm_drclick_attendance((select miss1 from security_test_fixture),(select unit from security_test_fixture),'rescheduled','security-attendance',(select patient from security_test_fixture),'2026-10-02T12:00:00Z','Consulta Geral');
 assert not a;
 a:=public.confirm_drclick_attendance((select miss2 from security_test_fixture),(select unit from security_test_fixture),'rescheduled','security-attendance',(select patient from security_test_fixture),'2026-10-02T12:00:00Z','Consulta Geral');
 assert not a;
 assert (select status='rescheduled' from public.missed_appointments where id=(select miss2 from security_test_fixture));
 assert (select count(*)=1 from public.drclick_attendance_confirmations where attended_external_id='security-attendance');
 assert (select count(*)=1 from public.audit_events where appointment_id=(select miss1 from security_test_fixture));
end $$;
reset role;
select 'security migration checks passed; all changes rolled back' as result;
rollback;
