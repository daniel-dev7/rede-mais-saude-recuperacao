-- Dados fictícios e permissões exercitados na mesma transação, sempre revertida.
begin;
create temporary table reset_fixture as select
 'bfdcf3a9-331f-4541-a5d5-94026aef5b6c'::uuid owner_id,
 (select user_id from public.operator_profiles where role='operator' and active limit 1) operator_id,
 (select id from public.clinic_units order by id limit 1) unit_id,
 (select id from public.clinic_units order by id offset 1 limit 1) other_unit_id,
 gen_random_uuid() quote_id,gen_random_uuid() request_id;
grant select on reset_fixture to authenticated;
insert into public.imported_quotes(quote_id,unit_id,code,patient_name,created_at,item_count)
select quote_id,u.id,'SYN-RESET-'||quote_id,'Paciente fictício',now(),1 from reset_fixture cross join lateral unnest(array[unit_id,other_unit_id]) u(id);
insert into public.imported_quote_amounts(quote_id,unit_id,amount)
select quote_id,u.id,1000 from reset_fixture cross join lateral unnest(array[unit_id,other_unit_id]) u(id);
insert into private.quote_settlements(unit_id,quote_id,original_amount,negotiated_amount,recovery_operator_id,closed_partial,version)
select u.id,quote_id,1000,800,owner_id,true,4 from reset_fixture cross join lateral unnest(array[unit_id,other_unit_id]) u(id);
insert into private.quote_receipts(id,unit_id,quote_id,amount,received_on,recorded_by)
select gen_random_uuid(),u.id,quote_id,250,current_date,owner_id from reset_fixture cross join lateral unnest(array[unit_id,other_unit_id]) u(id);
insert into public.quote_recovery(quote_id,unit_id,status) select quote_id,u.id,'partial_closed' from reset_fixture cross join lateral unnest(array[unit_id,other_unit_id]) u(id);
insert into public.quote_contact_events(quote_id,unit_id,operator_id,action,status) select quote_id,u.id,owner_id,'status_updated','partial_closed' from reset_fixture cross join lateral unnest(array[unit_id,other_unit_id]) u(id);
set local role authenticated;
do $$declare f record;p jsonb;s jsonb;begin
 select * into f from reset_fixture;
 perform set_config('request.jwt.claims',json_build_object('sub',f.operator_id,'role','authenticated')::text,true);
 begin perform public.quote_reset_preview(f.unit_id,f.quote_id);raise exception 'Operator preview allowed';exception when insufficient_privilege then null;end;
 begin perform public.reset_quote_contact(f.unit_id,f.quote_id,'bad',f.request_id,'Teste');raise exception 'Operator reset allowed';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',json_build_object('sub',f.owner_id,'role','authenticated')::text,true);
 p:=public.quote_reset_preview(f.unit_id,f.quote_id);assert (p->>'received')::numeric=250;assert (p->>'contacts')::integer=1;
 begin perform public.reset_quote_contact(f.unit_id,f.quote_id,'stale',f.request_id,'Teste');raise exception 'Stale request allowed';exception when serialization_failure then null;end;
 begin perform public.reset_quote_contact(f.unit_id,f.quote_id,p->>'token',f.request_id,'');raise exception 'Empty reason allowed';exception when invalid_parameter_value then null;end;
 assert public.reset_quote_contact(f.unit_id,f.quote_id,p->>'token',f.request_id,'Teste fictício');
 assert public.reset_quote_contact(f.unit_id,f.quote_id,p->>'token',f.request_id,'Teste fictício');
 s:=public.quote_settlement_snapshot(f.unit_id,f.quote_id);
 assert s->>'status'='pending';assert (s->>'received')::numeric=0;assert (s->>'negotiated')::numeric=1000;assert (s->>'closedPartial')::boolean=false;assert (s->>'version')::integer=5;
 assert (public.quote_reset_preview(f.unit_id,f.quote_id)->>'contacts')::integer=0;
 s:=public.quote_settlement_snapshot(f.other_unit_id,f.quote_id);assert (s->>'received')::numeric=250;
end$$;
reset role;
-- Mesmo um administrador comum não ganha acesso à ação.
update public.operator_profiles set role='admin' where user_id=(select operator_id from reset_fixture);
set local role authenticated;
do $$declare f record;begin
 select * into f from reset_fixture;
 perform set_config('request.jwt.claims',json_build_object('sub',f.operator_id,'role','authenticated')::text,true);
 begin perform public.reset_quote_contact(f.unit_id,f.quote_id,'bad',f.request_id,'Teste');raise exception 'Other admin allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$begin
 assert (select count(*)=1 from private.quote_settlement_audit where id=(select request_id from reset_fixture));
 assert (select jsonb_array_length(payload->'archivedContacts')=1 from private.quote_settlement_audit where id=(select request_id from reset_fixture));
 -- O histórico do paciente mantém o registro mesmo depois da limpeza operacional.
 set local role authenticated;
 perform set_config('request.jwt.claims',json_build_object('sub',(select owner_id from reset_fixture),'role','authenticated')::text,true);
 assert (select count(*)=1 from public.quote_reset_history((select unit_id from reset_fixture),array[(select quote_id from reset_fixture)]));
 assert (select reason='Teste fictício' and action='reset_contact' and status='pending'
   from public.quote_reset_history((select unit_id from reset_fixture),array[(select quote_id from reset_fixture)]));
 reset role;
 assert (select count(*)=2 from public.imported_quotes where quote_id=(select quote_id from reset_fixture));
 assert not has_function_privilege('anon','public.reset_quote_contact(uuid,uuid,text,uuid,text)','execute');
end$$;
rollback;
