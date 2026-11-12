create table private.quote_settlements(
 unit_id uuid not null,quote_id uuid not null,original_amount numeric(14,2) not null check(original_amount>=0),
 negotiated_amount numeric(14,2) not null check(negotiated_amount>=0 and negotiated_amount<=original_amount),
 closed_partial boolean not null default false,version integer not null default 0,
 recovery_operator_id uuid references auth.users(id),primary key(unit_id,quote_id),
 foreign key(quote_id,unit_id) references public.imported_quotes(quote_id,unit_id)
);
create table private.quote_receipts(
 id uuid primary key,unit_id uuid not null,quote_id uuid not null,amount numeric(14,2) not null check(amount>0),
 received_on date not null,recorded_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),
 voided_at timestamptz,voided_by uuid references auth.users(id),void_reason text,
 foreign key(unit_id,quote_id) references private.quote_settlements(unit_id,quote_id)
);
create index quote_receipts_quote_idx on private.quote_receipts(unit_id,quote_id);
create table private.quote_settlement_audit(
 id uuid primary key,unit_id uuid not null,quote_id uuid not null,operator_id uuid not null references auth.users(id),
 action text not null,payload jsonb not null,created_at timestamptz not null default clock_timestamp()
);
create index quote_settlement_audit_quote_idx on private.quote_settlement_audit(unit_id,quote_id,created_at desc);
alter table private.quote_settlements enable row level security;
alter table private.quote_receipts enable row level security;
alter table private.quote_settlement_audit enable row level security;
revoke all on private.quote_settlements,private.quote_receipts,private.quote_settlement_audit from public,anon,authenticated;
alter table public.quote_recovery drop constraint quote_recovery_status_check;
alter table public.quote_recovery add constraint quote_recovery_status_check check(status in ('pending','contacted','no_response','recovered','not_recovered','partially_recovered','partial_closed'));
alter table public.quote_contact_events drop constraint quote_contact_events_status_check;
alter table public.quote_contact_events add constraint quote_contact_events_status_check check(status in ('pending','contacted','no_response','recovered','not_recovered','partially_recovered','partial_closed'));

create function private.quote_settlement_snapshot(p_unit_id uuid,p_quote_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_original numeric;v_agreed numeric;v_paid numeric;v_closed boolean;v_version integer;v_status text;v_receipts jsonb;v_audit jsonb;
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 select coalesce(s.original_amount,a.amount),coalesce(s.negotiated_amount,a.amount),coalesce(s.closed_partial,false),coalesce(s.version,0),coalesce(r.status,'pending')
 into v_original,v_agreed,v_closed,v_version,v_status
 from public.imported_quotes q join public.imported_quote_amounts a on a.unit_id=q.unit_id and a.quote_id=q.quote_id
 left join private.quote_settlements s on s.unit_id=q.unit_id and s.quote_id=q.quote_id
 left join public.quote_recovery r on r.unit_id=q.unit_id and r.quote_id=q.quote_id
 where q.unit_id=p_unit_id and q.quote_id=p_quote_id;
 if not found then raise exception 'Quote unavailable' using errcode='22023';end if;
 select coalesce(sum(amount),0) into v_paid from private.quote_receipts where unit_id=p_unit_id and quote_id=p_quote_id and voided_at is null;
 v_status:=case when v_paid>0 and v_paid>=v_agreed then 'recovered' when v_paid>0 and v_closed then 'partial_closed' when v_paid>0 then 'partially_recovered' when v_status in ('recovered','partially_recovered','partial_closed') then 'contacted' else v_status end;
 select coalesce(jsonb_agg(x order by x.created_at desc,x.id desc),'[]') into v_receipts from (
 select e.id,e.amount,e.received_on,e.created_at,p.display_name as operator_name,e.voided_at,e.void_reason
 from private.quote_receipts e left join public.operator_profiles p on p.user_id=e.recorded_by where e.unit_id=p_unit_id and e.quote_id=p_quote_id
 ) x;
 select coalesce(jsonb_agg(x order by x.created_at desc,x.id desc),'[]') into v_audit from (
 select e.id,e.action,e.payload,e.created_at,p.display_name as operator_name from private.quote_settlement_audit e
 left join public.operator_profiles p on p.user_id=e.operator_id where e.unit_id=p_unit_id and e.quote_id=p_quote_id
 ) x;
 return jsonb_build_object('original',v_original,'negotiated',v_agreed,'received',v_paid,'balance',v_agreed-v_paid,'discount',v_original-v_agreed,'closedPartial',v_closed,'version',v_version,'status',v_status,'receipts',v_receipts,'history',v_audit);
end;$$;
create function public.quote_settlement_snapshot(p_unit_id uuid,p_quote_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.quote_settlement_snapshot(p_unit_id,p_quote_id);$$;

create function private.manage_quote_settlement(p_unit_id uuid,p_quote_id uuid,p_expected_version integer,p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_state jsonb;v_original numeric;v_agreed numeric;v_paid numeric;v_amount numeric;v_date date;v_reason text;v_status text;v_old private.quote_settlement_audit%rowtype;v_receipt private.quote_receipts%rowtype;
begin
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
create function public.manage_quote_settlement(p_unit_id uuid,p_quote_id uuid,p_expected_version integer,p_request_id uuid,p_action text,p_payload jsonb) returns jsonb
language sql security invoker set search_path='' as $$select private.manage_quote_settlement(p_unit_id,p_quote_id,p_expected_version,p_request_id,p_action,p_payload);$$;

create function private.quote_settlement_totals(p_unit_id uuid,p_quote_ids uuid[])
returns table(quote_id uuid,received_amount numeric,negotiated_amount numeric,remaining_amount numeric,discount_amount numeric,closed_amount numeric,settlement_status text,operator_id uuid,operator_name text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_quote_ids is null or cardinality(p_quote_ids)>100 or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 return query
 select q.quote_id,paid.amount,
 case when private.is_admin() then coalesce(s.negotiated_amount,a.amount) else null end,
 case when private.is_admin() then case when coalesce(s.closed_partial,false) then 0 else coalesce(s.negotiated_amount,a.amount)-paid.amount end else null end,
 case when private.is_admin() then coalesce(s.original_amount,a.amount)-coalesce(s.negotiated_amount,a.amount) else null end,
 case when private.is_admin() and coalesce(s.closed_partial,false) then coalesce(s.negotiated_amount,a.amount)-paid.amount else 0 end,
 case when paid.amount>0 and paid.amount>=coalesce(s.negotiated_amount,a.amount) then 'recovered' when paid.amount>0 and coalesce(s.closed_partial,false) then 'partial_closed' when paid.amount>0 then 'partially_recovered' when r.status in ('recovered','partially_recovered','partial_closed') then 'contacted' else coalesce(r.status,'pending') end,
 s.recovery_operator_id,p.display_name
 from public.imported_quotes q join public.imported_quote_amounts a on a.unit_id=q.unit_id and a.quote_id=q.quote_id
 left join private.quote_settlements s on s.unit_id=q.unit_id and s.quote_id=q.quote_id
 left join public.quote_recovery r on r.unit_id=q.unit_id and r.quote_id=q.quote_id
 left join public.operator_profiles p on p.user_id=s.recovery_operator_id
 cross join lateral(select coalesce(sum(e.amount),0) as amount from private.quote_receipts e where e.unit_id=q.unit_id and e.quote_id=q.quote_id and e.voided_at is null) paid
 where q.unit_id=p_unit_id and q.quote_id=any(p_quote_ids);
end;$$;
create function public.quote_settlement_totals(p_unit_id uuid,p_quote_ids uuid[])
returns table(quote_id uuid,received_amount numeric,negotiated_amount numeric,remaining_amount numeric,discount_amount numeric,closed_amount numeric,settlement_status text,operator_id uuid,operator_name text)
language sql stable security invoker set search_path='' as $$select * from private.quote_settlement_totals(p_unit_id,p_quote_ids);$$;

create or replace function private.quote_recovery_operator_amounts(p_unit_id uuid,p_quote_ids uuid[])
returns table(operator_id uuid,recovered_count integer,amount numeric)
language sql stable security invoker set search_path='' as $$select t.operator_id,count(*)::integer,sum(t.received_amount) from private.quote_settlement_totals(p_unit_id,p_quote_ids) t where t.received_amount>0 group by t.operator_id;$$;

create function private.guard_quote_receipt_status() returns trigger language plpgsql security invoker set search_path='' as $$
declare v_state jsonb;
begin
 if current_user='authenticated' then
  if tg_op='UPDATE' and new.status=old.status then return new;end if;
  v_state:=private.quote_settlement_snapshot(new.unit_id,new.quote_id);
  if new.status in ('recovered','partially_recovered','partial_closed') or (v_state->>'received')::numeric>0 then
   raise exception 'Use the receipt workflow to change recovery' using errcode='22023';
  end if;
 end if;return new;
end;$$;
create trigger guard_quote_receipt_status before insert or update of status on public.quote_recovery for each row execute function private.guard_quote_receipt_status();
revoke all on function private.guard_quote_receipt_status() from public,anon,authenticated;

revoke all on function private.quote_settlement_snapshot(uuid,uuid),private.manage_quote_settlement(uuid,uuid,integer,uuid,text,jsonb),private.quote_settlement_totals(uuid,uuid[]) from public,anon,authenticated;
grant execute on function private.quote_settlement_snapshot(uuid,uuid),private.manage_quote_settlement(uuid,uuid,integer,uuid,text,jsonb),private.quote_settlement_totals(uuid,uuid[]) to authenticated;
revoke all on function public.quote_settlement_snapshot(uuid,uuid),public.manage_quote_settlement(uuid,uuid,integer,uuid,text,jsonb),public.quote_settlement_totals(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.quote_settlement_snapshot(uuid,uuid),public.manage_quote_settlement(uuid,uuid,integer,uuid,text,jsonb),public.quote_settlement_totals(uuid,uuid[]) to authenticated;
create or replace function public.record_quote_contact(p_quote_id uuid,p_unit_id uuid,p_status text,p_expected_status text,p_action text) returns boolean
language plpgsql set search_path='' as $$
declare v_status text;
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 if p_action is null or p_status is null or p_action not in ('status_updated','whatsapp_open_requested') or p_status not in ('pending','contacted','no_response','recovered','not_recovered','partially_recovered','partial_closed') then raise exception 'Invalid contact' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||p_quote_id::text,0));
 select status into v_status from public.quote_recovery where quote_id=p_quote_id and unit_id=p_unit_id for update;
 if coalesce(v_status,'pending') is distinct from p_expected_status then return false;end if;
 perform private.claim_patient_contact(p_unit_id,'quote',p_quote_id::text);
 if p_action='whatsapp_open_requested' and p_status is distinct from coalesce(v_status,'pending') then raise exception 'Opening WhatsApp does not change status';end if;
 insert into public.quote_recovery(quote_id,unit_id,status) values(p_quote_id,p_unit_id,p_status) on conflict(quote_id,unit_id) do update set status=excluded.status,updated_at=now();
 insert into public.quote_contact_events(quote_id,unit_id,operator_id,action,status) values(p_quote_id,p_unit_id,auth.uid(),p_action,p_status);
 return true;
end;$$;
