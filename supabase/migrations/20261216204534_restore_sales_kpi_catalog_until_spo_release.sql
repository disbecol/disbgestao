create or replace function sales_kpi_private.state(p_unit text,p_period date,p_profile uuid,p_manage boolean,p_frequency text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_user uuid:=auth.uid(); v_person uuid; v_linked boolean; v_from date;
begin
 if v_user is null or not public.user_has_unit(p_unit)
 or not public.has_permission(case when p_manage is true then 'SALES_KPI_MANAGE' else 'SALES_KPI_OWN' end) then
   raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 if p_frequency is null or p_frequency not in('MONTH','DAY') or p_period is null or p_period not between date '2020-01-01' and date '2100-12-31' or (p_frequency='MONTH' and extract(day from p_period)<>1) then raise exception 'KPI_INVALID_PERIOD'; end if;
 v_person:=case when p_manage is true then p_profile else v_user end;
 v_linked:=exists(select 1 from sales_kpi_private.members m where m.unit=p_unit and m.profile_id=v_person)
     and exists(select 1 from sales_kpi_private.eligible(p_unit) p where p.id=v_person);
 v_from:=case when p_frequency='DAY' then p_period-6 else (p_period-interval '5 months')::date end;
 return jsonb_build_object(
  'linked',v_linked,
  'accounts',case when p_manage is true then (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'username',p.username,'linked',m.profile_id is not null) order by p.name,p.id),'[]') from sales_kpi_private.eligible(p_unit) p left join sales_kpi_private.members m on m.unit=p_unit and m.profile_id=p.id) else '[]'::jsonb end,
  'metrics',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'format',d.format,'direction',d.direction) order by d.name),'[]') from sales_kpi_private.metrics d where d.unit=p_unit and (p_manage is true or (v_linked and exists(select 1 from sales_kpi_private.results r where r.unit=p_unit and r.profile_id=v_person and r.frequency=p_frequency and r.metric_id=d.id and r.period between v_from and p_period)))),
  'results',(select coalesce(jsonb_agg(jsonb_build_object('metric_id',r.metric_id,'period',r.period,'target',r.target,'actual',r.actual,'revision',r.revision,'updated_at',r.updated_at) order by r.period,r.metric_id),'[]') from sales_kpi_private.results r where v_linked and r.unit=p_unit and r.profile_id=v_person and r.frequency=p_frequency and r.period between v_from and p_period)
 );
end $$;
