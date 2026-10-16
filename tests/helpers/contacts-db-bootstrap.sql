-- Complemento mínimo local e fictício. NUNCA aplicar em produção.
alter table auth.users add column deleted_at timestamptz;
create function auth.uid() returns uuid language sql stable as $$select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid$$;
grant usage on schema auth to authenticated;
create or replace function private.has_unit_access(target uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.operator_profiles p join auth.users u on u.id=p.user_id
 where p.user_id=(select auth.uid()) and p.active and u.deleted_at is null
 and coalesce(u.raw_app_meta_data->>'must_change_password','false')<>'true'
 and (p.role='admin' or exists(select 1 from public.operator_units ou where ou.user_id=p.user_id and ou.unit_id=target)));
$$;
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.operator_profiles p where p.user_id=auth.uid() and p.active and p.role='admin')$$;
create table public.missed_appointments(id uuid primary key,unit_id uuid references public.clinic_units(id),drclick_patient_id uuid,patient_name text,patient_phone text,contact_blocked boolean default false,status text,appointment_at timestamptz);
create table public.contact_events(id uuid primary key default gen_random_uuid(),appointment_id uuid references public.missed_appointments(id),operator_id uuid references auth.users(id),outcome text,notes text,created_at timestamptz default now());
grant select on public.clinic_units,public.operator_profiles,public.operator_units to authenticated;
