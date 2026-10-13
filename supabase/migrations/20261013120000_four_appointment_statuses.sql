-- Apply before deploying the UI, which reads contact_blocked.
begin;

-- Keep refusal of contact independent of appointment progress.
alter table public.missed_appointments
 add column contact_blocked boolean not null default false;
grant select (contact_blocked) on public.missed_appointments to authenticated;

update public.missed_appointments a set contact_blocked=true
 where a.status='opted_out' or exists (
  select 1 from public.contact_events e
  where e.appointment_id=a.id and e.outcome='opted_out'
 );

-- Preserve the former status in the audit trail before conversion.
insert into public.audit_events(appointment_id,action)
 select id,'appointment_status_migration:from='||status::text||':to=pending'
 from public.missed_appointments where status in ('contacted','opted_out');

update public.missed_appointments set status='pending',updated_at=now()
 where status in ('contacted','opted_out');

alter table public.missed_appointments
 add constraint missed_appointments_four_statuses_check
 check (status in ('pending','rescheduled','attended','no_response'));

-- Contact events retain their historical outcomes; they are not appointment statuses.
notify pgrst,'reload schema';
commit;
