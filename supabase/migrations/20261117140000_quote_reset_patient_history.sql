-- Exibe reinicializações preservadas na auditoria no histórico do orçamento.
-- Não restaura contatos apagados da operação nem expõe valores financeiros.
create function private.quote_reset_history(p_unit_id uuid,p_quote_ids uuid[])
returns table(id uuid,quote_id uuid,action text,status text,created_at timestamptz,operator_name text,reason text)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or p_quote_ids is null or cardinality(p_quote_ids)>100
   or not private.has_unit_access(p_unit_id) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 return query
 select a.id,a.quote_id,'reset_contact'::text,'pending'::text,a.created_at,
        coalesce(p.display_name,'Administrador principal')::text,
        a.payload->>'reason'
 from private.quote_settlement_audit a
 left join public.operator_profiles p on p.user_id=a.operator_id
 where a.unit_id=p_unit_id and a.quote_id=any(p_quote_ids) and a.action='reset_contact';
end;$$;

create function public.quote_reset_history(p_unit_id uuid,p_quote_ids uuid[])
returns table(id uuid,quote_id uuid,action text,status text,created_at timestamptz,operator_name text,reason text)
language sql stable security invoker set search_path='' as $$
 select * from private.quote_reset_history(p_unit_id,p_quote_ids);
$$;
revoke all on function private.quote_reset_history(uuid,uuid[]),public.quote_reset_history(uuid,uuid[]) from public,anon,authenticated;
grant execute on function private.quote_reset_history(uuid,uuid[]),public.quote_reset_history(uuid,uuid[]) to authenticated;
notify pgrst,'reload schema';
