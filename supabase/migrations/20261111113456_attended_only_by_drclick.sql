-- Reconstrucao da migracao ja aplicada no Supabase de producao.
-- Versao registrada em supabase_migrations.schema_migrations: 20261111113456
-- Nome registrado: attended_only_by_drclick
-- Mantem o historico do repositorio alinhado ao banco; nao reaplicar manualmente.

create or replace function private.guard_attended_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
     and new.status is distinct from old.status
     and (new.status = 'attended' or old.status = 'attended')
     and current_user in ('authenticated', 'anon') then
    raise exception 'O status Compareceu é definido somente pela conciliação com o DrClick'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_attended_status on public.missed_appointments;

create trigger guard_attended_status
before update of status on public.missed_appointments
for each row
execute function private.guard_attended_status();

create or replace function public.record_appointment_activity(
  p_appointment_id uuid,
  p_expected_status text,
  p_status text,
  p_action text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_unit uuid;
  v_outcome text;
begin
  if auth.uid() is null
     or p_action is null
     or p_action not in ('status_updated', 'contact_recorded')
     or p_status is null
     or p_status not in ('pending', 'rescheduled', 'attended', 'no_response')
     or (p_status = 'attended' and p_action is distinct from 'contact_recorded') then
    raise exception 'Invalid activity' using errcode = '22023';
  end if;

  select status, unit_id
    into v_status, v_unit
    from public.missed_appointments
   where id = p_appointment_id
   for update;

  if not found or not private.has_unit_access(v_unit) then
    raise exception 'Access denied' using errcode = '42501';
  end if;

  if v_status is distinct from p_expected_status then
    return false;
  end if;

  perform private.claim_patient_contact(v_unit, 'missed', p_appointment_id::text);

  if p_action = 'contact_recorded' and p_status is distinct from v_status then
    raise exception 'Contact cannot change status';
  end if;

  if p_action = 'status_updated' and p_status = v_status then
    return true;
  end if;

  if p_action = 'status_updated' then
    update public.missed_appointments
       set status = p_status
     where id = p_appointment_id;
  end if;

  v_outcome = case
    when p_action = 'contact_recorded' then 'contacted'
    when p_status in ('rescheduled', 'no_response') then p_status
    else 'contacted'
  end;

  insert into public.contact_events(appointment_id, operator_id, outcome, notes)
  values (
    p_appointment_id,
    auth.uid(),
    v_outcome,
    case
      when p_action = 'status_updated' then 'platform_status:' || p_status
      else 'platform_contact_confirmed'
    end
  );

  return true;
end;
$$;
