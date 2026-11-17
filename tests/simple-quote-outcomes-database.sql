begin;
create temporary table outcome_fixture as select p.user_id,u.unit_id,gen_random_uuid() q1,gen_random_uuid() q2,gen_random_uuid() q3,gen_random_uuid() req
from public.operator_profiles p join public.operator_units u on u.user_id=p.user_id join auth.users a on a.id=p.user_id
where p.role='operator' and p.active and a.deleted_at is null and coalesce(a.raw_app_meta_data->>'must_change_password','false')<>'true' limit 1;
grant select on outcome_fixture to authenticated;
insert into public.imported_quotes(quote_id,unit_id,code,patient_name,created_at,item_count) select q,unit_id,'SYN-OUTCOME','Paciente fictício',now(),1 from outcome_fixture cross join lateral unnest(array[q1,q2,q3]) q;
insert into public.imported_quote_amounts(quote_id,unit_id,amount) select q,unit_id,1000 from outcome_fixture cross join lateral unnest(array[q1,q2,q3]) q;
set local role authenticated;
do $$declare f record;s jsonb;begin
 select * into f from outcome_fixture;assert f.user_id is not null;
 perform set_config('request.jwt.claims',json_build_object('sub',f.user_id,'role','authenticated')::text,true);
 begin perform public.manage_quote_settlement(f.unit_id,f.q1,0,gen_random_uuid(),'confirm_recovery','{"amount":300,"outcome":"partial","reason":""}');raise exception 'Empty reason accepted';exception when invalid_parameter_value then null;end;
 s:=public.quote_settlement_snapshot(f.unit_id,f.q1);assert (s->>'received')::numeric=0;
 begin perform public.manage_quote_settlement(f.unit_id,f.q1,0,gen_random_uuid(),'confirm_recovery','{"amount":1001,"outcome":"partial","reason":"Teste"}');raise exception 'Overpayment accepted';exception when invalid_parameter_value then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.q1,0,f.req,'confirm_recovery','{"amount":750,"outcome":"discount","reason":"Desconto confirmado"}');
 assert (s->>'received')::numeric=750 and (s->>'closedPartial')::boolean and s->>'closureKind'='discount';
 s:=public.manage_quote_settlement(f.unit_id,f.q1,0,f.req,'confirm_recovery','{"amount":750,"outcome":"discount","reason":"Desconto confirmado"}');assert (s->>'received')::numeric=750 and jsonb_array_length(s->'receipts')=1;
 begin perform public.manage_quote_settlement(f.unit_id,f.q1,2,f.req,'confirm_recovery','{"amount":750,"outcome":"discount","reason":"Outro motivo"}');raise exception 'Request reused';exception when invalid_parameter_value then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.q1,2,gen_random_uuid(),'not_recovered','{"reason":"Sem resposta"}');raise exception 'Closed overwritten';exception when invalid_parameter_value then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.q2,0,gen_random_uuid(),'not_recovered','{"reason":"Sem resposta"}');assert s->>'status'='not_recovered' and (s->>'received')::numeric=0;
 assert (select v->>'recovery_reason'='Sem resposta' from public.quote_settlement_totals_v2(f.unit_id,array[f.q2]) v);
 begin perform public.manage_quote_settlement(f.unit_id,f.q2,0,gen_random_uuid(),'not_recovered','{"reason":"Sem interesse"}');raise exception 'Stale overwrite';exception when serialization_failure then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.q3,0,gen_random_uuid(),'receive',jsonb_build_object('amount',100,'receivedOn',(now() at time zone 'America/Belem')::date));
 begin perform public.manage_quote_settlement(f.unit_id,f.q3,1,gen_random_uuid(),'not_recovered','{"reason":"Sem resposta"}');raise exception 'Existing receipts ignored';exception when invalid_parameter_value then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.q3,1,gen_random_uuid(),'confirm_recovery','{"amount":300,"outcome":"partial","reason":"Parte dos procedimentos"}');assert (s->>'received')::numeric=300 and (s->>'closedPartial')::boolean and s->>'closureKind'='partial';assert jsonb_array_length(s->'receipts')=2;
 begin perform public.manage_quote_settlement(gen_random_uuid(),f.q1,0,gen_random_uuid(),'confirm_recovery','{"amount":300,"outcome":"partial","reason":"Teste"}');raise exception 'Unit bypass';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$declare f record;begin select * into f from outcome_fixture;
 assert (select count(*)=0 from public.patient_contact_assignments where unit_id=f.unit_id and record_key in (f.q1::text,f.q2::text,f.q3::text));
 assert (select count(*)=1 from private.quote_settlement_audit where id=f.req and operator_id=f.user_id and action='confirm_recovery');
 assert not has_function_privilege('anon','private.complete_quote_outcome(uuid,uuid,integer,uuid,text,jsonb)','execute');
end$$;
rollback;
