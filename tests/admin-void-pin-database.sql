-- Usa dados fictícios e reverte todas as alterações, inclusive as dos PINs de teste.
begin;
create temporary table pin_fixture as select
 'bfdcf3a9-331f-4541-a5d5-94026aef5b6c'::uuid owner_id,
 (select user_id from public.operator_profiles where role='operator' and active limit 1) operator_id,
 (select id from public.clinic_units order by id limit 1) unit_id,
 gen_random_uuid() quote_id,gen_random_uuid() receipt_id,gen_random_uuid() request_id;
grant select on pin_fixture to authenticated;
insert into public.imported_quotes(quote_id,unit_id,code,patient_name,created_at,item_count) select quote_id,unit_id,'SYN-PIN','Paciente fictício',now(),1 from pin_fixture;
insert into public.imported_quote_amounts(quote_id,unit_id,amount) select quote_id,unit_id,1000 from pin_fixture;
insert into private.quote_settlements(unit_id,quote_id,original_amount,negotiated_amount,version,closed_partial,closure_kind) select unit_id,quote_id,1000,800,1,true,'discount' from pin_fixture;
insert into private.quote_receipts(id,unit_id,quote_id,amount,received_on,recorded_by) select receipt_id,unit_id,quote_id,250,current_date,owner_id from pin_fixture;
-- Concede acesso ao operador fictício pelo esquema existente de vínculos com unidades.
insert into public.operator_units(user_id,unit_id) select operator_id,unit_id from pin_fixture on conflict do nothing;
set local role authenticated;
do $$declare f record;r jsonb;begin
 select * into f from pin_fixture;assert f.operator_id is not null;
 perform set_config('request.jwt.claims',json_build_object('sub',f.operator_id,'role','authenticated')::text,true);
 begin perform public.set_admin_void_pin(f.owner_id,'123456');raise exception 'Operator set PIN';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',json_build_object('sub',f.owner_id,'role','authenticated')::text,true);
 assert public.set_admin_void_pin(f.owner_id,'123456');assert public.set_admin_void_pin(f.owner_id,'654321');
 begin perform public.manage_quote_settlement(f.unit_id,f.quote_id,1,gen_random_uuid(),'void_receipt',jsonb_build_object('receiptId',f.receipt_id,'reason','Synthetic'));raise exception 'Legacy bypass';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',json_build_object('sub',f.operator_id,'role','authenticated')::text,true);
 assert exists(select 1 from public.void_authorizers(f.unit_id) where id=f.owner_id);
 r:=public.void_quote_receipt_with_pin(f.unit_id,f.quote_id,f.receipt_id,0,gen_random_uuid(),'Synthetic',f.owner_id,'654321');assert r->>'code'='conflict';
 r:=public.void_quote_receipt_with_pin(f.unit_id,f.quote_id,f.receipt_id,1,gen_random_uuid(),'Synthetic',f.owner_id,'123456');assert r->>'code'='invalid_pin';
 assert (public.quote_settlement_snapshot(f.unit_id,f.quote_id)->>'received')::numeric=250;
 for i in 1..4 loop r:=public.void_quote_receipt_with_pin(f.unit_id,f.quote_id,f.receipt_id,1,gen_random_uuid(),'Synthetic',f.owner_id,'000000');assert r->>'code'='invalid_pin';end loop;
 r:=public.void_quote_receipt_with_pin(f.unit_id,f.quote_id,f.receipt_id,1,gen_random_uuid(),'Synthetic',f.owner_id,'654321');assert r->>'code'='rate_limit';
end$$;
reset role;
do $$begin assert (select failed=5 from private.void_pin_attempts where operator_id=(select operator_id from pin_fixture));end$$;
update private.void_pin_attempts set window_start=now()-interval '16 minutes' where operator_id=(select operator_id from pin_fixture);
set local role authenticated;
do $$declare f record;r jsonb;begin
 select * into f from pin_fixture;
 perform set_config('request.jwt.claims',json_build_object('sub',f.operator_id,'role','authenticated')::text,true);
 r:=public.void_quote_receipt_with_pin(f.unit_id,f.quote_id,f.receipt_id,1,f.request_id,'Synthetic',f.owner_id,'654321');assert (r->'settlement'->>'received')::numeric=0;assert (r->'settlement'->>'version')::integer=2;assert not (r->'settlement'->>'closedPartial')::boolean;assert r->'settlement'->>'closureKind' is null;
 r:=public.void_quote_receipt_with_pin(f.unit_id,f.quote_id,f.receipt_id,1,f.request_id,'Synthetic',f.owner_id,'654321');assert (r->'settlement'->>'version')::integer=2;assert not (r->'settlement'->>'closedPartial')::boolean;assert r->'settlement'->>'closureKind' is null;
end$$;
reset role;
do $$begin
 assert (select count(*)=1 from private.quote_settlement_audit where id=(select request_id from pin_fixture));
 assert (select operator_id=(select operator_id from pin_fixture) and payload->>'approvedBy'=(select owner_id::text from pin_fixture) and not payload ? 'pin' from private.quote_settlement_audit where id=(select request_id from pin_fixture));
 assert (select pin_hash not in ('123456','654321') from private.admin_void_pins where admin_id=(select owner_id from pin_fixture));
 assert not has_function_privilege('anon','public.void_quote_receipt_with_pin(uuid,uuid,uuid,integer,uuid,text,uuid,text)','execute');
 assert not has_table_privilege('authenticated','private.admin_void_pins','select');
end$$;
rollback;
