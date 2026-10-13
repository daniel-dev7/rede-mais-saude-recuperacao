begin;
-- Não atribui autoria retroativa: o status existente não comprova quem agiu pela plataforma.
create function public.record_appointment_activity(p_appointment_id uuid,p_expected_status text,p_status text,p_action text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_status text;v_unit uuid;v_outcome text;
begin
 if auth.uid() is null or p_action is null or p_action not in ('status_updated','contact_recorded') or p_status is null or p_status not in ('pending','rescheduled','attended','no_response') then raise exception 'Invalid activity' using errcode='22023';end if;
 select status,unit_id into v_status,v_unit from public.missed_appointments where id=p_appointment_id for update;
 if not found or not private.has_unit_access(v_unit) then raise exception 'Access denied' using errcode='42501';end if;
 if v_status is distinct from p_expected_status then return false;end if;
 if p_action='contact_recorded' and p_status is distinct from v_status then raise exception 'Contact cannot change status';end if;
 if p_action='status_updated' and p_status=v_status then return true;end if;
 if p_action='status_updated' then update public.missed_appointments set status=p_status where id=p_appointment_id;end if;
 v_outcome=case when p_action='contact_recorded' then 'contacted' when p_status in ('rescheduled','no_response') then p_status else 'contacted' end;
 insert into public.contact_events(appointment_id,operator_id,outcome,notes)
 values(p_appointment_id,auth.uid(),v_outcome,case when p_action='status_updated' then 'platform_status:'||p_status else 'platform_contact_confirmed' end);
 return true;
end;$$;
revoke all on function public.record_appointment_activity(uuid,text,text,text) from public,anon;
grant execute on function public.record_appointment_activity(uuid,text,text,text) to authenticated;

-- Retorna apenas nomes vinculados a eventos de contato em unidades autorizadas.
create function private.appointment_contact_history(p_appointment_ids uuid[])
returns table(id uuid,appointment_id uuid,outcome text,marker text,created_at timestamptz,operator_name text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_appointment_ids is null or cardinality(p_appointment_ids)>100 then raise exception 'Invalid history batch' using errcode='22023';end if;
 return query select e.id,e.appointment_id,e.outcome,
 case when e.notes in ('platform_status:pending','platform_status:rescheduled','platform_status:attended','platform_status:no_response','platform_contact_confirmed') then e.notes else null end,
 e.created_at,p.display_name::text
 from public.contact_events e join public.missed_appointments a on a.id=e.appointment_id
 left join public.operator_profiles p on p.user_id=e.operator_id
 where e.appointment_id=any(p_appointment_ids) and private.has_unit_access(a.unit_id)
 union all
 select av.id,av.appointment_id,'attendance_confirmed'::text,'system_attendance'::text,av.created_at,null::text
 from public.audit_events av join public.missed_appointments a on a.id=av.appointment_id
 where av.appointment_id=any(p_appointment_ids) and private.has_unit_access(a.unit_id)
 and pg_catalog.starts_with(av.action,'drclick_attendance_confirmed:');
end;$$;
create function public.appointment_contact_history(p_appointment_ids uuid[])
returns table(id uuid,appointment_id uuid,outcome text,marker text,created_at timestamptz,operator_name text)
language sql stable security invoker set search_path='' as $$select * from private.appointment_contact_history(p_appointment_ids);$$;
revoke all on function private.appointment_contact_history(uuid[]),public.appointment_contact_history(uuid[]) from public,anon;
grant execute on function private.appointment_contact_history(uuid[]),public.appointment_contact_history(uuid[]) to authenticated;
create function private.quote_activity_history(p_unit_id uuid,p_quote_ids uuid[])
returns table(id uuid,quote_id uuid,action text,status text,created_at timestamptz,operator_name text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_quote_ids is null or cardinality(p_quote_ids)>100 or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 return query select e.id,e.quote_id,e.action::text,e.status::text,e.created_at,p.display_name::text
 from public.quote_contact_events e left join public.operator_profiles p on p.user_id=e.operator_id
 where e.unit_id=p_unit_id and e.quote_id=any(p_quote_ids);
end;$$;
create function public.quote_activity_history(p_unit_id uuid,p_quote_ids uuid[])
returns table(id uuid,quote_id uuid,action text,status text,created_at timestamptz,operator_name text)
language sql stable security invoker set search_path='' as $$select * from private.quote_activity_history(p_unit_id,p_quote_ids);$$;
revoke all on function private.quote_activity_history(uuid,uuid[]),public.quote_activity_history(uuid,uuid[]) from public,anon;
grant execute on function private.quote_activity_history(uuid,uuid[]),public.quote_activity_history(uuid,uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
