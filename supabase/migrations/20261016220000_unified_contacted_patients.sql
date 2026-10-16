-- Revisar e aplicar antes de publicar a aba Contatados. Pode ser reexecutada com a mesma estrutura.
-- Preserva registros existentes; divergência de estrutura interrompe a transação.
begin;
create table if not exists public.cancelled_contact_events (
 id uuid primary key,
 unit_id uuid not null references public.clinic_units(id),external_id text not null,
 patient_id uuid,patient_name text not null check(length(trim(patient_name))>0),
 operator_id uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
-- Uma tabela de outra versão deve ser revisada, nunca apagada ou adaptada às cegas.
do $$begin
 if exists (
  select 1 from (values
   ('id','uuid'::regtype,true),('unit_id','uuid'::regtype,true),
   ('external_id','text'::regtype,true),('patient_id','uuid'::regtype,false),
   ('patient_name','text'::regtype,true),('operator_id','uuid'::regtype,false),
   ('created_at','timestamptz'::regtype,true)
  ) expected(name,type_id,required)
  left join pg_catalog.pg_attribute actual on actual.attrelid='public.cancelled_contact_events'::regclass
   and actual.attname=expected.name and not actual.attisdropped
  where actual.attname is null or actual.atttypid<>expected.type_id or actual.attnotnull<>expected.required
 ) or not exists (
  select 1 from pg_catalog.pg_constraint c join pg_catalog.pg_attribute a
   on a.attrelid=c.conrelid and a.attname='id'
  where c.conrelid='public.cancelled_contact_events'::regclass and c.contype='p' and c.conkey=array[a.attnum]
 ) then
  raise exception 'cancelled_contact_events tem estrutura diferente da esperada. Nenhum contato foi alterado; confira as colunas e a chave primaria antes de continuar.';
 end if;
end;$$;
create index if not exists cancelled_contacts_period on public.cancelled_contact_events(unit_id,created_at desc,id);
create index if not exists appointment_contacts_period on public.contact_events(created_at desc,appointment_id);
create index if not exists quote_contacts_period on public.quote_contact_events(unit_id,created_at desc,quote_id);
alter table public.cancelled_contact_events enable row level security;
revoke all on public.cancelled_contact_events from public,anon,authenticated;
grant select on public.cancelled_contact_events to authenticated;
drop policy if exists cancelled_contacts_read on public.cancelled_contact_events;
create policy cancelled_contacts_read on public.cancelled_contact_events for select to authenticated using(private.has_unit_access(unit_id));
-- Sem INSERT direto: identidade e nome são obtidos do cancelado autorizado no servidor.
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
 select * into v_row from public.imported_cancelled_appointments where unit_id=p_unit_id and external_id=p_external_id for share;
 if not found then raise exception 'Cancelled appointment unavailable' using errcode='P0002';end if;
 if exists(select 1 from public.missed_appointments m where m.unit_id=p_unit_id and m.contact_blocked and
  ((v_row.patient_id is not null and m.drclick_patient_id=v_row.patient_id) or
   (v_row.phone is not null and pg_catalog.regexp_replace(m.patient_phone,'\D','','g') in (v_row.phone,pg_catalog.substr(v_row.phone,3)))))
 then raise exception 'Contact blocked' using errcode='42501';end if;
 insert into public.cancelled_contact_events(id,unit_id,external_id,patient_id,patient_name,operator_id)
 values(p_request_id,p_unit_id,p_external_id,v_row.patient_id,v_row.patient_name,auth.uid());
 return p_request_id;
end;$$;
create or replace function public.record_cancelled_contact(p_unit_id uuid,p_external_id text,p_request_id uuid)
returns uuid language sql security invoker set search_path='' as $$select private.record_cancelled_contact(p_unit_id,p_external_id,p_request_id);$$;
revoke all on function private.record_cancelled_contact(uuid,text,uuid),public.record_cancelled_contact(uuid,text,uuid) from public,anon;
grant execute on function private.record_cancelled_contact(uuid,text,uuid),public.record_cancelled_contact(uuid,text,uuid) to authenticated;

create or replace function private.contacted_patients(p_unit_id uuid,p_start date,p_end date,p_source text,p_search text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 if auth.uid() is null or (p_unit_id is not null and not private.has_unit_access(p_unit_id)) then raise exception 'Access denied' using errcode='42501';end if;
 if p_page is null or p_page<1 or p_page>10000 or p_source is null or p_source not in ('all','missed','cancelled','quote')
 or p_search is null or length(p_search)>200 or (p_start is not null and p_end is not null and p_start>p_end)
 then raise exception 'Invalid filters' using errcode='22023';end if;
 with events as materialized (
  select e.id::text as event_id,'missed'::text as source,a.id::text as record_id,a.unit_id,a.drclick_patient_id as patient_id,
   a.patient_name,e.operator_id,e.created_at,e.outcome::text as outcome
  from public.contact_events e join public.missed_appointments a on a.id=e.appointment_id
  where private.has_unit_access(a.unit_id) and (p_unit_id is null or a.unit_id=p_unit_id)
   and e.operator_id is not null and e.outcome in ('contacted','no_response','rescheduled','opted_out')
   and coalesce(e.notes,'') not in ('platform_status:pending','platform_status:attended')
   and (p_source in ('all','missed'))
   and (p_start is null or e.created_at>=(p_start::timestamp at time zone 'America/Belem'))
   and (p_end is null or e.created_at<((p_end+1)::timestamp at time zone 'America/Belem'))
  union all
  select e.id::text,'quote',e.quote_id::text,e.unit_id,q.patient_id,coalesce(q.patient_name,'Paciente não identificado (orçamento sem dados salvos)'),e.operator_id,e.created_at,e.status::text
  from public.quote_contact_events e left join public.imported_quotes q on q.quote_id=e.quote_id and q.unit_id=e.unit_id
  where private.has_unit_access(e.unit_id) and (p_unit_id is null or e.unit_id=p_unit_id)
   and e.operator_id is not null and e.action='status_updated' and e.status<>'pending' and p_source in ('all','quote')
   and (p_start is null or e.created_at>=(p_start::timestamp at time zone 'America/Belem'))
   and (p_end is null or e.created_at<((p_end+1)::timestamp at time zone 'America/Belem'))
  union all
  select e.id::text,'cancelled',e.external_id,e.unit_id,e.patient_id,e.patient_name,e.operator_id,e.created_at,'contacted'
  from public.cancelled_contact_events e
  where private.has_unit_access(e.unit_id) and (p_unit_id is null or e.unit_id=p_unit_id) and p_source in ('all','cancelled')
   and (p_start is null or e.created_at>=(p_start::timestamp at time zone 'America/Belem'))
   and (p_end is null or e.created_at<((p_end+1)::timestamp at time zone 'America/Belem'))
 ), identified as (
  select e.*,case when patient_id is not null then 'patient:'||patient_id::text else source||':'||record_id end as identity_key
  from events e
 ), ranked as (
  select e.*,row_number() over(partition by e.unit_id,e.identity_key order by e.created_at desc,e.source,e.event_id) as rn
  from identified e
 ), grouped as (
  select pg_catalog.md5(r.unit_id::text||':'||r.identity_key) as id,r.unit_id,u.name as unit_name,
   max(r.patient_name) filter(where rn=1) as patient_name,max(r.created_at) as last_contact_at,
   max(p.display_name) filter(where rn=1) as operator_name,count(*)::integer as contact_count,
   jsonb_agg(distinct r.source) as sources,
   jsonb_agg(jsonb_build_object('source',r.source,'at',r.created_at,'operatorName',p.display_name,'outcome',r.outcome) order by r.created_at desc,r.source,r.event_id) filter(where rn<=10) as history
  from ranked r join public.clinic_units u on u.id=r.unit_id left join public.operator_profiles p on p.user_id=r.operator_id
  group by r.unit_id,r.identity_key,u.name
 ), filtered as (
  select * from grouped g where p_search='' or pg_catalog.strpos(pg_catalog.lower(g.patient_name||' '||g.unit_name),pg_catalog.lower(p_search))>0
 ), selected as (
  select * from filtered order by last_contact_at desc,id limit 20 offset (p_page-1)*20
 )
 select jsonb_build_object('total',(select count(*) from filtered),'page',p_page,'pageSize',20,
  'contacts',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'unitName',s.unit_name,'patientName',s.patient_name,'lastContactAt',s.last_contact_at,'operatorName',s.operator_name,'contactCount',s.contact_count,'sources',s.sources,'history',s.history) order by s.last_contact_at desc,s.id) from selected s),'[]'::jsonb)) into v_result;
 return v_result;
end;$$;
create or replace function public.contacted_patients(p_unit_id uuid,p_start date,p_end date,p_source text,p_search text,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$select private.contacted_patients(p_unit_id,p_start,p_end,p_source,p_search,p_page);$$;
revoke all on function private.contacted_patients(uuid,date,date,text,text,integer),public.contacted_patients(uuid,date,date,text,text,integer) from public,anon;
grant execute on function private.contacted_patients(uuid,date,date,text,text,integer),public.contacted_patients(uuid,date,date,text,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
