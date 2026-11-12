-- Valida as duas fontes de autoria com o papel operador. Tudo é revertido.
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
select set_config('request.jwt.claims',json_build_object('sub',user_id,'role','authenticated')::text,true) from dashboard_fixture limit 1;
set local role authenticated;
do $$ declare fixture record;begin
 for fixture in select * from dashboard_fixture loop
  assert public.record_quote_contact(fixture.quote_id,fixture.unit_id,'recovered','pending','status_updated');
  assert (select count(*)=1 from public.quote_contact_events where unit_id=fixture.unit_id and quote_id=fixture.quote_id and action='status_updated' and status='recovered' and operator_id=fixture.user_id);
  assert (select count(*)=1 from public.quote_activity_history(fixture.unit_id,array[fixture.quote_id]) h where h.status='recovered' and h.operator_name='Teste Operador');
 end loop;
end $$;
reset role;
rollback;
