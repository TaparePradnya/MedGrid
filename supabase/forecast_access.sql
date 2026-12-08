-- Apply once to existing MedGrid databases, or after schema.sql for new installations.
begin;
drop policy if exists "Allow read medicines" on public.medicines;
drop policy if exists "MedGrid catalog" on public.medicines;
create policy "MedGrid catalog" on public.medicines for select to authenticated
using ((auth.jwt()->'app_metadata'->>'network_admin') = 'true' or
       coalesce(auth.jwt()->'app_metadata'->>'facility_id','') <> '');
do $$
declare t text;
begin
  foreach t in array array['inventory','transactions','forecasts','notifications'] loop
    execute format('drop policy if exists %I on public.%I','Allow read ' || t,t);
    execute format('drop policy if exists "Assigned facility" on public.%I',t);
    execute format('create policy "Assigned facility" on public.%I for select to authenticated using (
      auth.jwt()->''app_metadata''->>''network_admin'' = ''true'' or
      facility_id = auth.jwt()->''app_metadata''->>''facility_id'')',t);
  end loop;
end $$;

create or replace function public.publish_forecasts(payload jsonb, facility text, medicine text)
returns void language plpgsql security invoker set search_path = public, pg_catalog as $$
begin
  if jsonb_typeof(payload) is distinct from 'array' or jsonb_array_length(payload)=0 then
    raise exception 'Empty forecast run';
  end if;
  perform pg_advisory_xact_lock(708121);
  if facility is null and medicine is null then
    delete from public.forecasts;
  elsif facility is not null and medicine is not null and not exists (
    select from jsonb_array_elements(payload) x where x->>'facility_id' is distinct from facility
    or x->>'medicine_id' is distinct from medicine) then
    delete from public.forecasts where facility_id=facility and medicine_id=medicine;
  else
    raise exception 'Invalid forecast scope';
  end if;
  insert into public.forecasts(facility_id,medicine_id,as_of_date,forecast_date,predicted_demand,
    projected_stock,projected_unmet_demand,stockout_predicted,model_version)
  select x.facility_id,x.medicine_id,x.as_of_date,x.forecast_date,x.predicted_demand,x.projected_stock,
    x.projected_unmet_demand,x.stockout_predicted,x.model_version
  from jsonb_populate_recordset(null::public.forecasts,payload) x;
end $$;
revoke all on function public.publish_forecasts(jsonb,text,text) from public,anon,authenticated;
grant execute on function public.publish_forecasts(jsonb,text,text) to service_role;
create or replace function public.current_forecasts(facility text, medicine text)
returns jsonb language sql stable security invoker set search_path = public, pg_catalog as $$
  select coalesce(jsonb_agg(to_jsonb(f) order by forecast_date,facility_id,medicine_id),'[]')
  from public.forecasts f where (facility is null or facility_id=facility)
  and (medicine is null or medicine_id=medicine);
$$;
revoke all on function public.current_forecasts(text,text) from public,anon,authenticated;
grant execute on function public.current_forecasts(text,text) to service_role;
alter table public.notifications add column if not exists resolved_at timestamptz;
commit;
