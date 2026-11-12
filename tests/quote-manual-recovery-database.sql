-- Apenas fixtures com IDs aleatórios; nenhuma alteração persiste após ROLLBACK.
begin;
create temporary table manual_quote_fixture as
select p.user_id,u.unit_id,gen_random_uuid() as quote_id
from public.operator_profiles p
join public.operator_units u on u.user_id=p.user_id
join public.clinic_units c on c.id=u.unit_id
where p.role='operator' and p.active and p.display_name='Teste Operador'
order by (c.name='Almirante Barroso') desc,c.name
limit 2;
do $$ begin assert (select count(*)=2 and count(distinct user_id)=1 from manual_quote_fixture),'Requires the test operator with two permitted units';end $$;
grant select on manual_quote_fixture to authenticated;
insert into public.imported_quotes(quote_id,unit_id,code,patient_id,patient_name,phone,created_at,item_count)
select quote_id,unit_id,'SYN-MANUAL-'||quote_id,null,'Paciente fictício',null,now(),1 from manual_quote_fixture;
insert into public.imported_quote_amounts(quote_id,unit_id,amount)
select quote_id,unit_id,350.25 from manual_quote_fixture;
select set_config('request.jwt.claims',json_build_object('sub',user_id,'role','authenticated')::text,true)
from manual_quote_fixture limit 1;
set local role authenticated;
do $$ declare fixture record;state jsonb;receipt_id uuid;begin
 for fixture in select * from manual_quote_fixture loop
  begin perform public.record_quote_contact(fixture.quote_id,fixture.unit_id,'recovered','pending','status_updated');raise exception 'Receipt required';exception when invalid_parameter_value then null;end;
  receipt_id:=gen_random_uuid();state:=public.manage_quote_settlement(fixture.unit_id,fixture.quote_id,0,receipt_id,'receive',jsonb_build_object('amount',350.25,'receivedOn',(now() at time zone 'America/Belem')::date::text));
  assert state->>'status'='recovered';
  assert (select status='recovered' from public.quote_recovery where quote_id=fixture.quote_id and unit_id=fixture.unit_id);
  state:=public.manage_quote_settlement(fixture.unit_id,fixture.quote_id,0,receipt_id,'receive',jsonb_build_object('amount',350.25,'receivedOn',(now() at time zone 'America/Belem')::date::text));
  assert (state->>'version')::int=1;
  state:=public.manage_quote_settlement(fixture.unit_id,fixture.quote_id,1,gen_random_uuid(),'void_receipt',jsonb_build_object('receiptId',receipt_id,'reason','Correção fictícia'));
  assert state->>'status'='contacted' and (state->>'received')::numeric=0;
  assert (select count(*)=2 from public.quote_activity_history(fixture.unit_id,array[fixture.quote_id]));
 end loop;
end $$;
reset role;
rollback;
