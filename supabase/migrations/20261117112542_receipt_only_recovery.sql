-- Preserva as negociações anteriores e a auditoria. Novas operações usam o valor original.
alter table private.quote_settlements add column closure_kind text check(closure_kind in ('discount','partial','paid'));
update private.quote_settlements s set closure_kind=case when s.closed_partial then 'partial' when s.negotiated_amount<s.original_amount then 'discount' else 'paid' end,closed_partial=true,version=version+1
from (select unit_id,quote_id,sum(amount) amount from private.quote_receipts where voided_at is null group by unit_id,quote_id) p
where p.unit_id=s.unit_id and p.quote_id=s.quote_id and p.amount>0 and (s.closed_partial or p.amount>=s.negotiated_amount);
create or replace function private.quote_settlement_snapshot(p_unit_id uuid,p_quote_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_kind text;v_original numeric;v_agreed numeric;v_paid numeric;v_closed boolean;v_version integer;v_status text;v_receipts jsonb;v_audit jsonb;
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 select coalesce(s.original_amount,a.amount),coalesce(s.negotiated_amount,a.amount),coalesce(s.closed_partial,false),coalesce(s.version,0),coalesce(r.status,'pending'),s.closure_kind
 into v_original,v_agreed,v_closed,v_version,v_status,v_kind
 from public.imported_quotes q join public.imported_quote_amounts a on a.unit_id=q.unit_id and a.quote_id=q.quote_id
 left join private.quote_settlements s on s.unit_id=q.unit_id and s.quote_id=q.quote_id
 left join public.quote_recovery r on r.unit_id=q.unit_id and r.quote_id=q.quote_id
 where q.unit_id=p_unit_id and q.quote_id=p_quote_id;
 if not found then raise exception 'Quote unavailable' using errcode='22023';end if;
 select coalesce(sum(amount),0) into v_paid from private.quote_receipts where unit_id=p_unit_id and quote_id=p_quote_id and voided_at is null;
 v_closed:=v_closed and v_paid>0;
 v_status:=case when v_paid>0 and v_closed and v_kind in ('discount','paid') then 'recovered' when v_paid>0 and v_closed then 'partial_closed' when v_paid>0 then 'partially_recovered' when v_status in ('recovered','partially_recovered','partial_closed') then 'contacted' else v_status end;
 select coalesce(jsonb_agg(x order by x.created_at desc,x.id desc),'[]') into v_receipts from (
 select e.id,e.amount,e.received_on,e.created_at,p.display_name as operator_name,e.voided_at,e.void_reason
 from private.quote_receipts e left join public.operator_profiles p on p.user_id=e.recorded_by where e.unit_id=p_unit_id and e.quote_id=p_quote_id
 ) x;
 select coalesce(jsonb_agg(x order by x.created_at desc,x.id desc),'[]') into v_audit from (
 select e.id,e.action,e.payload,e.created_at,p.display_name as operator_name from private.quote_settlement_audit e
 left join public.operator_profiles p on p.user_id=e.operator_id where e.unit_id=p_unit_id and e.quote_id=p_quote_id
 ) x;
 return jsonb_build_object('original',v_original,'negotiated',v_original,'received',v_paid,'balance',greatest(0,v_original-v_paid),'discount',case when v_closed and v_kind='discount' then greatest(0,v_original-v_paid) else 0 end,'closureKind',case when v_closed then v_kind else null end,'closedPartial',v_closed,'version',v_version,'status',v_status,'receipts',v_receipts,'history',v_audit);
end;$$;
create or replace function private.manage_quote_settlement(p_unit_id uuid,p_quote_id uuid,p_expected_version integer,p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_state jsonb;v_original numeric;v_agreed numeric;v_paid numeric;v_amount numeric;v_date date;v_reason text;v_status text;v_old private.quote_settlement_audit%rowtype;v_receipt private.quote_receipts%rowtype;
begin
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
create or replace function private.quote_settlement_totals(p_unit_id uuid,p_quote_ids uuid[])
returns table(quote_id uuid,received_amount numeric,negotiated_amount numeric,remaining_amount numeric,discount_amount numeric,closed_amount numeric,settlement_status text,operator_id uuid,operator_name text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_quote_ids is null or cardinality(p_quote_ids)>100 or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 return query
 select q.quote_id,paid.amount,
 case when private.is_admin() then coalesce(s.original_amount,a.amount) else null end,
 case when private.is_admin() then case when coalesce(s.closed_partial,false) then 0 else coalesce(s.original_amount,a.amount)-paid.amount end else null end,
 case when private.is_admin() then case when s.closed_partial and s.closure_kind='discount' and paid.amount>0 then greatest(0,coalesce(s.original_amount,a.amount)-paid.amount) else 0 end else null end,
 case when private.is_admin() and coalesce(s.closed_partial,false) then coalesce(s.original_amount,a.amount)-paid.amount else 0 end,
 case when paid.amount>0 and s.closed_partial and s.closure_kind in ('discount','paid') then 'recovered' when paid.amount>0 and coalesce(s.closed_partial,false) then 'partial_closed' when paid.amount>0 then 'partially_recovered' when r.status in ('recovered','partially_recovered','partial_closed') then 'contacted' else coalesce(r.status,'pending') end,
 s.recovery_operator_id,p.display_name
 from public.imported_quotes q join public.imported_quote_amounts a on a.unit_id=q.unit_id and a.quote_id=q.quote_id
 left join private.quote_settlements s on s.unit_id=q.unit_id and s.quote_id=q.quote_id
 left join public.quote_recovery r on r.unit_id=q.unit_id and r.quote_id=q.quote_id
 left join public.operator_profiles p on p.user_id=s.recovery_operator_id
 cross join lateral(select coalesce(sum(e.amount),0) as amount from private.quote_receipts e where e.unit_id=q.unit_id and e.quote_id=q.quote_id and e.voided_at is null) paid
 where q.unit_id=p_unit_id and q.quote_id=any(p_quote_ids);
end;$$;
create or replace function private.void_quote_receipt_with_pin(p_unit_id uuid,p_quote_id uuid,p_receipt_id uuid,p_expected_version integer,p_request_id uuid,p_reason text,p_admin_id uuid,p_pin text) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_pin private.admin_void_pins%rowtype;v_attempt private.void_pin_attempts%rowtype;v_old private.quote_settlement_audit%rowtype;v_receipt private.quote_receipts%rowtype;v_state jsonb;v_status text;v_admin_name text;
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 if p_request_id is null or p_admin_id is null or p_receipt_id is null or p_expected_version is null or p_expected_version<0 or length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Invalid operation' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||p_quote_id::text,0));
 select * into v_old from private.quote_settlement_audit where id=p_request_id;
 if found then
  if v_old.unit_id<>p_unit_id or v_old.quote_id<>p_quote_id or v_old.operator_id<>auth.uid() or v_old.action<>'void_receipt' or v_old.payload->>'receiptId'<>p_receipt_id::text or v_old.payload->>'approvedBy' is distinct from p_admin_id::text or v_old.payload->>'reason'<>trim(p_reason) then raise exception 'Request already used' using errcode='22023';end if;
  return jsonb_build_object('settlement',private.quote_settlement_snapshot(p_unit_id,p_quote_id));
 end if;
 v_state:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);
 if (v_state->>'version')::integer<>p_expected_version then return jsonb_build_object('error','O orçamento mudou. Recarregue os recebimentos.','code','conflict');end if;
 select * into v_receipt from private.quote_receipts where id=p_receipt_id and unit_id=p_unit_id and quote_id=p_quote_id for update;
 if not found or v_receipt.voided_at is not null then return jsonb_build_object('error','Recebimento indisponível ou já estornado.','code','conflict');end if;
 -- Falhas retornam JSON, sem exception, para preservar o contador na transação.
 insert into private.void_pin_attempts(operator_id) values(auth.uid()) on conflict do nothing;
 select * into v_attempt from private.void_pin_attempts where operator_id=auth.uid() for update;
 if v_attempt.window_start<clock_timestamp()-interval '15 minutes' then update private.void_pin_attempts set failed=0,window_start=clock_timestamp() where operator_id=auth.uid();v_attempt.failed:=0;end if;
 select * into v_pin from private.admin_void_pins where admin_id=p_admin_id for update;
 if v_pin.window_start<clock_timestamp()-interval '15 minutes' then update private.admin_void_pins set failed=0,window_start=clock_timestamp() where admin_id=p_admin_id;v_pin.failed:=0;end if;
 if v_attempt.failed>=5 or coalesce(v_pin.failed,0)>=10 then return jsonb_build_object('error','Limite de tentativas atingido. Aguarde 15 minutos.','code','rate_limit');end if;
 select p.display_name into v_admin_name from public.operator_profiles p join auth.users u on u.id=p.user_id where p.user_id=p_admin_id and p.active and p.role='admin' and u.deleted_at is null and coalesce(u.raw_app_meta_data->>'must_change_password','false')<>'true';
 if not found or v_pin.pin_hash is null or p_pin is null or p_pin !~ '^[0-9]{6}$' or extensions.crypt(p_pin,v_pin.pin_hash) is distinct from v_pin.pin_hash then
  update private.void_pin_attempts set failed=failed+1 where operator_id=auth.uid();
  update private.admin_void_pins set failed=failed+1 where admin_id=p_admin_id;
  return jsonb_build_object('error','Contrassenha inválida ou administrador indisponível.','code','invalid_pin');
 end if;
 update private.quote_receipts set voided_at=clock_timestamp(),voided_by=auth.uid(),void_reason=trim(p_reason) where id=p_receipt_id;
 update private.quote_settlements set version=version+1,closed_partial=false,closure_kind=null where unit_id=p_unit_id and quote_id=p_quote_id;
 v_state:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);v_status:=v_state->>'status';
 if v_status='pending' then v_status:='contacted';end if;
 insert into public.quote_recovery(unit_id,quote_id,status) values(p_unit_id,p_quote_id,v_status) on conflict(quote_id,unit_id) do update set status=excluded.status,updated_at=now();
 insert into public.quote_contact_events(unit_id,quote_id,operator_id,action,status) values(p_unit_id,p_quote_id,auth.uid(),'status_updated',v_status);
 insert into private.quote_settlement_audit(id,unit_id,quote_id,operator_id,action,payload) values(p_request_id,p_unit_id,p_quote_id,auth.uid(),'void_receipt',jsonb_build_object('reason',trim(p_reason),'receiptId',p_receipt_id,'approvedBy',p_admin_id,'approvedByName',v_admin_name));
 return jsonb_build_object('settlement',private.quote_settlement_snapshot(p_unit_id,p_quote_id));
end;$$;
create or replace function private.reset_quote_contact(p_unit_id uuid,p_quote_id uuid,p_token text,p_request_id uuid,p_reason text) returns boolean
language plpgsql security definer set search_path='' as $$
declare v_preview jsonb;v_state jsonb;v_events jsonb;v_old private.quote_settlement_audit%rowtype;v_identity text;
begin
 if auth.uid() is distinct from 'bfdcf3a9-331f-4541-a5d5-94026aef5b6c'::uuid or not private.is_admin() or not private.has_unit_access(p_unit_id) then raise exception 'Principal administrator required' using errcode='42501';end if;
 if p_request_id is null or p_token is null or length(trim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'Reason and request required' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||p_quote_id::text,0));
 select * into v_old from private.quote_settlement_audit where id=p_request_id;
 if found then
  if v_old.unit_id<>p_unit_id or v_old.quote_id<>p_quote_id or v_old.operator_id<>auth.uid() or v_old.action<>'reset_contact' or v_old.payload->>'reason'<>trim(p_reason) then raise exception 'Request already used' using errcode='22023';end if;
  return true;
 end if;
 v_preview:=private.quote_reset_preview(p_unit_id,p_quote_id);
 if v_preview->>'token' is distinct from p_token then raise exception 'Contact changed; reload' using errcode='40001';end if;
 select identity_key into v_identity from private.patient_contact_identity(p_unit_id,'quote',p_quote_id::text);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||':'||v_identity,6151106));
 v_state:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);
 select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at,e.id),'[]'::jsonb) into v_events from public.quote_contact_events e where unit_id=p_unit_id and quote_id=p_quote_id;
 insert into private.quote_settlement_audit(id,unit_id,quote_id,operator_id,action,payload)
 values(p_request_id,p_unit_id,p_quote_id,auth.uid(),'reset_contact',jsonb_build_object('reason',trim(p_reason),'previousState',v_state-'history','archivedContacts',v_events));
 update private.quote_receipts set voided_at=clock_timestamp(),voided_by=auth.uid(),void_reason=trim(p_reason) where unit_id=p_unit_id and quote_id=p_quote_id and voided_at is null;
 insert into private.quote_settlements(unit_id,quote_id,original_amount,negotiated_amount,version)
 values(p_unit_id,p_quote_id,(v_state->>'original')::numeric,(v_state->>'original')::numeric,1)
 on conflict(unit_id,quote_id) do update set negotiated_amount=private.quote_settlements.original_amount,closed_partial=false,closure_kind=null,recovery_operator_id=null,version=private.quote_settlements.version+1;
 delete from public.quote_contact_events where unit_id=p_unit_id and quote_id=p_quote_id;
 update public.quote_recovery set status='pending',updated_at=now() where unit_id=p_unit_id and quote_id=p_quote_id;
 delete from public.patient_contact_assignments where unit_id=p_unit_id and identity_key=v_identity and source_key='quote' and record_key=p_quote_id::text;
 return true;
end;$$;
