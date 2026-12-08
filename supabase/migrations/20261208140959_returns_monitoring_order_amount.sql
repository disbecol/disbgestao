begin;

create schema if not exists returns_monitoring_private;
revoke all on schema returns_monitoring_private from public,anon;
grant usage on schema returns_monitoring_private to authenticated;

-- Read the current order totals in one batch. They are derived, never copied
-- into manual monitoring data or taken from the returned invoice amounts.
create function returns_monitoring_private.snapshot(p_unit text,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;record_count integer;
begin
 if not public.returns_can(p_unit,'RETURNS_VIEW') then raise exception 'FORBIDDEN';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'INVALID_PERIOD';end if;
 select count(*) into record_count from public.delivery_return_monitoring
 where unit=p_unit and operation_date between p_from and p_to;
 if record_count>15000 then raise exception 'REDUCE_PERIOD';end if;

 with selected as materialized (
  select m.* from public.delivery_return_monitoring m
  where m.unit=p_unit and m.operation_date between p_from and p_to
 ),orders as (
  select r.operation_date,r.data->>'customer_code' as customer_code,
   r.data->>'map_number' as map_number,sum((r.data->>'order_amount_cents')::bigint) as amount
  from public.delivery_return_records r
  join (select distinct operation_date,customer_code,map_number from selected) k
   on k.operation_date=r.operation_date and k.customer_code=r.data->>'customer_code'
    and k.map_number=r.data->>'map_number'
  where r.unit=p_unit and r.kind='ORDERS' and r.operation_date between p_from and p_to
  group by r.operation_date,r.data->>'customer_code',r.data->>'map_number'
 )
 select coalesce(jsonb_agg(
  (to_jsonb(m)-'data')||m.data||jsonb_build_object(
   'order_amount_cents',o.amount,
   'found_in_report',exists(
    select 1 from public.delivery_return_records r
    where r.unit=m.unit and r.kind='REPORT' and r.operation_date=m.operation_date
     and r.data->>'customer_code'=m.customer_code and r.data->>'map_number'=m.map_number
   )) order by m.operation_date desc,m.updated_at desc),'[]'::jsonb)
 into result from selected m
 left join orders o on o.operation_date=m.operation_date
  and o.customer_code=m.customer_code and o.map_number=m.map_number;
 return jsonb_build_object('monitoring',result,'at',now());
end$$;
revoke all on function returns_monitoring_private.snapshot(text,date,date) from public,anon;
grant execute on function returns_monitoring_private.snapshot(text,date,date) to authenticated;

create or replace function public.returns_monitoring_snapshot(p_unit text,p_from date,p_to date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select returns_monitoring_private.snapshot(p_unit,p_from,p_to);
$$;
revoke all on function public.returns_monitoring_snapshot(text,date,date) from public,anon;
grant execute on function public.returns_monitoring_snapshot(text,date,date) to authenticated;

notify pgrst,'reload schema';
commit;
