-- Run against a disposable database after applying schema.sql.
begin;
insert into medicines(code, name) values ('TRANSFER-TEST', 'Test medicine');
insert into inventory(facility_id, medicine_id, lot_number, quantity, expiry_date)
values ('A', 'TRANSFER-TEST', 'L', 10, current_date + 5),
       ('C', 'TRANSFER-TEST', 'L', 1, current_date + 6);
select transfer_lot('A', 'B', 'TRANSFER-TEST', 'L', 7);
do $$
begin
  begin
    perform transfer_lot('A', 'B', 'TRANSFER-TEST', 'L', 4);
    raise exception using errcode = 'XX000', message = 'Overdraw succeeded';
  exception when raise_exception then null;
  end;
  begin
    perform transfer_lot('A', 'C', 'TRANSFER-TEST', 'L', 1);
    raise exception using errcode = 'XX000', message = 'Expiry mismatch succeeded';
  exception when raise_exception then null;
  end;
  if (select quantity from inventory where facility_id = 'A' and medicine_id = 'TRANSFER-TEST') is distinct from 3
     or (select quantity from inventory where facility_id = 'B' and medicine_id = 'TRANSFER-TEST') is distinct from 7
     or (select count(*) from transactions where medicine_id = 'TRANSFER-TEST') <> 2 then
    raise exception 'Transfer balance or ledger mismatch';
  end if;
end;
$$;
rollback;
