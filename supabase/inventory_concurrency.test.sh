#!/bin/sh
# Run inside a disposable PostgreSQL environment with the schema and mutation installed.
set -eu
psql -X -v ON_ERROR_STOP=1 <<'SQL'
select public.mutate_inventory('create',null,null,
  '{"facility_id":"A","medicine_id":"RACE","quantity":0,"lot_number":"lot","expiry_date":"2030-01-01"}',
  '{"name":"Race fixture","category":"General","unit":"units","min_stock_limit":0}');
SQL
script=$(mktemp)
trap 'rm -f "$script"' EXIT
cat > "$script" <<'SQL'
select public.mutate_inventory('adjust',id,'A','{"type":"receipt","quantity":1,"reason":"race"}',null)
from public.inventory where medicine_id='RACE';
SQL
pgbench -n -c 8 -j 4 -t 5 -f "$script"
psql -X -v ON_ERROR_STOP=1 <<'SQL'
do $$
begin
  if (select quantity from inventory where medicine_id='RACE') is distinct from 40
    or (select count(*) from transactions where medicine_id='RACE') <> 41
    or exists(select generate_series(0,40) except select closing_stock from transactions where medicine_id='RACE') then
    raise exception 'Lost or duplicated inventory mutation';
  end if;
end $$;
SQL
