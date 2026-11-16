create table private.admin_void_pins(admin_id uuid primary key references auth.users(id) on delete cascade,pin_hash text not null,updated_at timestamptz not null default now(),failed integer not null default 0,window_start timestamptz not null default now());
create table private.void_pin_attempts(operator_id uuid primary key references auth.users(id) on delete cascade,failed integer not null default 0,window_start timestamptz not null default now());
create table private.admin_void_pin_audit(id uuid primary key default gen_random_uuid(),admin_id uuid not null,changed_by uuid not null,created_at timestamptz not null default now());
alter table private.admin_void_pins enable row level security;
alter table private.void_pin_attempts enable row level security;
alter table private.admin_void_pin_audit enable row level security;
revoke all on private.admin_void_pins,private.void_pin_attempts,private.admin_void_pin_audit from public,anon,authenticated;

create function private.set_admin_void_pin(p_admin_id uuid,p_pin text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not private.is_admin() or (auth.uid() is distinct from p_admin_id and auth.uid() is distinct from 'bfdcf3a9-331f-4541-a5d5-94026aef5b6c'::uuid) then raise exception 'Access denied' using errcode='42501';end if;
 if p_pin is null or p_pin !~ '^[0-9]{6}$' then raise exception 'Six digits required' using errcode='22023';end if;
 if not exists(select 1 from public.operator_profiles p join auth.users u on u.id=p.user_id where p.user_id=p_admin_id and p.active and p.role='admin' and u.deleted_at is null and coalesce(u.raw_app_meta_data->>'must_change_password','false')<>'true') then raise exception 'Active administrator required' using errcode='42501';end if;
 insert into private.admin_void_pins(admin_id,pin_hash) values(p_admin_id,extensions.crypt(p_pin,extensions.gen_salt('bf',10)))
 on conflict(admin_id) do update set pin_hash=excluded.pin_hash,updated_at=clock_timestamp(),failed=0,window_start=clock_timestamp();
 insert into private.admin_void_pin_audit(admin_id,changed_by) values(p_admin_id,auth.uid());return true;
end;$$;
create function public.set_admin_void_pin(p_admin_id uuid,p_pin text) returns boolean language sql security invoker set search_path='' as $$select private.set_admin_void_pin(p_admin_id,p_pin);$$;

create function private.void_authorizers(p_unit_id uuid) returns table(id uuid,name text) language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 return query select p.user_id,p.display_name from public.operator_profiles p join auth.users u on u.id=p.user_id join private.admin_void_pins v on v.admin_id=p.user_id where p.active and p.role='admin' and u.deleted_at is null and coalesce(u.raw_app_meta_data->>'must_change_password','false')<>'true' order by p.display_name,p.user_id;
end;$$;
create function public.void_authorizers(p_unit_id uuid) returns table(id uuid,name text) language sql stable security invoker set search_path='' as $$select * from private.void_authorizers(p_unit_id);$$;

create function private.void_quote_receipt_with_pin(p_unit_id uuid,p_quote_id uuid,p_receipt_id uuid,p_expected_version integer,p_request_id uuid,p_reason text,p_admin_id uuid,p_pin text) returns jsonb language plpgsql security definer set search_path='' as $$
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
 update private.quote_settlements set version=version+1,closed_partial=case when (v_state->>'received')::numeric-v_receipt.amount=0 then false else closed_partial end where unit_id=p_unit_id and quote_id=p_quote_id;
 v_state:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);v_status:=v_state->>'status';
 if v_status='pending' then v_status:='contacted';end if;
 insert into public.quote_recovery(unit_id,quote_id,status) values(p_unit_id,p_quote_id,v_status) on conflict(quote_id,unit_id) do update set status=excluded.status,updated_at=now();
 insert into public.quote_contact_events(unit_id,quote_id,operator_id,action,status) values(p_unit_id,p_quote_id,auth.uid(),'status_updated',v_status);
 insert into private.quote_settlement_audit(id,unit_id,quote_id,operator_id,action,payload) values(p_request_id,p_unit_id,p_quote_id,auth.uid(),'void_receipt',jsonb_build_object('reason',trim(p_reason),'receiptId',p_receipt_id,'approvedBy',p_admin_id,'approvedByName',v_admin_name));
 return jsonb_build_object('settlement',private.quote_settlement_snapshot(p_unit_id,p_quote_id));
end;$$;
create function public.void_quote_receipt_with_pin(p_unit_id uuid,p_quote_id uuid,p_receipt_id uuid,p_expected_version integer,p_request_id uuid,p_reason text,p_admin_id uuid,p_pin text) returns jsonb language sql security invoker set search_path='' as $$select private.void_quote_receipt_with_pin(p_unit_id,p_quote_id,p_receipt_id,p_expected_version,p_request_id,p_reason,p_admin_id,p_pin);$$;
revoke all on function private.set_admin_void_pin(uuid,text),public.set_admin_void_pin(uuid,text),private.void_authorizers(uuid),public.void_authorizers(uuid),private.void_quote_receipt_with_pin(uuid,uuid,uuid,integer,uuid,text,uuid,text),public.void_quote_receipt_with_pin(uuid,uuid,uuid,integer,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function private.set_admin_void_pin(uuid,text),public.set_admin_void_pin(uuid,text),private.void_authorizers(uuid),public.void_authorizers(uuid),private.void_quote_receipt_with_pin(uuid,uuid,uuid,integer,uuid,text,uuid,text),public.void_quote_receipt_with_pin(uuid,uuid,uuid,integer,uuid,text,uuid,text) to authenticated;

-- O endpoint antigo não pode contornar a autorização por contrassenha.
create or replace function private.manage_quote_settlement(p_unit_id uuid,p_quote_id uuid,p_expected_version integer,p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_state jsonb;v_original numeric;v_agreed numeric;v_paid numeric;v_amount numeric;v_date date;v_reason text;v_status text;v_old private.quote_settlement_audit%rowtype;v_receipt private.quote_receipts%rowtype;
begin
 if p_action='void_receipt' then raise exception 'Administrator PIN required' using errcode='42501';end if;
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 if p_request_id is null or p_expected_version is null or p_expected_version<0 or p_action is null or p_action not in ('negotiate','receive','close_partial','reopen','void_receipt') or p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Invalid operation' using errcode='22023';end if;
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
 if p_action='negotiate' then
  if (v_state->>'closedPartial')::boolean then raise exception 'Reopen before renegotiating' using errcode='22023';end if;
  v_amount:=(p_payload->>'amount')::numeric;
  if v_amount is null or v_amount<0 or v_amount>v_original or v_amount<v_paid or v_amount<>round(v_amount,2) or length(v_reason)<3 then raise exception 'Invalid negotiated amount or reason' using errcode='22023';end if;
  update private.quote_settlements set negotiated_amount=v_amount where unit_id=p_unit_id and quote_id=p_quote_id;
 elsif p_action='receive' then
  if (v_state->>'closedPartial')::boolean then raise exception 'Reopen before receiving' using errcode='22023';end if;
  v_amount:=(p_payload->>'amount')::numeric;v_date:=(p_payload->>'receivedOn')::date;
  if v_amount is null or v_amount<=0 or v_amount<>round(v_amount,2) or v_paid+v_amount>v_agreed or v_date is null or v_date>(now() at time zone 'America/Belem')::date then raise exception 'Invalid receipt amount or date' using errcode='22023';end if;
  insert into private.quote_receipts(id,unit_id,quote_id,amount,received_on,recorded_by) values(p_request_id,p_unit_id,p_quote_id,v_amount,v_date,auth.uid());
  update private.quote_settlements set recovery_operator_id=coalesce(recovery_operator_id,auth.uid()) where unit_id=p_unit_id and quote_id=p_quote_id;
 elsif p_action='close_partial' then
  if v_paid<=0 or v_paid>=v_agreed or length(v_reason)<3 then raise exception 'A partial receipt and reason are required' using errcode='22023';end if;
  update private.quote_settlements set closed_partial=true where unit_id=p_unit_id and quote_id=p_quote_id;
 elsif p_action='reopen' then
  if length(v_reason)<3 then raise exception 'Reason required' using errcode='22023';end if;
  update private.quote_settlements set closed_partial=false where unit_id=p_unit_id and quote_id=p_quote_id;
 elsif p_action='void_receipt' then
  select * into v_receipt from private.quote_receipts where id=(p_payload->>'receiptId')::uuid and unit_id=p_unit_id and quote_id=p_quote_id for update;
  if not found or v_receipt.voided_at is not null or length(v_reason)<3 then raise exception 'Invalid receipt or reason' using errcode='22023';end if;
  if v_receipt.recorded_by<>auth.uid() and not private.is_admin() then raise exception 'Access denied' using errcode='42501';end if;
  update private.quote_receipts set voided_at=clock_timestamp(),voided_by=auth.uid(),void_reason=v_reason where id=v_receipt.id;
  if v_paid-v_receipt.amount=0 then update private.quote_settlements set closed_partial=false where unit_id=p_unit_id and quote_id=p_quote_id;end if;
 end if;
 update private.quote_settlements set version=version+1 where unit_id=p_unit_id and quote_id=p_quote_id;
 v_state:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);v_status:=v_state->>'status';
 if v_status='pending' then v_status:='contacted';end if;
 insert into public.quote_recovery(quote_id,unit_id,status) values(p_quote_id,p_unit_id,v_status) on conflict(quote_id,unit_id) do update set status=excluded.status,updated_at=now();
 insert into public.quote_contact_events(quote_id,unit_id,operator_id,action,status) values(p_quote_id,p_unit_id,auth.uid(),'status_updated',v_status);
 insert into private.quote_settlement_audit(id,unit_id,quote_id,operator_id,action,payload) values(p_request_id,p_unit_id,p_quote_id,auth.uid(),p_action,p_payload);
 return private.quote_settlement_snapshot(p_unit_id,p_quote_id);
end;$$;
