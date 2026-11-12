-- Valida recebimentos e autoria por unidade como operador. Tudo é revertido.
begin;
create temporary table dashboard_fixture as
select p.user_id,u.unit_id,gen_random_uuid() as quote_id
from public.operator_profiles p join public.operator_units u on u.user_id=p.user_id
where p.role='operator' and p.active and p.display_name='Teste Operador'
order by u.unit_id limit 2;
do $$ begin assert (select count(*)=2 and count(distinct user_id)=1 from dashboard_fixture);end $$;
grant select on dashboard_fixture to authenticated;
insert into public.imported_quotes(quote_id,unit_id,code,patient_name,created_at,item_count)
select quote_id,unit_id,'SYN-DASHBOARD-'||quote_id,'Paciente fictício',now(),1 from dashboard_fixture;
insert into public.imported_quote_amounts(quote_id,unit_id,amount)
select quote_id,unit_id,350.25 from dashboard_fixture;
select set_config('request.jwt.claims',json_build_object('sub',user_id,'role','authenticated')::text,true) from dashboard_fixture limit 1;
set local role authenticated;
do $$ declare fixture record;receipt_id uuid;state jsonb;begin
 for fixture in select * from dashboard_fixture loop
  assert (select count(*)=0 from public.quote_recovery_operator_amounts(fixture.unit_id,array[fixture.quote_id]));
  receipt_id:=gen_random_uuid();state:=public.manage_quote_settlement(fixture.unit_id,fixture.quote_id,0,receipt_id,'receive',jsonb_build_object('amount',350.25,'receivedOn',(now() at time zone 'America/Belem')::date::text));
  assert state->>'status'='recovered';
  assert (select count(*)=1 from public.quote_contact_events where unit_id=fixture.unit_id and quote_id=fixture.quote_id and action='status_updated' and status='recovered' and operator_id=fixture.user_id);
  assert (select count(*)=1 from public.quote_activity_history(fixture.unit_id,array[fixture.quote_id]) h where h.status='recovered' and h.operator_name='Teste Operador');
  assert (select count(*)=1 and sum(amount)=350.25 and sum(recovered_count)=1 from public.quote_recovery_operator_amounts(fixture.unit_id,array[fixture.quote_id,fixture.quote_id]));
  begin
   perform * from public.quote_recovery_operator_amounts(gen_random_uuid(),array[fixture.quote_id]);
   raise exception 'Unauthorized unit accepted';
  exception when insufficient_privilege then null;end;
  begin
   perform * from public.quote_recovery_operator_amounts(fixture.unit_id,array_fill(fixture.quote_id,array[101]));
   raise exception 'Oversized request accepted';
  exception when insufficient_privilege then null;end;
  begin
   assert (select count(*)=0 from public.imported_quote_amounts where quote_id=fixture.quote_id and unit_id=fixture.unit_id),'Individual amounts exposed to operator';
  exception when insufficient_privilege then null;end;
  state:=public.manage_quote_settlement(fixture.unit_id,fixture.quote_id,1,gen_random_uuid(),'void_receipt',jsonb_build_object('receiptId',receipt_id,'reason','Correção fictícia'));
  assert (state->>'received')::numeric=0;
  assert (select count(*)=0 from public.quote_recovery_operator_amounts(fixture.unit_id,array[fixture.quote_id]));
 end loop;
end $$;
reset role;
do $$ begin assert not has_function_privilege('anon','public.quote_recovery_operator_amounts(uuid,uuid[])','execute');assert not has_function_privilege('anon','private.quote_recovery_operator_amounts(uuid,uuid[])','execute');end $$;
rollback;
