begin;

-- Import batches run in one transaction and reuse the individual permissions,
-- optimistic revisions and the existing result audit trail.
create function sales_kpi_private.import_actuals(p_unit text,p_rows jsonb,p_apply boolean,p_frequency text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_row record; v_count integer; v_revision integer; v_format text;
 v_old numeric; v_target numeric; v_action text; v_response jsonb:='[]'::jsonb;
 v_new integer:=0; v_changed integer:=0; v_unchanged integer:=0;
begin
 if auth.uid() is null or not public.has_permission('SALES_KPI_MANAGE') or not public.user_has_unit(p_unit) then
   raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 if p_frequency is null or p_frequency not in('MONTH','DAY') or p_apply is null or jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text)>524288 then
   raise exception 'KPI_INVALID_BATCH';
 end if;
 v_count:=jsonb_array_length(p_rows);
 if v_count not between 1 and 1000 then raise exception 'KPI_INVALID_BATCH_SIZE'; end if;
 if exists (
   select 1 from jsonb_to_recordset(p_rows) as r(profile_id uuid,metric_id uuid,period date)
   group by profile_id,metric_id,period having count(*)>1
 ) then raise exception 'KPI_INVALID_BATCH_DUPLICATE'; end if;
 for v_row in select * from jsonb_to_recordset(p_rows)
   as r(profile_id uuid,metric_id uuid,period date,actual numeric,revision integer)
   order by profile_id,metric_id,period
 loop
   if v_row.profile_id is null or v_row.metric_id is null or v_row.period is null
     or v_row.period not between date '2020-01-01' and date '2100-12-31'
     or (p_frequency='MONTH' and extract(day from v_row.period)<>1)
     or v_row.actual is null or v_row.actual='NaN'::numeric or abs(v_row.actual)>=1000000000000
     or scale(v_row.actual)>4 then raise exception 'KPI_INVALID_BATCH_VALUE'; end if;
   if not exists(select 1 from sales_kpi_private.members m join sales_kpi_private.eligible(p_unit) p on p.id=m.profile_id
     where m.unit=p_unit and m.profile_id=v_row.profile_id) then raise exception 'KPI_PROFILE_UNAVAILABLE'; end if;
   select format into v_format from sales_kpi_private.metrics where unit=p_unit and id=v_row.metric_id;
   if not found or (v_format in('PERCENT','BRL') and scale(v_row.actual)>2) then raise exception 'KPI_INVALID_METRIC'; end if;
   select revision,target,actual into v_revision,v_target,v_old from sales_kpi_private.results
     where unit=p_unit and profile_id=v_row.profile_id and metric_id=v_row.metric_id and period=v_row.period and frequency=p_frequency;
   v_revision:=coalesce(v_revision,0);
   v_action:=case when v_revision=0 then 'new' when v_old=v_row.actual then 'same' else 'change' end;
   if v_action='new' then v_new:=v_new+1;
   elsif v_action='change' then v_changed:=v_changed+1;
   else v_unchanged:=v_unchanged+1; end if;
   if p_apply then
     if v_row.revision is distinct from v_revision then raise exception 'KPI_REVISION_CONFLICT'; end if;
     if v_action<>'same' then
       perform sales_kpi_private.command(p_unit,'SAVE_RESULT',jsonb_build_object(
         'profile_id',v_row.profile_id,'metric_id',v_row.metric_id,'period',v_row.period,
         'frequency',p_frequency,'actual',v_row.actual,'target',trim_scale(v_target),'revision',v_revision));
     end if;
   else
     v_response:=v_response||jsonb_build_array(jsonb_build_object(
       'profile_id',v_row.profile_id,'metric_id',v_row.metric_id,'period',v_row.period,
       'target',v_target,'before',v_old,'revision',v_revision,'action',v_action));
   end if;
 end loop;
 return jsonb_build_object('new',v_new,'changed',v_changed,'unchanged',v_unchanged,'rows',v_response);
end $$;

create function public.sales_kpi_import_actuals(p_unit text,p_rows jsonb,p_apply boolean default false,p_frequency text default 'MONTH')
returns jsonb language sql volatile security invoker set search_path='' as $$
 select sales_kpi_private.import_actuals(p_unit,p_rows,p_apply,p_frequency)
$$;
revoke all on function public.sales_kpi_import_actuals(text,jsonb,boolean,text),sales_kpi_private.import_actuals(text,jsonb,boolean,text) from public,anon,authenticated;
grant execute on function public.sales_kpi_import_actuals(text,jsonb,boolean,text),sales_kpi_private.import_actuals(text,jsonb,boolean,text) to authenticated;
commit;
