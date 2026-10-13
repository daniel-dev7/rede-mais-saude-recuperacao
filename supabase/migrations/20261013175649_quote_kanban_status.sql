begin;
alter table public.quote_recovery drop constraint quote_recovery_status_check;
alter table public.quote_recovery add constraint quote_recovery_status_check check(status in ('pending','contacted','no_response','recovered','not_recovered'));
alter table public.quote_contact_events drop constraint quote_contact_events_status_check;
alter table public.quote_contact_events add constraint quote_contact_events_status_check check(status in ('pending','contacted','no_response','recovered','not_recovered'));
create or replace function public.record_quote_contact(p_quote_id uuid,p_unit_id uuid,p_status text,p_expected_status text,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_status text;
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 if p_action is null or p_status is null or p_action not in ('status_updated','whatsapp_open_requested') or p_status not in ('pending','contacted','no_response','recovered','not_recovered') then raise exception 'Invalid contact';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||p_quote_id::text,0));
 select status into v_status from public.quote_recovery where quote_id=p_quote_id and unit_id=p_unit_id for update;
 if coalesce(v_status,'pending') is distinct from p_expected_status then return false;end if;
 if p_action='whatsapp_open_requested' and p_status is distinct from coalesce(v_status,'pending') then raise exception 'Opening WhatsApp does not change status';end if;
 insert into public.quote_recovery(quote_id,unit_id,status) values(p_quote_id,p_unit_id,p_status)
 on conflict(quote_id,unit_id) do update set status=excluded.status,updated_at=now();
 insert into public.quote_contact_events(quote_id,unit_id,operator_id,action,status) values(p_quote_id,p_unit_id,auth.uid(),p_action,p_status);
 return true;
end;$$;
revoke all on function public.record_quote_contact(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.record_quote_contact(uuid,uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
