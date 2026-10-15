-- Migração para revisão; não aplicada automaticamente.
begin;
create table public.imported_quotes (
 quote_id uuid not null, unit_id uuid not null references public.clinic_units(id),
 code text not null, patient_id uuid, patient_name text not null, phone text,
 created_at timestamptz not null, item_count integer,
 imported_at timestamptz not null default now(), primary key(quote_id,unit_id)
);
create index imported_quotes_period on public.imported_quotes(unit_id,created_at,quote_id);
create table public.imported_quote_amounts (
 quote_id uuid not null,unit_id uuid not null,amount numeric(14,2) not null check(amount>=300),
 primary key(quote_id,unit_id),foreign key(quote_id,unit_id) references public.imported_quotes(quote_id,unit_id)
);
alter table public.imported_quotes enable row level security;
alter table public.imported_quote_amounts enable row level security;
revoke all on public.imported_quotes,public.imported_quote_amounts from public,anon,authenticated;
grant select on public.imported_quotes,public.imported_quote_amounts to authenticated;
grant all on public.imported_quotes,public.imported_quote_amounts to service_role;
create policy imported_quotes_read on public.imported_quotes for select to authenticated using(private.has_unit_access(unit_id));
create policy imported_quote_amounts_read on public.imported_quote_amounts for select to authenticated using(private.is_admin() and private.has_unit_access(unit_id));

-- Uma chamada grava toda a seleção numa transação; nunca altera contato/histórico.
create function public.save_imported_quotes(p_rows jsonb,p_operator_id uuid)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_count integer;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>60000 then raise exception 'Invalid import';end if;
 -- Serializa importações concorrentes para impedir sobrescritas intercaladas.
 perform pg_catalog.pg_advisory_xact_lock(701523016);
 insert into public.imported_quotes(quote_id,unit_id,code,patient_id,patient_name,phone,created_at,item_count)
 select quote_id,unit_id,code,patient_id,patient_name,phone,created_at,item_count
 from jsonb_to_recordset(p_rows) as r(quote_id uuid,unit_id uuid,code text,patient_id uuid,patient_name text,phone text,created_at timestamptz,item_count integer)
 on conflict(quote_id,unit_id) do update set code=excluded.code,patient_id=excluded.patient_id,patient_name=excluded.patient_name,phone=excluded.phone,created_at=excluded.created_at,item_count=excluded.item_count,imported_at=now();
 get diagnostics v_count=row_count;
 insert into public.imported_quote_amounts(quote_id,unit_id,amount)
 select quote_id,unit_id,amount from jsonb_to_recordset(p_rows) as r(quote_id uuid,unit_id uuid,amount numeric)
 on conflict(quote_id,unit_id) do update set amount=excluded.amount;
 insert into public.audit_events(operator_id,action) values(p_operator_id,'quote_import:processed='||v_count::text);
 return v_count;
end;$$;
revoke all on function public.save_imported_quotes(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_imported_quotes(jsonb,uuid) to service_role;
notify pgrst,'reload schema';
commit;
