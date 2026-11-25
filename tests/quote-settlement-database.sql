-- Usa um cenário fictício e reverte a inserção dos dados de teste e todas as alterações.
begin;
create temporary table settlement_fixture as select p.user_id,u.unit_id,gen_random_uuid() quote_id
from public.operator_profiles p join public.operator_units u on u.user_id=p.user_id join auth.users a on a.id=p.user_id
where p.role='operator' and p.active and a.deleted_at is null and coalesce(a.raw_app_meta_data->>'must_change_password','false')<>'true' limit 1;
grant select on settlement_fixture to authenticated;
insert into public.imported_quotes(quote_id,unit_id,code,patient_name,created_at,item_count) select quote_id,unit_id,'SYN-RECEIPT','Paciente fictício',now(),1 from settlement_fixture;
insert into public.imported_quote_amounts(quote_id,unit_id,amount) select quote_id,unit_id,1000 from settlement_fixture;
-- Preserva o valor negociado anteriormente. Esse valor deixa de limitar recebimentos e de definir descontos.
insert into private.quote_settlements(unit_id,quote_id,original_amount,negotiated_amount) select unit_id,quote_id,1000,200 from settlement_fixture;
set local role authenticated;
do $$declare f record;s jsonb;receipt1 uuid:=gen_random_uuid();request1 uuid:=gen_random_uuid();d text:=(now() at time zone 'America/Belem')::date::text;begin
 select * into f from settlement_fixture;assert f.user_id is not null;
 perform set_config('request.jwt.claims',json_build_object('sub',f.user_id,'role','authenticated')::text,true);
 s:=public.quote_settlement_snapshot(f.unit_id,f.quote_id);assert (s->>'original')::numeric=1000;assert (s->>'balance')::numeric=1000;assert (s->>'discount')::numeric=0;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,0,gen_random_uuid(),'negotiate','{"amount":800,"reason":"Teste"}');raise exception 'Negotiation accepted';exception when invalid_parameter_value then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,0,gen_random_uuid(),'finalize','{"outcome":"partial","reason":"Teste"}');raise exception 'Empty recovery accepted';exception when invalid_parameter_value then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,0,receipt1,'receive',jsonb_build_object('amount',300,'receivedOn',d));
 assert s->>'status'='partially_recovered';assert not (s->>'closedPartial')::boolean;assert (s->>'balance')::numeric=700;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,0,receipt1,'receive',jsonb_build_object('amount',300,'receivedOn',d));assert (s->>'version')::int=1 and (s->>'received')::numeric=300;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,0,gen_random_uuid(),'finalize','{"outcome":"partial","reason":"Teste"}');raise exception 'Stale accepted';exception when serialization_failure then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,1,gen_random_uuid(),'receive',jsonb_build_object('amount',701,'receivedOn',d));raise exception 'Overpayment accepted';exception when invalid_parameter_value then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,1,gen_random_uuid(),'finalize','{"outcome":"partial","reason":""}');raise exception 'Empty reason accepted';exception when invalid_parameter_value then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,1,gen_random_uuid(),'finalize','{"outcome":"invalid","reason":"Teste"}');raise exception 'Invalid outcome accepted';exception when invalid_parameter_value then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,1,request1,'finalize','{"outcome":"partial","reason":"Paciente não continuará"}');
 assert s->>'status'='partial_closed';assert s->>'closureKind'='partial';assert (s->>'received')::numeric=300;assert (s->>'discount')::numeric=0;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,1,request1,'finalize','{"outcome":"partial","reason":"Paciente não continuará"}');assert (s->>'version')::int=2;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,2,gen_random_uuid(),'receive',jsonb_build_object('amount',1,'receivedOn',d));raise exception 'Closed receipt accepted';exception when invalid_parameter_value then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,2,gen_random_uuid(),'reopen','{"reason":"Paciente retornou"}');assert s->>'status'='partially_recovered' and s->>'closureKind' is null;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,3,gen_random_uuid(),'finalize','{"outcome":"discount","reason":"Desconto confirmado"}');assert s->>'status'='recovered';assert (s->>'discount')::numeric=700;
 assert (select v->>'recovery_outcome'='discount' and v->>'negotiated_amount' is null from public.quote_settlement_totals_v2(f.unit_id,array[f.quote_id]) v);
 assert (select received_amount=300 and negotiated_amount is null and remaining_amount is null from public.quote_settlement_totals(f.unit_id,array[f.quote_id]));
 begin perform public.record_quote_contact(f.quote_id,f.unit_id,'not_recovered','recovered','status_updated');raise exception 'Ledger bypass accepted';exception when invalid_parameter_value then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,4,gen_random_uuid(),'void_receipt',jsonb_build_object('receiptId',receipt1,'reason','Teste'));raise exception 'PIN bypass accepted';exception when insufficient_privilege then null;end;
 begin perform public.quote_settlement_snapshot(gen_random_uuid(),f.quote_id);raise exception 'Unauthorized unit';exception when insufficient_privilege then null;end;
 begin perform * from private.quote_receipts;raise exception 'Ledger exposed';exception when insufficient_privilege then null;end;
end$$;
reset role;
do $$declare f record;s jsonb;begin
 select * into f from settlement_fixture;
 perform set_config('request.jwt.claims',json_build_object('sub',(select user_id from public.operator_profiles where active and role='admin' limit 1),'role','authenticated')::text,true);
 assert (select received_amount=300 and negotiated_amount=1000 and remaining_amount=0 and closed_amount=700 and discount_amount=700 from public.quote_settlement_totals(f.unit_id,array[f.quote_id]));
 assert (select count(*)=4 from private.quote_settlement_audit where quote_id=f.quote_id);
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,4,gen_random_uuid(),'reopen','{"reason":"Teste completo"}');
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,5,gen_random_uuid(),'receive',jsonb_build_object('amount',700,'receivedOn',(now() at time zone 'America/Belem')::date));
 assert (s->>'received')::numeric=1000 and (s->>'balance')::numeric=0 and s->>'closureKind'='paid';
 assert (select v->>'recovery_outcome'='paid' and (v->>'negotiated_amount')::numeric=1000 from public.quote_settlement_totals_v2(f.unit_id,array[f.quote_id]) v);
 assert not has_function_privilege('anon','public.manage_quote_settlement(uuid,uuid,integer,uuid,text,jsonb)','execute');
end$$;
rollback;
