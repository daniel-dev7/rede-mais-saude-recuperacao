begin;

create table public.patient_contact_assignments (
 unit_id uuid not null references public.clinic_units(id),
 identity_key text not null,
 patient_id uuid,
 source_key text not null check(source_key in ('missed','cancelled','quote')),
 record_key text not null,
 operator_id uuid not null references auth.users(id) on delete cascade,
 assigned_at timestamptz not null default now(),
 primary key(unit_id,identity_key),
 check(length(record_key) between 1 and 200),
 check(identity_key=case when patient_id is not null then 'patient:'||patient_id::text else source_key||':'||record_key end)
);
alter table public.patient_contact_assignments enable row level security;
revoke all on public.patient_contact_assignments from public,anon,authenticated;
grant select on public.patient_contact_assignments to authenticated;
create policy patient_contact_assignments_read on public.patient_contact_assignments
 for select to authenticated using(private.has_unit_access(unit_id));

create function private.patient_contact_identity(p_unit_id uuid,p_source_key text,p_record_key text)
returns table(patient_id uuid,identity_key text)
language plpgsql stable security definer set search_path='' as $$
declare v_patient_id uuid;v_phone text;v_blocked boolean;
begin
 if auth.uid() is null or p_unit_id is null or not private.has_unit_access(p_unit_id)
  or p_source_key is null or p_source_key not in ('missed','cancelled','quote') or p_record_key is null
  or length(p_record_key) not between 1 and 200 then
  raise exception 'Contact record unavailable' using errcode='42501';
 end if;
 if p_source_key in ('missed','quote') and p_record_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
  raise exception 'Contact record unavailable' using errcode='P0002';
 end if;
 if p_source_key='missed' then
  select a.drclick_patient_id,a.patient_phone,a.contact_blocked into v_patient_id,v_phone,v_blocked
  from public.missed_appointments a where a.id=p_record_key::uuid and a.unit_id=p_unit_id;
 elsif p_source_key='cancelled' then
  select a.patient_id,a.phone into v_patient_id,v_phone
  from public.imported_cancelled_appointments a where a.external_id=p_record_key and a.unit_id=p_unit_id;
 elsif p_source_key='quote' then
  select a.patient_id,a.phone into v_patient_id,v_phone
  from public.imported_quotes a where a.quote_id=p_record_key::uuid and a.unit_id=p_unit_id;
 end if;
 if not found then raise exception 'Contact record unavailable' using errcode='P0002';end if;
 if coalesce(v_blocked,false) or exists(
  select 1 from public.missed_appointments m
  where m.unit_id=p_unit_id and m.contact_blocked and
   ((v_patient_id is not null and m.drclick_patient_id=v_patient_id) or
    (v_phone is not null and pg_catalog.regexp_replace(m.patient_phone,'\D','','g') in
      (v_phone,pg_catalog.substr(v_phone,3))))
 ) then raise exception 'Contact blocked' using errcode='42501';end if;
 return query select v_patient_id,case when v_patient_id is not null then 'patient:'||v_patient_id::text else p_source_key||':'||p_record_key end;
end;$$;

create function private.claim_patient_contact(p_unit_id uuid,p_source_key text,p_record_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_patient_id uuid;v_identity_key text;v_owner uuid;v_name text;
begin
 select i.patient_id,i.identity_key into v_patient_id,v_identity_key
 from private.patient_contact_identity(p_unit_id,p_source_key,p_record_key) i;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||':'||v_identity_key,6151106));
 select a.operator_id into v_owner from public.patient_contact_assignments a
 where a.unit_id=p_unit_id and a.identity_key=v_identity_key for update;
 if found and v_owner<>auth.uid() and not private.is_admin() then
  raise exception 'Patient assigned to another operator' using errcode='55P03';
 end if;
 insert into public.patient_contact_assignments(unit_id,identity_key,patient_id,source_key,record_key,operator_id)
 values(p_unit_id,v_identity_key,v_patient_id,p_source_key,p_record_key,auth.uid())
 on conflict(unit_id,identity_key) do update set patient_id=excluded.patient_id,source_key=excluded.source_key,
  record_key=excluded.record_key,operator_id=excluded.operator_id,assigned_at=now();
 select p.display_name into v_name from public.operator_profiles p where p.user_id=auth.uid();
 return jsonb_build_object('unitId',p_unit_id,'patientId',v_patient_id,'source',p_source_key,
  'recordId',p_record_key,'operatorId',auth.uid(),'operatorName',v_name);
end;$$;

create function public.claim_patient_contact(p_unit_id uuid,p_source_key text,p_record_key text)
returns jsonb language sql security invoker set search_path='' as $$
 select private.claim_patient_contact(p_unit_id,p_source_key,p_record_key);
$$;

create function private.release_patient_contact(p_unit_id uuid,p_identity_key text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_owner uuid;
begin
 if auth.uid() is null or p_unit_id is null or not private.has_unit_access(p_unit_id)
  or p_identity_key is null or length(p_identity_key) not between 1 and 250 then
  raise exception 'Access denied' using errcode='42501';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||':'||p_identity_key,6151106));
 select a.operator_id into v_owner from public.patient_contact_assignments a
 where a.unit_id=p_unit_id and a.identity_key=p_identity_key for update;
 if not found then return false;end if;
 if v_owner<>auth.uid() and not private.is_admin() then
  raise exception 'Patient assigned to another operator' using errcode='55P03';
 end if;
 delete from public.patient_contact_assignments where unit_id=p_unit_id and identity_key=p_identity_key;
 return true;
end;$$;

create function public.release_patient_contact(p_unit_id uuid,p_identity_key text)
returns boolean language sql security invoker set search_path='' as $$
 select private.release_patient_contact(p_unit_id,p_identity_key);
$$;

create function public.active_patient_contact_assignments(p_unit_id uuid)
returns table(unit_id uuid,identity_key text,patient_id uuid,source_key text,record_key text,operator_id uuid,operator_name text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_unit_id is null or not private.has_unit_access(p_unit_id) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 return query select a.unit_id,a.identity_key,a.patient_id,a.source_key,a.record_key,a.operator_id,p.display_name::text
 from public.patient_contact_assignments a left join public.operator_profiles p on p.user_id=a.operator_id
 where a.unit_id=p_unit_id order by a.assigned_at,a.identity_key;
end;$$;

revoke all on function private.patient_contact_identity(uuid,text,text),
 private.claim_patient_contact(uuid,text,text),public.claim_patient_contact(uuid,text,text),
 private.release_patient_contact(uuid,text),public.release_patient_contact(uuid,text),
 public.active_patient_contact_assignments(uuid) from public,anon;
grant execute on function private.claim_patient_contact(uuid,text,text),
 private.release_patient_contact(uuid,text) to authenticated;
grant execute on function public.claim_patient_contact(uuid,text,text),
 public.release_patient_contact(uuid,text),public.active_patient_contact_assignments(uuid) to authenticated;

create or replace function public.record_appointment_activity(p_appointment_id uuid,p_expected_status text,p_status text,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_status text;v_unit uuid;v_outcome text;
begin
 if auth.uid() is null or p_action is null or p_action not in ('status_updated','contact_recorded') or p_status is null or p_status not in ('pending','rescheduled','attended','no_response') then raise exception 'Invalid activity' using errcode='22023';end if;
 select status,unit_id into v_status,v_unit from public.missed_appointments where id=p_appointment_id for update;
 if not found or not private.has_unit_access(v_unit) then raise exception 'Access denied' using errcode='42501';end if;
 if v_status is distinct from p_expected_status then return false;end if;
 perform private.claim_patient_contact(v_unit,'missed',p_appointment_id::text);
 if p_action='contact_recorded' and p_status is distinct from v_status then raise exception 'Contact cannot change status';end if;
 if p_action='status_updated' and p_status=v_status then return true;end if;
 if p_action='status_updated' then update public.missed_appointments set status=p_status where id=p_appointment_id;end if;
 v_outcome=case when p_action='contact_recorded' then 'contacted' when p_status in ('rescheduled','no_response') then p_status else 'contacted' end;
 insert into public.contact_events(appointment_id,operator_id,outcome,notes)
 values(p_appointment_id,auth.uid(),v_outcome,case when p_action='status_updated' then 'platform_status:'||p_status else 'platform_contact_confirmed' end);
 return true;
end;$$;

create or replace function private.record_cancelled_contact(p_unit_id uuid,p_external_id text,p_request_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_row public.imported_cancelled_appointments%rowtype;v_event public.cancelled_contact_events%rowtype;
begin
 if auth.uid() is null or p_unit_id is null or p_request_id is null or p_external_id is null or length(p_external_id) not between 1 and 200 or not private.has_unit_access(p_unit_id)
 then raise exception 'Access denied' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,16222026));
 select * into v_event from public.cancelled_contact_events where id=p_request_id;
 if found then
  if v_event.operator_id=auth.uid() and v_event.unit_id=p_unit_id and v_event.external_id=p_external_id then return v_event.id;end if;
  raise exception 'Request conflict' using errcode='22023';
 end if;
 perform private.claim_patient_contact(p_unit_id,'cancelled',p_external_id);
 select * into v_row from public.imported_cancelled_appointments where unit_id=p_unit_id and external_id=p_external_id for share;
 if not found then raise exception 'Cancelled appointment unavailable' using errcode='P0002';end if;
 insert into public.cancelled_contact_events(id,unit_id,external_id,patient_id,patient_name,operator_id)
 values(p_request_id,p_unit_id,p_external_id,v_row.patient_id,v_row.patient_name,auth.uid());
 return p_request_id;
end;$$;

create or replace function public.record_quote_contact(p_quote_id uuid,p_unit_id uuid,p_status text,p_expected_status text,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_status text;
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 if p_action is null or p_status is null or p_action not in ('status_updated','whatsapp_open_requested') or p_status not in ('pending','contacted','no_response','recovered','not_recovered') then raise exception 'Invalid contact';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text||p_quote_id::text,0));
 select status into v_status from public.quote_recovery where quote_id=p_quote_id and unit_id=p_unit_id for update;
 if coalesce(v_status,'pending') is distinct from p_expected_status then return false;end if;
 perform private.claim_patient_contact(p_unit_id,'quote',p_quote_id::text);
 if p_action='whatsapp_open_requested' and p_status is distinct from coalesce(v_status,'pending') then raise exception 'Opening WhatsApp does not change status';end if;
 insert into public.quote_recovery(quote_id,unit_id,status) values(p_quote_id,p_unit_id,p_status)
 on conflict(quote_id,unit_id) do update set status=excluded.status,updated_at=now();
 insert into public.quote_contact_events(quote_id,unit_id,operator_id,action,status) values(p_quote_id,p_unit_id,auth.uid(),p_action,p_status);
 return true;
end;$$;

notify pgrst,'reload schema';
commit;
