-- Produção diária pela data do recebimento e pelo autor de cada lançamento.
create index quote_receipts_active_unit_day_idx
 on private.quote_receipts (unit_id, received_on)
 where voided_at is null;

create function private.quote_operator_daily_receipts(p_unit_ids uuid[], p_start date, p_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.is_admin() then
  raise exception 'Access denied' using errcode='42501';
 end if;
 if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
    or p_end<p_start or p_end-p_start>365 or coalesce(cardinality(p_unit_ids),0)=0 then
  raise exception 'Invalid period or units' using errcode='22023';
 end if;
 if exists(select 1 from unnest(p_unit_ids) as u(id) where private.has_unit_access(u.id) is not true) then
  raise exception 'Access denied' using errcode='42501';
 end if;

 return (
  select coalesce(jsonb_agg(jsonb_build_object(
   'day', totals.day, 'operatorId', totals.operator_id,
   'name', coalesce(nullif(btrim(p.display_name),''),'Responsável não identificado'),
   'amount', totals.amount
  ) order by totals.day,totals.operator_id),'[]'::jsonb)
  from (
   select r.received_on as day,r.recorded_by as operator_id,sum(r.amount) as amount
   from private.quote_receipts r
   where r.unit_id=any(p_unit_ids) and r.received_on between p_start and p_end
     and r.voided_at is null
   group by r.received_on,r.recorded_by
  ) totals
  left join public.operator_profiles p on p.user_id=totals.operator_id
 );
end;
$$;

create function public.quote_operator_daily_receipts(p_unit_ids uuid[], p_start date, p_end date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.quote_operator_daily_receipts(p_unit_ids,p_start,p_end);
$$;

revoke all on function private.quote_operator_daily_receipts(uuid[],date,date),
 public.quote_operator_daily_receipts(uuid[],date,date) from public,anon,authenticated;
grant execute on function private.quote_operator_daily_receipts(uuid[],date,date),
 public.quote_operator_daily_receipts(uuid[],date,date) to authenticated;
