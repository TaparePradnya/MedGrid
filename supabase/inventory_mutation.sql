-- Apply after schema.sql, before deploying the API.
begin;
create or replace function public.mutate_inventory(
  operation text, batch_id uuid, scope_facility text, patch jsonb, catalog jsonb
) returns public.inventory language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  batch public.inventory;
  opening integer;
  amount integer := (patch->>'quantity')::integer;
  entry_type text;
  requested integer := 0;
  dispensed integer := 0;
  note text;
begin
  if operation = 'create' then
    if scope_facility is not null and scope_facility is distinct from patch->>'facility_id' then
      raise insufficient_privilege;
    end if;
    if catalog is not null and scope_facility is null then
      insert into public.medicines(code,name,category,unit,min_stock_limit)
      values(patch->>'medicine_id',catalog->>'name',catalog->>'category',catalog->>'unit',(catalog->>'min_stock_limit')::integer)
      on conflict(code) do update set name=excluded.name, category=excluded.category,
        unit=excluded.unit, min_stock_limit=excluded.min_stock_limit, updated_at=now();
    elsif not exists(select from public.medicines where code=patch->>'medicine_id') then
      raise insufficient_privilege using message='New catalog items require a network administrator.';
    end if;
    insert into public.inventory(facility_id,medicine_id,lot_number,quantity,expiry_date)
      values(patch->>'facility_id',patch->>'medicine_id',patch->>'lot_number',amount,(patch->>'expiry_date')::date)
      returning * into batch;
    entry_type := 'receipt';
    note := 'Initial batch created';
  else
    select * into strict batch from public.inventory where id=batch_id
      and (scope_facility is null or facility_id=scope_facility) for update;
    opening := batch.quantity;
    if operation = 'edit' then
      if catalog is not null and scope_facility is null then
        update public.medicines set name=coalesce(catalog->>'name',name),
          category=coalesce(catalog->>'category',category),
          min_stock_limit=coalesce((catalog->>'min_stock_limit')::integer,min_stock_limit), updated_at=now()
          where code=batch.medicine_id;
      end if;
      update public.inventory set quantity=coalesce(amount,quantity),
        lot_number=coalesce(patch->>'lot_number',lot_number),
        expiry_date=coalesce((patch->>'expiry_date')::date,expiry_date), updated_at=now()
        where id=batch_id returning * into batch;
      if batch.quantity=opening then return batch; end if;
      amount := abs(batch.quantity-opening);
      dispensed := greatest(opening-batch.quantity,0);
      requested := dispensed;
      entry_type := 'adjustment';
      note := 'Manual inventory edit';
    elsif operation='adjust' and patch->>'type' in ('receipt','issue') and amount>0 then
      entry_type := patch->>'type';
      if entry_type='issue' then
        requested := amount;
        dispensed := least(opening,amount);
        batch.quantity := opening-dispensed;
      else
        batch.quantity := opening+amount;
      end if;
      note := patch->>'reason';
      update public.inventory set quantity=batch.quantity, updated_at=now() where id=batch_id returning * into batch;
    else
      raise invalid_parameter_value using message='Invalid inventory operation.';
    end if;
  end if;
  insert into public.transactions(facility_id,medicine_id,inventory_id,type,quantity,requested_qty,dispensed_qty,closing_stock,reason)
  values(batch.facility_id,batch.medicine_id,batch.id,entry_type,amount,requested,dispensed,batch.quantity,note);
  return batch;
end $$;
revoke all on function public.mutate_inventory(text,uuid,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.mutate_inventory(text,uuid,text,jsonb,jsonb) to service_role;
commit;
