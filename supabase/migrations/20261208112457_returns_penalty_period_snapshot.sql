begin;

create schema if not exists returns_penalty_private;
revoke all on schema returns_penalty_private from public,anon;
grant usage on schema returns_penalty_private to authenticated;

create function returns_penalty_private.period_snapshot(p_unit text,p_from date,p_to date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;record_count integer;
begin
 if not public.returns_can(p_unit,'RETURNS_VIEW') then raise exception 'FORBIDDEN';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'INVALID_PERIOD';end if;
 select count(*) into record_count from public.delivery_return_records
 where unit=p_unit and kind='REPORT' and operation_date between p_from and p_to;
 if record_count>15000 then raise exception 'REDUCE_PERIOD';end if;
 select coalesce(jsonb_agg(
  public.returns_enrich(p_unit,r.data)||jsonb_build_object(
   'driver_treatment',coalesce(nullif(r.data->>'driver_treatment',''),nullif(c.data->>'driver_treatment',''),nullif(m.data->>'driver_treatment',''),''),
   'responsibles',disb_private.return_reason_owners(p_unit,r.data),
   'penalty_eligible',disb_private.return_penalty_eligible(p_unit,r.data),
   'exclusion',(select to_jsonb(x) from public.delivery_return_exclusions x where x.unit=p_unit and x.operation_date=r.operation_date and x.customer_code=r.data->>'customer_code' and x.map_number=r.data->>'map_number'),
   'treatment_history',coalesce((
    select jsonb_agg(treatment.entry order by treatment.at desc)
    from (
     select jsonb_build_object('treatment',audit.next->'data'->>'driver_treatment','actor_name',audit.actor_name,'at',audit.created_at,'source','Auditoria da devolução') entry,audit.created_at at
     from public.delivery_return_audit audit
     join public.delivery_return_cases audited_case on audited_case.id=audit.case_id
     where audited_case.unit=p_unit and audited_case.operation_date=r.operation_date
      and audited_case.customer_code=r.data->>'customer_code' and audited_case.map_number=r.data->>'map_number'
      and nullif(audit.next->'data'->>'driver_treatment','') is not null
     union all
     select jsonb_build_object('treatment',audit.previous->'data'->>'driver_treatment','actor_name',audit.actor_name,'at',audit.created_at,'source','Auditoria da devolução'),audit.created_at
     from public.delivery_return_audit audit
     join public.delivery_return_cases audited_case on audited_case.id=audit.case_id
     where audited_case.unit=p_unit and audited_case.operation_date=r.operation_date
      and audited_case.customer_code=r.data->>'customer_code' and audited_case.map_number=r.data->>'map_number'
      and nullif(audit.previous->'data'->>'driver_treatment','') is not null
     union all
     select jsonb_build_object('treatment',audit.next->'data'->>'driver_treatment','actor_name',audit.actor_name,'at',audit.created_at,'source','Monitoramento'),audit.created_at
     from public.delivery_return_monitoring_audit audit
     join public.delivery_return_monitoring audited_monitor on audited_monitor.id=audit.monitoring_id
     where audited_monitor.unit=p_unit and audited_monitor.operation_date=r.operation_date
      and audited_monitor.customer_code=r.data->>'customer_code' and audited_monitor.map_number=r.data->>'map_number'
      and nullif(audit.next->'data'->>'driver_treatment','') is not null
     union all
     select jsonb_build_object('treatment',audit.previous->'data'->>'driver_treatment','actor_name',audit.actor_name,'at',audit.created_at,'source','Monitoramento'),audit.created_at
     from public.delivery_return_monitoring_audit audit
     join public.delivery_return_monitoring audited_monitor on audited_monitor.id=audit.monitoring_id
     where audited_monitor.unit=p_unit and audited_monitor.operation_date=r.operation_date
      and audited_monitor.customer_code=r.data->>'customer_code' and audited_monitor.map_number=r.data->>'map_number'
      and nullif(audit.previous->'data'->>'driver_treatment','') is not null
    ) treatment
   ),'[]'::jsonb)
  ) order by r.operation_date desc,r.row_key
 ),'[]'::jsonb) into result
 from public.delivery_return_records r
 left join public.delivery_return_cases c on c.unit=r.unit and c.operation_date=r.operation_date
  and c.customer_code=r.data->>'customer_code' and c.map_number=r.data->>'map_number'
 left join public.delivery_return_monitoring m on m.unit=r.unit and m.operation_date=r.operation_date
  and m.customer_code=r.data->>'customer_code' and m.map_number=r.data->>'map_number'
 where r.unit=p_unit and r.kind='REPORT' and r.operation_date between p_from and p_to;
 return jsonb_build_object('rows',result,'from',p_from,'to',p_to,'at',now());
end$$;

revoke all on function returns_penalty_private.period_snapshot(text,date,date) from public,anon;
grant execute on function returns_penalty_private.period_snapshot(text,date,date) to authenticated;

create function public.returns_penalty_period_snapshot(p_unit text,p_from date,p_to date) returns jsonb
language sql stable security invoker set search_path='' as $$
 select returns_penalty_private.period_snapshot(p_unit,p_from,p_to);
$$;
revoke all on function public.returns_penalty_period_snapshot(text,date,date) from public,anon;
grant execute on function public.returns_penalty_period_snapshot(text,date,date) to authenticated;

notify pgrst,'reload schema';
commit;
