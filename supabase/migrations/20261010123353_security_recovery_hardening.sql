-- Aplicar junto com a atualização do aplicativo: os valores passam a ser consultados por appointment_financials.
begin;

-- Confere os metadados atuais de autenticação no banco para evitar informações desatualizadas no JWT após redefinir a senha.
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
 select exists (
  select 1 from public.operator_profiles p join auth.users u on u.id=p.user_id
  where p.user_id=(select auth.uid()) and p.active and p.role='admin'
   and u.deleted_at is null and coalesce(u.raw_app_meta_data->>'must_change_password','false') <> 'true'
 );
$$;

create or replace function private.has_unit_access(p_unit uuid)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists (
  select 1 from public.operator_profiles p join auth.users u on u.id=p.user_id
  where p.user_id=(select auth.uid()) and p.active and u.deleted_at is null
   and coalesce(u.raw_app_meta_data->>'must_change_password','false') <> 'true'
   and (p.role='admin' or exists (select 1 from public.operator_units ou where ou.user_id=p.user_id and ou.unit_id=p_unit))
 );
$$;
revoke all on function private.is_admin(), private.has_unit_access(uuid) from public, anon;
grant execute on function private.is_admin(), private.has_unit_access(uuid) to authenticated;

-- A RLS não protege TRUNCATE. Remove permissões desnecessárias e libera apenas as operações usadas.
revoke all on public.clinic_units, public.operator_profiles, public.operator_units,
 public.audit_events, public.contact_events, public.missed_appointments from anon, authenticated;
grant select on public.clinic_units, public.operator_profiles, public.operator_units,
 public.audit_events, public.contact_events to authenticated;
grant insert (appointment_id,operator_id,outcome,notes) on public.contact_events to authenticated;
grant select (id,external_id,unit_id,patient_name,patient_phone,specialty,appointment_at,status,
 created_at,updated_at,drclick_patient_id) on public.missed_appointments to authenticated;
grant update (status) on public.missed_appointments to authenticated;

-- A função privada consulta as colunas financeiras que o navegador não pode acessar diretamente.
-- Antes de ler os valores, confirma se o usuário autenticado é administrador.
create or replace function private.appointment_financials(p_ids uuid[])
returns table(id uuid,consultation_price numeric,paid_amount numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
 if not private.is_admin() then
  raise exception 'Administrator access required' using errcode='42501';
 end if;
 if p_ids is null or cardinality(p_ids)>500 then
  raise exception 'Invalid appointment batch' using errcode='22023';
 end if;
 return query select a.id,a.consultation_price,a.paid_amount
  from public.missed_appointments a where a.id=any(p_ids);
end;
$$;
create or replace function public.appointment_financials(p_ids uuid[])
returns table(id uuid,consultation_price numeric,paid_amount numeric)
language sql stable security invoker set search_path = '' as $$
 select * from private.appointment_financials(p_ids);
$$;
revoke all on function private.appointment_financials(uuid[]),public.appointment_financials(uuid[]) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.appointment_financials(uuid[]),public.appointment_financials(uuid[]) to authenticated;

alter table public.contact_events drop constraint contact_events_outcome_check;
alter table public.contact_events add constraint contact_events_outcome_check
 check (outcome in ('whatsapp_opened','whatsapp_open_requested','contacted','no_response','rescheduled','opted_out'));

-- Mantém uma correspondência única mesmo nas novas tentativas do cron e em execuções simultâneas.
create table public.drclick_attendance_confirmations (
 missed_appointment_id uuid primary key references public.missed_appointments(id),
 unit_id uuid not null references public.clinic_units(id),
 attended_external_id text not null check (length(attended_external_id) between 1 and 256),
 attended_at timestamptz not null,
 confirmed_at timestamptz not null default now(),
 unique(unit_id,attended_external_id)
);
alter table public.drclick_attendance_confirmations enable row level security;
revoke all on public.drclick_attendance_confirmations from public,anon,authenticated;
grant all on public.drclick_attendance_confirmations to service_role;
create index missed_appointments_reconciliation_idx
 on public.missed_appointments(unit_id,drclick_patient_id,id) where drclick_patient_id is not null;

create or replace function public.confirm_drclick_attendance(
 p_missed_id uuid,p_unit_id uuid,p_expected_status text,p_attended_external_id text,
 p_patient_id uuid,p_attended_at timestamptz,p_expected_specialty text
)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
 v_miss public.missed_appointments%rowtype;
 v_inserted integer;
begin
 select * into v_miss from public.missed_appointments where id=p_missed_id for update;
 if not found or v_miss.unit_id is distinct from p_unit_id
  or v_miss.status is distinct from p_expected_status or v_miss.status='attended'
  or v_miss.drclick_patient_id is distinct from p_patient_id or p_patient_id is null
  or v_miss.specialty is distinct from p_expected_specialty
  or p_attended_at is null or p_attended_at<=v_miss.appointment_at then
  return false;
 end if;
 insert into public.drclick_attendance_confirmations(missed_appointment_id,unit_id,attended_external_id,attended_at)
 values(p_missed_id,p_unit_id,p_attended_external_id,p_attended_at) on conflict do nothing;
 get diagnostics v_inserted=row_count;
 if v_inserted=0 then return false; end if;
 update public.missed_appointments set status='attended',updated_at=now() where id=p_missed_id;
 insert into public.audit_events(appointment_id,action)
 values(p_missed_id,'drclick_attendance_confirmed:'||p_attended_external_id);
 return true;
end;
$$;
revoke all on function public.confirm_drclick_attendance(uuid,uuid,text,text,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.confirm_drclick_attendance(uuid,uuid,text,text,uuid,timestamptz,text) to service_role;

notify pgrst,'reload schema';
commit;
