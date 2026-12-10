-- Run against a disposable database after schema.sql and inventory_mutation.sql.
begin;
do $$
declare
  stock inventory;
  lot jsonb := '{"facility_id":"A","medicine_id":"ATOMIC","quantity":5,"lot_number":"lot","expiry_date":"2030-01-01"}';
  catalog jsonb := '{"name":"original","category":"General","unit":"units","min_stock_limit":0}';
begin
  stock := mutate_inventory('create',null,null,lot,catalog);
  perform mutate_inventory('edit',stock.id,null,'{"quantity":8}',null);
  perform mutate_inventory('edit',stock.id,null,'{"lot_number":"renamed"}',null);
  perform mutate_inventory('adjust',stock.id,'A','{"type":"issue","quantity":10,"reason":"test"}',null);
  if not exists(select from transactions where inventory_id=stock.id and requested_qty=10 and dispensed_qty=8 and closing_stock=0)
    or (select count(*) from transactions where inventory_id=stock.id) <> 3 then
    raise exception 'Ledger mismatch';
  end if;
  -- Force the last statement of every mutation to fail, including catalog updates.
  alter table transactions add constraint reject_new_ledger check(false) not valid;
  begin
    perform mutate_inventory('create',null,null,lot || '{"medicine_id":"FAILED"}',catalog);
    raise exception 'Expected create failure';
  exception when check_violation then null; end;
  begin
    perform mutate_inventory('edit',stock.id,null,'{"quantity":4,"lot_number":"bad"}','{"name":"bad"}');
    raise exception 'Expected edit failure';
  exception when check_violation then null; end;
  begin
    perform mutate_inventory('adjust',stock.id,'A','{"type":"receipt","quantity":7,"reason":"test"}',null);
    raise exception 'Expected adjust failure';
  exception when check_violation then null; end;
  if exists(select from medicines where code='FAILED' or (code='ATOMIC' and name<>'original'))
    or exists(select from inventory where medicine_id='FAILED')
    or not exists(select from inventory where id=stock.id and quantity=0 and lot_number='renamed')
    or (select count(*) from transactions where inventory_id=stock.id) <> 3 then
    raise exception 'Inventory mutation rollback mismatch';
  end if;
  if has_function_privilege('authenticated','mutate_inventory(text,uuid,text,jsonb,jsonb)','execute')
    or has_function_privilege('anon','mutate_inventory(text,uuid,text,jsonb,jsonb)','execute')
    or not has_function_privilege('service_role','mutate_inventory(text,uuid,text,jsonb,jsonb)','execute') then
    raise exception 'Unexpected mutation privilege';
  end if;
end $$;
rollback;
