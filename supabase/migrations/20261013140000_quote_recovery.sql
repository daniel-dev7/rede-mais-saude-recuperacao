begin;
create table public.quote_recovery (
 quote_id uuid not null, unit_id uuid not null references public.clinic_units(id),
 status text not null default 'pending' check(status in ('pending','contacted','no_response','recovered')),
 updated_at timestamptz not null default now(), primary key(quote_id,unit_id)
);
create table public.quote_contact_events (
 id uuid primary key default gen_random_uuid(),quote_id uuid not null,unit_id uuid not null,
 operator_id uuid not null references auth.users(id),action text not null check(action in ('status_updated','whatsapp_open_requested')),
 status text not null check(status in ('pending','contacted','no_response','recovered')),created_at timestamptz not null default now(),
 foreign key(quote_id,unit_id) references public.quote_recovery(quote_id,unit_id)
);
alter table public.quote_recovery enable row level security;
alter table public.quote_contact_events enable row level security;
revoke all on public.quote_recovery,public.quote_contact_events from public,anon,authenticated;
grant select,insert,update on public.quote_recovery to authenticated;
grant select,insert on public.quote_contact_events to authenticated;
create policy quote_recovery_read on public.quote_recovery for select to authenticated using(private.has_unit_access(unit_id));
create policy quote_recovery_insert on public.quote_recovery for insert to authenticated with check(private.has_unit_access(unit_id));
create policy quote_recovery_update on public.quote_recovery for update to authenticated using(private.has_unit_access(unit_id)) with check(private.has_unit_access(unit_id));
create policy quote_contact_read on public.quote_contact_events for select to authenticated using(private.has_unit_access(unit_id));
create policy quote_contact_insert on public.quote_contact_events for insert to authenticated with check(private.has_unit_access(unit_id) and operator_id=(select auth.uid()));
create or replace function public.record_quote_contact(p_quote_id uuid,p_unit_id uuid,p_status text,p_expected_status text,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_status text;
begin
 if not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 if p_action not in ('status_updated','whatsapp_open_requested') or p_status not in ('pending','contacted','no_response','recovered') then raise exception 'Invalid contact';end if;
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
