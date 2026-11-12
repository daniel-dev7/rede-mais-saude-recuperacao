-- Exibe apenas valores agregados dos orçamentos atualmente recuperados.
-- Não concede SELECT dos valores individuais/potenciais a operadores.
create or replace function private.quote_recovery_operator_amounts(p_unit_id uuid,p_quote_ids uuid[])
returns table(operator_id uuid,recovered_count integer,amount numeric)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or p_unit_id is null or p_quote_ids is null
  or cardinality(p_quote_ids)>100 or not private.has_unit_access(p_unit_id)
 then raise exception 'Access denied' using errcode='42501';end if;
 return query
 select latest.operator_id,count(*)::integer,sum(round(a.amount,2))
 from public.imported_quotes q
 join public.quote_recovery r on r.unit_id=q.unit_id and r.quote_id=q.quote_id and r.status='recovered'
 join public.imported_quote_amounts a on a.unit_id=q.unit_id and a.quote_id=q.quote_id
 left join lateral (
  select e.operator_id from public.quote_contact_events e
  where e.unit_id=q.unit_id and e.quote_id=q.quote_id
   and e.action='status_updated' and e.status='recovered'
  order by e.created_at desc,e.id desc limit 1
 ) latest on true
 where q.unit_id=p_unit_id and q.quote_id=any(p_quote_ids)
 group by latest.operator_id;
end;
$$;
revoke all on function private.quote_recovery_operator_amounts(uuid,uuid[]) from public,anon,authenticated;
grant execute on function private.quote_recovery_operator_amounts(uuid,uuid[]) to authenticated;

create or replace function public.quote_recovery_operator_amounts(p_unit_id uuid,p_quote_ids uuid[])
returns table(operator_id uuid,recovered_count integer,amount numeric)
language sql stable security invoker set search_path=''
as $$ select * from private.quote_recovery_operator_amounts(p_unit_id,p_quote_ids); $$;
revoke all on function public.quote_recovery_operator_amounts(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.quote_recovery_operator_amounts(uuid,uuid[]) to authenticated;
