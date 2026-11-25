-- Adiciona metadados explícitos do resultado e preserva a assinatura de retorno da RPC existente.
create function private.quote_settlement_totals_v2(p_unit_id uuid,p_quote_ids uuid[]) returns setof jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.has_unit_access(p_unit_id) then raise exception 'Access denied' using errcode='42501';end if;
 return query select to_jsonb(t)||jsonb_build_object('recovery_outcome',case when t.received_amount>0 and s.closed_partial then s.closure_kind else null end)
 from private.quote_settlement_totals(p_unit_id,p_quote_ids) t
 left join private.quote_settlements s on s.unit_id=p_unit_id and s.quote_id=t.quote_id;
end;$$;
create function public.quote_settlement_totals_v2(p_unit_id uuid,p_quote_ids uuid[]) returns setof jsonb
language sql stable security invoker set search_path='' as $$select * from private.quote_settlement_totals_v2(p_unit_id,p_quote_ids);$$;
revoke all on function private.quote_settlement_totals_v2(uuid,uuid[]),public.quote_settlement_totals_v2(uuid,uuid[]) from public,anon,authenticated;
grant execute on function private.quote_settlement_totals_v2(uuid,uuid[]),public.quote_settlement_totals_v2(uuid,uuid[]) to authenticated;
