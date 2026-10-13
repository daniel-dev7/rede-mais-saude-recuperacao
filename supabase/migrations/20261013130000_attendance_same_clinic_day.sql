-- Compara os dias no fuso da clínica, permitindo um horário anterior no mesmo dia.
begin;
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
  or p_attended_at is null or (p_attended_at at time zone 'America/Belem')::date < (v_miss.appointment_at at time zone 'America/Belem')::date then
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
