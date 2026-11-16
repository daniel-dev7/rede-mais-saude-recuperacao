-- Exclusão operacional com arquivo de auditoria e estorno, sem apagar o orçamento importado.
create function private.quote_reset_preview(p_unit_id uuid,p_quote_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_state jsonb;v_events jsonb;
begin
 if auth.uid() is distinct from 'bfdcf3a9-331f-4541-a5d5-94026aef5b6c'::uuid or not private.is_admin() or not private.has_unit_access(p_unit_id) then raise exception 'Principal administrator required' using errcode='42501';end if;
 v_state:=private.quote_settlement_snapshot(p_unit_id,p_quote_id);
 select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at,e.id),'[]'::jsonb) into v_events from public.quote_contact_events e where unit_id=p_unit_id and quote_id=p_quote_id;
 return jsonb_build_object('received',(v_state->>'received')::numeric,'token',md5(v_state::text||v_events::text),'contacts',jsonb_array_length(v_events));
end;$$;
create function public.quote_reset_preview(p_unit_id uuid,p_quote_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select private.quote_reset_preview(p_unit_id,p_quote_id);$$;

create function private.reset_quote_contact(p_unit_id uuid,p_quote_id uuid,p_token text,p_request_id uuid,p_reason text) returns boolean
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
 on conflict(unit_id,quote_id) do update set negotiated_amount=private.quote_settlements.original_amount,closed_partial=false,recovery_operator_id=null,version=private.quote_settlements.version+1;
 delete from public.quote_contact_events where unit_id=p_unit_id and quote_id=p_quote_id;
 update public.quote_recovery set status='pending',updated_at=now() where unit_id=p_unit_id and quote_id=p_quote_id;
 delete from public.patient_contact_assignments where unit_id=p_unit_id and identity_key=v_identity and source_key='quote' and record_key=p_quote_id::text;
 return true;
end;$$;
create function public.reset_quote_contact(p_unit_id uuid,p_quote_id uuid,p_token text,p_request_id uuid,p_reason text) returns boolean
language sql security invoker set search_path='' as $$select private.reset_quote_contact(p_unit_id,p_quote_id,p_token,p_request_id,p_reason);$$;
revoke all on function private.quote_reset_preview(uuid,uuid),public.quote_reset_preview(uuid,uuid),private.reset_quote_contact(uuid,uuid,text,uuid,text),public.reset_quote_contact(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function private.quote_reset_preview(uuid,uuid),public.quote_reset_preview(uuid,uuid),private.reset_quote_contact(uuid,uuid,text,uuid,text),public.reset_quote_contact(uuid,uuid,text,uuid,text) to authenticated;
