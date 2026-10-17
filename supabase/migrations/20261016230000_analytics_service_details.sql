-- Aplicar antes da versão de análises. Aditiva e reexecutável; não preenche valores históricos por suposição.
begin;
alter table public.missed_appointments add column if not exists category_name text;
alter table public.missed_appointments add column if not exists item_name text;
grant select(category_name,item_name) on public.missed_appointments to authenticated;
alter table public.imported_cancelled_appointments add column if not exists category_name text;
create table if not exists public.cancelled_appointment_amounts (
 unit_id uuid not null,external_id text not null,amount numeric(14,2) not null check(amount>0),
 primary key(unit_id,external_id),
 foreign key(unit_id,external_id) references public.imported_cancelled_appointments(unit_id,external_id) on delete cascade
);
do $$begin
 if exists(select 1 from (values
  ('public.missed_appointments'::regclass,'category_name','text'::regtype),
  ('public.missed_appointments'::regclass,'item_name','text'::regtype),
  ('public.imported_cancelled_appointments'::regclass,'category_name','text'::regtype),
  ('public.cancelled_appointment_amounts'::regclass,'unit_id','uuid'::regtype),
  ('public.cancelled_appointment_amounts'::regclass,'external_id','text'::regtype),
  ('public.cancelled_appointment_amounts'::regclass,'amount','numeric'::regtype)
 ) expected(rel,name,type_id) left join pg_catalog.pg_attribute a on a.attrelid=expected.rel and a.attname=expected.name and not a.attisdropped where a.attname is null or a.atttypid<>expected.type_id)
 or not exists(select 1 from pg_catalog.pg_constraint where conrelid='public.cancelled_appointment_amounts'::regclass and contype='f' and confrelid='public.imported_cancelled_appointments'::regclass and confdeltype='c')
 then raise exception 'Estrutura de analises diferente da esperada. Nenhum dado foi alterado; revise as colunas e a referencia dos precos de cancelados.';end if;
end;$$;
alter table public.cancelled_appointment_amounts enable row level security;
revoke all on public.cancelled_appointment_amounts from public,anon,authenticated;
grant select on public.cancelled_appointment_amounts to authenticated;
grant all on public.cancelled_appointment_amounts to service_role;
drop policy if exists cancelled_amounts_admin_read on public.cancelled_appointment_amounts;
create policy cancelled_amounts_admin_read on public.cancelled_appointment_amounts for select to authenticated using(private.is_admin() and private.has_unit_access(unit_id));
create or replace function public.save_missed_service_details(p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_count integer;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>100 then raise exception 'Invalid service batch';end if;
 if exists(select 1 from jsonb_to_recordset(p_rows) r(external_id text,unit_id uuid) where external_id is null or unit_id is null)
 or (select count(distinct (external_id,unit_id)) from jsonb_to_recordset(p_rows) r(external_id text,unit_id uuid))<>jsonb_array_length(p_rows) then raise exception 'Invalid services';end if;
 update public.missed_appointments a set category_name=coalesce(nullif(trim(r.category_name),''),a.category_name),item_name=coalesce(nullif(trim(r.item_name),''),a.item_name)
 from jsonb_to_recordset(p_rows) r(external_id text,unit_id uuid,category_name text,item_name text)
 where a.external_id=r.external_id and a.unit_id=r.unit_id;
 get diagnostics v_count=row_count;return v_count;
end;$$;
revoke all on function public.save_missed_service_details(jsonb) from public,anon,authenticated;
grant execute on function public.save_missed_service_details(jsonb) to service_role;
create or replace function public.save_imported_cancelled(p_unit_id uuid,p_start date,p_end date,p_started_at timestamptz,p_seen_ids text[],p_rows jsonb,p_received integer)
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
  or exists(select 1 from jsonb_to_recordset(p_rows) as r(external_id text,patient_name text,specialty text,appointment_at timestamptz,amount numeric)
   where (r.amount is not null and (r.amount<=0 or r.amount>999999999999.99 or r.amount::text in ('NaN','Infinity','-Infinity'))) or r.external_id is null or not(r.external_id=any(p_seen_ids)) or r.patient_name is null or length(trim(r.patient_name))=0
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
 insert into public.imported_cancelled_appointments(external_id,unit_id,patient_id,patient_name,phone,specialty,category_name,appointment_at)
 select r.external_id,p_unit_id,r.patient_id,r.patient_name,r.phone,r.specialty,r.category_name,r.appointment_at
 from jsonb_to_recordset(p_rows) as r(external_id text,patient_id uuid,patient_name text,phone text,specialty text,category_name text,appointment_at timestamptz)
 on conflict(unit_id,external_id) do update set patient_id=excluded.patient_id,patient_name=excluded.patient_name,
  phone=excluded.phone,specialty=excluded.specialty,category_name=coalesce(excluded.category_name,public.imported_cancelled_appointments.category_name),appointment_at=excluded.appointment_at,imported_at=now();
 get diagnostics v_processed=row_count;
 -- Chamadas antigas sem preço mantêm cobertura desconhecida, sem inventar valor zero.
 delete from public.cancelled_appointment_amounts a where a.unit_id=p_unit_id and a.external_id=any(p_seen_ids);
 insert into public.cancelled_appointment_amounts(unit_id,external_id,amount)
 select p_unit_id,r.external_id,r.amount from jsonb_to_recordset(p_rows) as r(external_id text,amount numeric) where r.amount is not null;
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
