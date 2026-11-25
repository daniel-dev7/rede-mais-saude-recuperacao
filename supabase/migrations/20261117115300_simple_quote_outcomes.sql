-- Registra o resultado de forma atômica e preserva os recebimentos existentes e os status históricos.
create function private.complete_quote_outcome(p_unit_id uuid,p_quote_id uuid,p_expected_version integer,p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s jsonb;old private.quote_settlement_audit%rowtype;total numeric;paid numeric;original numeric;reason text;outcome text;identity text;
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 if p_request_id is null or p_expected_version is null or p_expected_version<0 or p_action is null or p_action not in ('confirm_recovery','not_recovered') or p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid operation' using errcode='22023';end if;
 reason:=trim(coalesce(p_payload->>'reason',''));
 if jsonb_typeof(p_payload->'reason') is distinct from 'string' or length(reason) not between 3 and 500 then raise exception 'Reason required' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||p_quote_id::text,0));
 select * into old from private.quote_settlement_audit where id=p_request_id;
 if found then
  if old.unit_id<>p_unit_id or old.quote_id<>p_quote_id or old.operator_id<>auth.uid() or old.action<>p_action or old.payload<>p_payload then raise exception 'Request already used' using errcode='22023';end if;
  return private.quote_settlement_snapshot(p_unit_id,p_quote_id);
 end if;
 s:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);
 if (s->>'version')::integer<>p_expected_version then raise exception 'Settlement changed' using errcode='40001';end if;
 if (s->>'closedPartial')::boolean then raise exception 'Recovery already closed' using errcode='22023';end if;
 paid:=(s->>'received')::numeric;original:=(s->>'original')::numeric;
 perform private.claim_patient_contact(p_unit_id,'quote',p_quote_id::text);
 if p_action='confirm_recovery' then
  total:=(p_payload->>'amount')::numeric;outcome:=p_payload->>'outcome';
  if jsonb_typeof(p_payload->'amount') is distinct from 'number' or total is null or total<=0 or total<paid or total>original or total<>round(total,2) or outcome is null or outcome not in ('discount','partial','paid') or (total=original)<>(outcome='paid') then raise exception 'Invalid recovery total or outcome' using errcode='22023';end if;
  if total>paid then
   s:=private.manage_quote_settlement(p_unit_id,p_quote_id,(s->>'version')::integer,gen_random_uuid(),'receive',jsonb_build_object('amount',total-paid,'receivedOn',(now() at time zone 'America/Belem')::date));
  end if;
  if not (s->>'closedPartial')::boolean then
   s:=private.manage_quote_settlement(p_unit_id,p_quote_id,(s->>'version')::integer,gen_random_uuid(),'finalize',jsonb_build_object('outcome',outcome,'reason',reason));
  end if;
 else
  if paid>0 then raise exception 'Void receipts before marking as not recovered' using errcode='22023';end if;
  insert into private.quote_settlements(unit_id,quote_id,original_amount,negotiated_amount,version) values(p_unit_id,p_quote_id,original,original,1)
  on conflict(unit_id,quote_id) do update set version=private.quote_settlements.version+1;
  insert into public.quote_recovery(unit_id,quote_id,status) values(p_unit_id,p_quote_id,'not_recovered') on conflict(quote_id,unit_id) do update set status=excluded.status,updated_at=now();
  insert into public.quote_contact_events(unit_id,quote_id,operator_id,action,status) values(p_unit_id,p_quote_id,auth.uid(),'status_updated','not_recovered');
 end if;
 insert into private.quote_settlement_audit(id,unit_id,quote_id,operator_id,action,payload) values(p_request_id,p_unit_id,p_quote_id,auth.uid(),p_action,p_payload);
 select identity_key into identity from private.patient_contact_identity(p_unit_id,'quote',p_quote_id::text);
 delete from public.patient_contact_assignments where unit_id=p_unit_id and identity_key=identity and source_key='quote' and record_key=p_quote_id::text and operator_id=auth.uid();
 return private.quote_settlement_snapshot(p_unit_id,p_quote_id);
end;$$;
revoke all on function private.complete_quote_outcome(uuid,uuid,integer,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function private.complete_quote_outcome(uuid,uuid,integer,uuid,text,jsonb) to authenticated;
create or replace function private.manage_quote_settlement(p_unit_id uuid,p_quote_id uuid,p_expected_version integer,p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_state jsonb;v_original numeric;v_agreed numeric;v_paid numeric;v_amount numeric;v_date date;v_reason text;v_status text;v_old private.quote_settlement_audit%rowtype;v_receipt private.quote_receipts%rowtype;
begin
 if p_action in ('confirm_recovery','not_recovered') then return private.complete_quote_outcome(p_unit_id,p_quote_id,p_expected_version,p_request_id,p_action,p_payload);end if;
 if p_action='void_receipt' then raise exception 'Administrator PIN required' using errcode='42501';end if;
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 if p_request_id is null or p_expected_version is null or p_expected_version<0 or p_action is null or p_action not in ('receive','finalize','reopen') or p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid operation' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||p_quote_id::text,0));
 select * into v_old from private.quote_settlement_audit where id=p_request_id;
 if found then
  if v_old.unit_id<>p_unit_id or v_old.quote_id<>p_quote_id or v_old.operator_id<>auth.uid() or v_old.action<>p_action or v_old.payload<>p_payload then raise exception 'Request ID already used' using errcode='22023';end if;
  return private.quote_settlement_snapshot(p_unit_id,p_quote_id);
 end if;
 v_state:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);
 if (v_state->>'version')::integer<>p_expected_version then raise exception 'Settlement changed; reload' using errcode='40001';end if;
 perform private.claim_patient_contact(p_unit_id,'quote',p_quote_id::text);
 v_original:=(v_state->>'original')::numeric;v_agreed:=(v_state->>'negotiated')::numeric;v_paid:=(v_state->>'received')::numeric;
 insert into private.quote_settlements(unit_id,quote_id,original_amount,negotiated_amount) values(p_unit_id,p_quote_id,v_original,v_agreed) on conflict do nothing;
 v_reason:=trim(coalesce(p_payload->>'reason',''));
 if length(v_reason)>500 then raise exception 'Reason too long' using errcode='22023';end if;
 if p_action='receive' then
  if (v_state->>'closedPartial')::boolean then raise exception 'Reopen before receiving' using errcode='22023';end if;
  v_amount:=(p_payload->>'amount')::numeric;v_date:=(p_payload->>'receivedOn')::date;
  if v_amount is null or v_amount<=0 or v_amount<>round(v_amount,2) or v_paid+v_amount>v_original or v_date is null or v_date>(now() at time zone 'America/Belem')::date then raise exception 'Invalid receipt amount or date' using errcode='22023';end if;
  insert into private.quote_receipts(id,unit_id,quote_id,amount,received_on,recorded_by) values(p_request_id,p_unit_id,p_quote_id,v_amount,v_date,auth.uid());
  update private.quote_settlements set recovery_operator_id=coalesce(recovery_operator_id,auth.uid()) where unit_id=p_unit_id and quote_id=p_quote_id;
  if v_paid+v_amount=v_original then update private.quote_settlements set closed_partial=true,closure_kind='paid' where unit_id=p_unit_id and quote_id=p_quote_id;end if;
 elsif p_action='finalize' then
  if (v_state->>'closedPartial')::boolean or v_paid<=0 or v_paid>=v_original or length(v_reason)<3 or coalesce(p_payload->>'outcome','') not in ('discount','partial') then raise exception 'Partial receipt, outcome and reason required' using errcode='22023';end if;
  update private.quote_settlements set closed_partial=true,closure_kind=p_payload->>'outcome' where unit_id=p_unit_id and quote_id=p_quote_id;
 elsif p_action='reopen' then
  if not (v_state->>'closedPartial')::boolean or length(v_reason)<3 then raise exception 'Closed recovery and reason required' using errcode='22023';end if;
  update private.quote_settlements set closed_partial=false,closure_kind=null where unit_id=p_unit_id and quote_id=p_quote_id;
 end if;
 update private.quote_settlements set version=version+1 where unit_id=p_unit_id and quote_id=p_quote_id;
 v_state:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);v_status:=v_state->>'status';
 if v_status='pending' then v_status:='contacted';end if;
 insert into public.quote_recovery(quote_id,unit_id,status) values(p_quote_id,p_unit_id,v_status) on conflict(quote_id,unit_id) do update set status=excluded.status,updated_at=now();
 insert into public.quote_contact_events(quote_id,unit_id,operator_id,action,status) values(p_quote_id,p_unit_id,auth.uid(),'status_updated',v_status);
 insert into private.quote_settlement_audit(id,unit_id,quote_id,operator_id,action,payload) values(p_request_id,p_unit_id,p_quote_id,auth.uid(),p_action,p_payload);
 return private.quote_settlement_snapshot(p_unit_id,p_quote_id);
end;$$;
-- Adiciona metadados explícitos do resultado e preserva a assinatura de retorno da RPC existente.
create or replace function private.quote_settlement_totals_v2(p_unit_id uuid,p_quote_ids uuid[]) returns setof jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 return query select to_jsonb(t)||jsonb_build_object('recovery_outcome',case when t.received_amount>0 and s.closed_partial then s.closure_kind else null end,'recovery_reason',case when t.settlement_status='no_response' then 'Sem resposta' when t.settlement_status='not_recovered' then (select a.payload->>'reason' from private.quote_settlement_audit a where a.unit_id=p_unit_id and a.quote_id=t.quote_id and a.action='not_recovered' order by a.created_at desc,a.id desc limit 1) else null end)
 from private.quote_settlement_totals(p_unit_id,p_quote_ids) t
 left join private.quote_settlements s on s.unit_id=p_unit_id and s.quote_id=t.quote_id;
end;$$;
