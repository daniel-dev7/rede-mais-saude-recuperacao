create or replace function private.guard_quote_receipt_status() returns trigger language plpgsql security invoker set search_path='' as $$
declare v_state jsonb;v_existing text;
begin
 if current_user='authenticated' then
  if tg_op='UPDATE' and new.status=old.status then return new;end if;
  if tg_op='INSERT' then
   select status into v_existing from public.quote_recovery where unit_id=new.unit_id and quote_id=new.quote_id;
   if found and v_existing=new.status then return new;end if;
  end if;
  v_state:=private.quote_settlement_snapshot(new.unit_id,new.quote_id);
  if new.status in ('recovered','partially_recovered','partial_closed') or (v_state->>'received')::numeric>0 then
   raise exception 'Use the receipt workflow to change recovery' using errcode='22023';
  end if;
 end if;return new;
end;$$;
