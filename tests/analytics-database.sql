-- Dados fictícios; nenhuma execução em produção. Reverte todos os registros.
begin;
create temp table analytics_fixture as select gen_random_uuid() uid,gen_random_uuid() admin_uid,gen_random_uuid() unit,gen_random_uuid() other_unit,gen_random_uuid() appointment;
grant select on analytics_fixture to authenticated,service_role;
insert into auth.users(id,raw_app_meta_data) select uid,'{}'::jsonb from analytics_fixture union all select admin_uid,'{}'::jsonb from analytics_fixture;
insert into public.operator_profiles(user_id,display_name,role,active) select uid,'Equipe fictícia','operator',true from analytics_fixture union all select admin_uid,'Gestão fictícia','admin',true from analytics_fixture;
insert into public.clinic_units(id,name) select unit,'Clínica fictícia A' from analytics_fixture union all select other_unit,'Clínica fictícia B' from analytics_fixture;
insert into public.operator_units select uid,unit from analytics_fixture;
insert into public.missed_appointments(id,external_id,unit_id,patient_name,status,consultation_price) select appointment,'synthetic-missed',unit,'Paciente fictício','rescheduled',120 from analytics_fixture;
set local role service_role;
do $$declare unit uuid;day date;payload jsonb;begin
 select f.unit into unit from analytics_fixture f;day:=(current_timestamp at time zone 'America/Belem')::date-1;
 payload:=jsonb_build_array(jsonb_build_object('external_id','synthetic-cancelled','patient_name','Paciente fictício','specialty','Tomografia de teste','category_name','Tomografia','appointment_at',day::text||'T12:00:00-03:00','amount',130.25));
 perform public.save_imported_cancelled(unit,day,day,now(),array['synthetic-cancelled'],payload,1);
 perform public.save_imported_cancelled(unit,day,day,now(),array['synthetic-cancelled'],payload,1);
 assert (select count(*)=1 and sum(a.amount)=130.25 from public.cancelled_appointment_amounts a);
 assert (select category_name='Tomografia' from public.imported_cancelled_appointments where external_id='synthetic-cancelled');
 begin
  perform public.save_imported_cancelled(unit,day,day,now(),array['synthetic-cancelled'],jsonb_set(payload,'{0,amount}','-1'),1);raise exception 'Invalid amount accepted';
 exception when raise_exception then if sqlerrm='Invalid amount accepted' then raise;end if;end;
 assert (select amount=130.25 from public.cancelled_appointment_amounts where external_id='synthetic-cancelled');
 perform public.save_missed_service_details(jsonb_build_array(jsonb_build_object('external_id','synthetic-missed','unit_id',unit,'category_name','Imagem','item_name','Ultrassom de teste')));
 assert (select status='rescheduled' and consultation_price=120 and category_name='Imagem' and item_name='Ultrassom de teste' from public.missed_appointments where external_id='synthetic-missed');
end $$;
reset role;
select set_config('request.jwt.claims',json_build_object('sub',uid)::text,true) from analytics_fixture;
set local role authenticated;
do $$begin
 assert (select count(*)=0 from public.cancelled_appointment_amounts);
 assert not has_function_privilege('authenticated','public.save_missed_service_details(jsonb)','EXECUTE');
 assert not has_table_privilege('authenticated','public.cancelled_appointment_amounts','INSERT');
 assert not has_function_privilege('anon','public.save_imported_cancelled(uuid,date,date,timestamptz,text[],jsonb,integer)','EXECUTE');
end $$;
reset role;
select set_config('request.jwt.claims',json_build_object('sub',admin_uid)::text,true) from analytics_fixture;
set local role authenticated;
do $$begin assert (select count(*)=1 from public.cancelled_appointment_amounts);end $$;
reset role;
set local role service_role;
do $$declare unit uuid;day date;begin
 select f.unit into unit from analytics_fixture f;day:=(current_timestamp at time zone 'America/Belem')::date-1;
 -- Ausência não apaga preços; exclusão explícita de elegibilidade apaga pela FK.
 perform public.save_imported_cancelled(unit,day,day,now(),array[]::text[],'[]',0);
 assert (select count(*)=1 from public.cancelled_appointment_amounts);
 perform public.save_imported_cancelled(unit,day,day,now(),array['synthetic-cancelled'],'[]',1);
 assert (select count(*)=0 from public.cancelled_appointment_amounts);
 -- Contrato anterior continua aceito, mas não inventa preço.
 perform public.save_imported_cancelled(unit,day,day,now(),array['legacy'],jsonb_build_array(jsonb_build_object('external_id','legacy','patient_name','Paciente fictício','specialty','Consulta','appointment_at',day::text||'T12:00:00-03:00')),1);
 assert (select count(*)=0 from public.cancelled_appointment_amounts);
end $$;
reset role;
rollback;
