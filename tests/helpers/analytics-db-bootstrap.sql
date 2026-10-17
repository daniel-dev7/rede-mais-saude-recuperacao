-- Somente banco de testes efêmero, complementa a estrutura mínima anterior.
alter table public.missed_appointments add column external_id text;
alter table public.missed_appointments add column consultation_price numeric;
alter table public.missed_appointments add column paid_amount numeric;
grant all on public.missed_appointments to service_role;
