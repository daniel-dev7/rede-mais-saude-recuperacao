-- Para revisão e aplicação antes de ativar a leitura persistente/cron em produção.
begin;
create table public.imported_cancelled_appointments (
 external_id text not null check(length(external_id) between 1 and 200),
 unit_id uuid not null references public.clinic_units(id),
 patient_id uuid, patient_name text not null check(length(trim(patient_name))>0),
 phone text, specialty text not null check(length(trim(specialty))>0),
 appointment_at timestamptz not null, imported_at timestamptz not null default now(),
 primary key(unit_id,external_id)
);
create index imported_cancelled_period on public.imported_cancelled_appointments(unit_id,appointment_at,external_id);
create table public.cancelled_import_runs (
 unit_id uuid primary key references public.clinic_units(id),
 start_date date not null,end_date date not null,started_at timestamptz not null,
 last_synced_at timestamptz not null,received integer not null,eligible integer not null,removed integer not null,
 check(end_date>=start_date),check(received>=0 and eligible>=0 and removed>=0)
);
alter table public.imported_cancelled_appointments enable row level security;
alter table public.cancelled_import_runs enable row level security;
revoke all on public.imported_cancelled_appointments,public.cancelled_import_runs from public,anon,authenticated;
grant select on public.imported_cancelled_appointments,public.cancelled_import_runs to authenticated;
grant all on public.imported_cancelled_appointments,public.cancelled_import_runs to service_role;
create policy imported_cancelled_read on public.imported_cancelled_appointments for select to authenticated using(private.has_unit_access(unit_id));
create policy cancelled_runs_read on public.cancelled_import_runs for select to authenticated using(private.has_unit_access(unit_id));

create function public.save_imported_cancelled(p_unit_id uuid,p_start date,p_end date,p_started_at timestamptz,p_seen_ids text[],p_rows jsonb,p_received integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_removed integer;v_processed integer;
begin
 if p_unit_id is null or p_start is null or p_end is null or p_started_at is null
  or p_end<p_start or p_end-p_start>14 or p_end>=(current_timestamp at time zone 'America/Belem')::date
  or p_seen_ids is null or cardinality(p_seen_ids)>10000 or array_position(p_seen_ids,null) is not null
  or p_received is null or p_received<cardinality(p_seen_ids) or p_received>10000
  or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Invalid cancelled import';end if;
 if jsonb_array_length(p_rows)>10000 then raise exception 'Cancelled import too large';end if;
 if exists(select 1 from unnest(p_seen_ids) id where length(id) not between 1 and 200)
  or exists(select 1 from jsonb_to_recordset(p_rows) as r(external_id text,patient_name text,specialty text,appointment_at timestamptz)
   where r.external_id is null or not(r.external_id=any(p_seen_ids)) or r.patient_name is null or length(trim(r.patient_name))=0
    or r.specialty is null or length(trim(r.specialty))=0 or r.appointment_at is null
    or r.appointment_at<(p_start::timestamp at time zone 'America/Belem')
    or r.appointment_at>=((p_end+1)::timestamp at time zone 'America/Belem'))
  or (select count(distinct r.external_id) from jsonb_to_recordset(p_rows) as r(external_id text))<>jsonb_array_length(p_rows)
 then raise exception 'Invalid cancelled rows';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_unit_id::text,7162026));
 if exists(select 1 from public.cancelled_import_runs where unit_id=p_unit_id and started_at>p_started_at)
 then raise exception 'Stale cancelled import';end if;
 -- Remove apenas IDs explicitamente retornados que agora não passam nos filtros.
 -- Ausência na resposta não comprova exclusão/status novo; nunca apaga por ausência.
 delete from public.imported_cancelled_appointments a where a.unit_id=p_unit_id and a.external_id=any(p_seen_ids)
  and not exists(select 1 from jsonb_to_recordset(p_rows) as r(external_id text) where r.external_id=a.external_id);
 get diagnostics v_removed=row_count;
 insert into public.imported_cancelled_appointments(external_id,unit_id,patient_id,patient_name,phone,specialty,appointment_at)
 select r.external_id,p_unit_id,r.patient_id,r.patient_name,r.phone,r.specialty,r.appointment_at
 from jsonb_to_recordset(p_rows) as r(external_id text,patient_id uuid,patient_name text,phone text,specialty text,appointment_at timestamptz)
 on conflict(unit_id,external_id) do update set patient_id=excluded.patient_id,patient_name=excluded.patient_name,
  phone=excluded.phone,specialty=excluded.specialty,appointment_at=excluded.appointment_at,imported_at=now();
 get diagnostics v_processed=row_count;
 insert into public.cancelled_import_runs(unit_id,start_date,end_date,started_at,last_synced_at,received,eligible,removed)
 values(p_unit_id,p_start,p_end,p_started_at,now(),p_received,v_processed,v_removed)
 on conflict(unit_id) do update set start_date=excluded.start_date,end_date=excluded.end_date,started_at=excluded.started_at,
  last_synced_at=excluded.last_synced_at,received=excluded.received,eligible=excluded.eligible,removed=excluded.removed;
 insert into public.audit_events(action) values('cancelled_daily_import:unit='||p_unit_id::text||':processed='||v_processed::text||':removed='||v_removed::text);
 return jsonb_build_object('processed',v_processed,'removed',v_removed);
end;$$;
revoke all on function public.save_imported_cancelled(uuid,date,date,timestamptz,text[],jsonb,integer) from public,anon,authenticated;
grant execute on function public.save_imported_cancelled(uuid,date,date,timestamptz,text[],jsonb,integer) to service_role;
notify pgrst,'reload schema';
commit;
