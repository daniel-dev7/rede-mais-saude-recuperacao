-- Estrutura mínima de teste isolado. NUNCA aplicar este arquivo no Supabase real.
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create schema private;
create table auth.users(id uuid primary key,aud text,role text,raw_app_meta_data jsonb);
create table public.clinic_units(id uuid primary key,name text unique not null);
create table public.operator_profiles(user_id uuid primary key,display_name text,role text,active boolean);
create table public.operator_units(user_id uuid,unit_id uuid);
create table public.audit_events(id bigint generated always as identity primary key,action text not null);
create function private.has_unit_access(target uuid) returns boolean language sql security definer set search_path='' as $$
 select exists(select 1 from public.operator_profiles p where p.user_id=(current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid and p.active and (p.role='admin' or exists(select 1 from public.operator_units u where u.user_id=p.user_id and u.unit_id=target)))
$$;
grant usage on schema private to authenticated;
grant all on public.audit_events to service_role;
grant all on sequence public.audit_events_id_seq to service_role;
