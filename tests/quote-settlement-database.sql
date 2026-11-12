-- Cenário fictício, transação integralmente revertida.
begin;
create temporary table settlement_fixture as
select p.user_id,u.unit_id,gen_random_uuid() quote_id from public.operator_profiles p join public.operator_units u on u.user_id=p.user_id
where p.role='operator' and p.active and p.display_name='Teste Operador' order by u.unit_id limit 1;
do $$begin assert (select count(*)=1 from settlement_fixture);end$$;
grant select on settlement_fixture to authenticated;
insert into public.imported_quotes(quote_id,unit_id,code,patient_name,created_at,item_count)
select quote_id,unit_id,'SYN-PARCIAL-'||quote_id,'Paciente fictício',now(),1 from settlement_fixture;
insert into public.imported_quote_amounts(quote_id,unit_id,amount) select quote_id,unit_id,1000 from settlement_fixture;
select set_config('request.jwt.claims',json_build_object('sub',user_id,'role','authenticated')::text,true) from settlement_fixture;
set local role authenticated;
do $$declare f record;s jsonb;receipt1 uuid:=gen_random_uuid();receipt2 uuid:=gen_random_uuid();d text:=(now() at time zone 'America/Belem')::date::text;begin
 select * into f from settlement_fixture;
 s:=public.quote_settlement_snapshot(f.unit_id,f.quote_id);assert (s->>'original')::numeric=1000;assert (s->>'version')::int=0;
 begin perform public.record_quote_contact(f.quote_id,f.unit_id,'recovered','pending','status_updated');raise exception 'Fake recovery accepted';exception when invalid_parameter_value then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,0,gen_random_uuid(),'negotiate','{"amount":800,"reason":"Desconto combinado"}');
 assert (s->>'negotiated')::numeric=800 and (s->>'discount')::numeric=200;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,1,receipt1,'receive',jsonb_build_object('amount',300,'receivedOn',d));
 assert s->>'status'='partially_recovered' and (s->>'received')::numeric=300 and (s->>'balance')::numeric=500;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,1,receipt1,'receive',jsonb_build_object('amount',300,'receivedOn',d));
 assert (s->>'received')::numeric=300 and (s->>'version')::int=2 and jsonb_array_length(s->'receipts')=1;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,1,gen_random_uuid(),'receive',jsonb_build_object('amount',1,'receivedOn',d));raise exception 'Stale version accepted';exception when serialization_failure then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,2,gen_random_uuid(),'receive',jsonb_build_object('amount',501,'receivedOn',d));raise exception 'Overpayment accepted';exception when invalid_parameter_value then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,2,gen_random_uuid(),'receive',jsonb_build_object('amount',1.001,'receivedOn',d));raise exception 'Extra decimals accepted';exception when invalid_parameter_value then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,2,gen_random_uuid(),'receive',jsonb_build_object('amount',1,'receivedOn','2099-01-01'));raise exception 'Future date accepted';exception when invalid_parameter_value then null;end;
 assert public.record_quote_contact(f.quote_id,f.unit_id,'partially_recovered','partially_recovered','whatsapp_open_requested');
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,2,receipt2,'receive',jsonb_build_object('amount',500,'receivedOn',d));
 assert s->>'status'='recovered' and (s->>'received')::numeric=800 and (s->>'balance')::numeric=0;
 assert (select count(*)=1 and sum(amount)=800 and sum(recovered_count)=1 from public.quote_recovery_operator_amounts(f.unit_id,array[f.quote_id,f.quote_id]));
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,3,gen_random_uuid(),'void_receipt',jsonb_build_object('receiptId',receipt2,'reason','Lançamento incorreto'));
 assert s->>'status'='partially_recovered' and (s->>'received')::numeric=300 and jsonb_array_length(s->'receipts')=2;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,4,gen_random_uuid(),'close_partial','{"reason":"Paciente desistiu do restante"}');
 assert s->>'status'='partial_closed' and (s->>'received')::numeric=300 and (s->>'balance')::numeric=500;
 assert (select received_amount=300 and negotiated_amount is null and remaining_amount is null from public.quote_settlement_totals(f.unit_id,array[f.quote_id]));
 begin perform public.record_quote_contact(f.quote_id,f.unit_id,'not_recovered','partial_closed','status_updated');raise exception 'Ledger status bypass accepted';exception when invalid_parameter_value then null;end;
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,5,gen_random_uuid(),'receive',jsonb_build_object('amount',1,'receivedOn',d));raise exception 'Closed receipt accepted';exception when invalid_parameter_value then null;end;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,5,gen_random_uuid(),'reopen','{"reason":"Paciente retomou o orçamento"}');assert s->>'status'='partially_recovered';
 begin perform public.quote_settlement_snapshot(gen_random_uuid(),f.quote_id);raise exception 'Unauthorized unit accepted';exception when insufficient_privilege then null;end;
 begin perform public.quote_settlement_snapshot(f.unit_id,gen_random_uuid());raise exception 'Unknown quote accepted';exception when invalid_parameter_value then null;end;
 begin perform * from private.quote_receipts;raise exception 'Ledger exposed';exception when insufficient_privilege then null;end;
 assert jsonb_array_length(s->'history')=6;
 s:=public.manage_quote_settlement(f.unit_id,f.quote_id,6,gen_random_uuid(),'close_partial','{"reason":"Encerramento confirmado"}');
end$$;
reset role;
do $$declare f record;begin select * into f from settlement_fixture;assert (select count(*)=2 from private.quote_receipts where quote_id=f.quote_id);assert (select count(*)=7 from private.quote_settlement_audit where quote_id=f.quote_id);assert not has_function_privilege('anon','public.manage_quote_settlement(uuid,uuid,integer,uuid,text,jsonb)','execute');end$$;
select set_config('request.jwt.claims',json_build_object('sub',user_id,'role','authenticated')::text,true) from public.operator_profiles where active and role='admin' limit 1;
set local role authenticated;
do $$declare f record;begin
 select * into f from settlement_fixture;
 assert (select received_amount=300 and negotiated_amount=800 and remaining_amount=0 and closed_amount=500 and discount_amount=200 from public.quote_settlement_totals(f.unit_id,array[f.quote_id]));
end$$;
reset role;
rollback;
