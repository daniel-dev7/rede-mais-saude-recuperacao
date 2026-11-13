-- Executar após a migração. As linhas fictícias são revertidas.
begin;
create temporary table daily_fixture as
select
 (select user_id from public.operator_profiles where role='admin' and active order by user_id limit 1) admin_id,
 (select user_id from public.operator_profiles where role='operator' and active order by user_id limit 1) operator_id,
 (select id from public.clinic_units order by id limit 1) unit_id,
 (select id from public.clinic_units order by id offset 1 limit 1) other_unit_id,
 gen_random_uuid() quote_id;
do $$begin
 assert (select admin_id is not null and operator_id is not null and other_unit_id is not null from daily_fixture);
end$$;
grant select on daily_fixture to authenticated;
insert into public.imported_quotes(quote_id,unit_id,code,patient_name,created_at,item_count)
select f.quote_id,u.id,'SYN-DAILY-'||f.quote_id,'Paciente fictício','2026-09-01T12:00:00Z',1
from daily_fixture f cross join lateral unnest(array[f.unit_id,f.other_unit_id]) as u(id);
insert into private.quote_settlements(unit_id,quote_id,original_amount,negotiated_amount,recovery_operator_id)
select u.id,f.quote_id,1000,800,f.admin_id
from daily_fixture f cross join lateral unnest(array[f.unit_id,f.other_unit_id]) as u(id);
insert into private.quote_receipts(id,unit_id,quote_id,amount,received_on,recorded_by,voided_at)
select gen_random_uuid(),v.unit_id,f.quote_id,v.amount,v.day,v.author,v.voided_at
from daily_fixture f cross join lateral (values
 (f.unit_id,123.45,date '2001-11-11',f.operator_id,null::timestamptz),
 (f.unit_id,50.55,date '2001-11-11',f.operator_id,null),
 (f.unit_id,225,date '2001-11-12',f.admin_id,null),
 (f.unit_id,900,date '2001-11-11',f.operator_id,now()),
 (f.other_unit_id,700,date '2001-11-11',f.operator_id,null),
 (f.unit_id,600,date '2001-11-10',f.operator_id,null)
) v(unit_id,amount,day,author,voided_at);
set local role authenticated;
do $$
declare f record; result jsonb;
begin
 select * into f from daily_fixture;
 perform set_config('request.jwt.claims',json_build_object('sub',f.admin_id,'role','authenticated')::text,true);
 result:=public.quote_operator_daily_receipts(array[f.unit_id],date '2001-11-11',date '2001-11-12');
 assert jsonb_array_length(result)=2;
 assert result @> jsonb_build_array(jsonb_build_object('day','2001-11-11','operatorId',f.operator_id,'amount',174));
 assert result @> jsonb_build_array(jsonb_build_object('day','2001-11-12','operatorId',f.admin_id,'amount',225));
 perform set_config('request.jwt.claims',json_build_object('sub',f.operator_id,'role','authenticated')::text,true);
 begin
  perform public.quote_operator_daily_receipts(array[f.unit_id],date '2001-11-11',date '2001-11-12');
  raise exception 'Operator accessed administrator chart';
 exception when insufficient_privilege then null;
 end;
end$$;
reset role;
do $$begin
 assert not has_function_privilege('anon','public.quote_operator_daily_receipts(uuid[],date,date)','execute');
end$$;
rollback;
