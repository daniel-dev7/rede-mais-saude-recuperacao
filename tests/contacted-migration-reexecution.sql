-- Exclusivo do banco efêmero: reexecuta a migração com um contato fictício já salvo.
create temp table rerun_fixture as select gen_random_uuid() event_id,gen_random_uuid() uid,gen_random_uuid() unit;
insert into auth.users(id,raw_app_meta_data) select uid,'{}'::jsonb from rerun_fixture;
insert into public.clinic_units(id,name) select unit,'Unidade de reexecução fictícia' from rerun_fixture;
insert into public.cancelled_contact_events(id,unit_id,external_id,patient_name,operator_id)
select event_id,unit,'rerun-synthetic','Paciente de reexecução fictício',uid from rerun_fixture;
create temp table rerun_before as select to_jsonb(e) as snapshot from public.cancelled_contact_events e join rerun_fixture f on f.event_id=e.id;
\i /tmp/contacted-migration.sql
do $$begin
 assert (select to_jsonb(e)=b.snapshot from public.cancelled_contact_events e join rerun_fixture f on f.event_id=e.id cross join rerun_before b), 'Reexecution changed the saved contact';
 assert not has_table_privilege('authenticated','public.cancelled_contact_events','INSERT');
 assert not has_function_privilege('anon','public.record_cancelled_contact(uuid,text,uuid)','EXECUTE');
 assert (select count(*)=1 from pg_policies where schemaname='public' and tablename='cancelled_contact_events' and policyname='cancelled_contacts_read');
end $$;
delete from public.cancelled_contact_events where id=(select event_id from rerun_fixture);
delete from public.clinic_units where id=(select unit from rerun_fixture);
delete from auth.users where id=(select uid from rerun_fixture);
