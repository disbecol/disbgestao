-- Archive without deleting results, default targets, audit trail or RN memberships.
alter table sales_kpi_private.metrics
 add column archived_at timestamptz,
 add column archived_by uuid references public.profiles(id) on delete set null;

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
 v_linked:=exists(select 1 from sales_kpi_private.members m where m.unit=p_unit and m.profile_id=v_person and m.unlinked_at is null)
     and exists(select 1 from sales_kpi_private.eligible(p_unit) p where p.id=v_person);
 v_from:=case when p_frequency='DAY' then p_period-6 else (p_period-interval '5 months')::date end;
 return jsonb_build_object(
  'linked',v_linked,
  'accounts',case when p_manage is true then (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'username',p.username,'linked',m.profile_id is not null) order by p.name,p.id),'[]') from sales_kpi_private.eligible(p_unit) p left join sales_kpi_private.members m on m.unit=p_unit and m.profile_id=p.id and m.unlinked_at is null) else '[]'::jsonb end,
  'metrics',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'format',d.format,'direction',d.direction) order by d.name),'[]') from sales_kpi_private.metrics d where d.unit=p_unit and d.archived_at is null and (p_manage is true or v_linked)),
  'daily_targets',case when v_linked and p_frequency='DAY' then (
    select coalesce(jsonb_agg(jsonb_build_object('metric_id',t.metric_id,'month',t.month,'target',t.target,'revision',t.revision) order by t.month,t.metric_id),'[]')
    from sales_kpi_private.daily_targets t where t.unit=p_unit and t.profile_id=v_person
      and t.month between date_trunc('month',v_from::timestamp)::date and date_trunc('month',p_period::timestamp)::date
      and (t.target is not null or p_manage is true)
      and exists(select 1 from sales_kpi_private.metrics d where d.unit=t.unit and d.id=t.metric_id and d.archived_at is null)
  ) else '[]'::jsonb end,
  'results',(select coalesce(jsonb_agg(jsonb_build_object('metric_id',r.metric_id,'period',r.period,'target',r.target,'actual',r.actual,'revision',r.revision,'updated_at',r.updated_at) order by r.period,r.metric_id),'[]') from sales_kpi_private.results r where v_linked and r.unit=p_unit and r.profile_id=v_person and r.frequency=p_frequency and r.period between v_from and p_period and exists(select 1 from sales_kpi_private.metrics d where d.unit=r.unit and d.id=r.metric_id and d.archived_at is null))
 ) || case when p_manage is true then jsonb_build_object('archived_metrics',
  (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.name) order by d.name),'[]')
    from sales_kpi_private.metrics d where d.unit=p_unit and d.archived_at is not null)) else '{}'::jsonb end;
end $$;

create or replace function sales_kpi_private.command(p_unit text,p_action text,p_data jsonb)
returns void language plpgsql volatile security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid(); v_person uuid; v_metric uuid; v_date date; v_frequency text;
 v_target numeric; v_actual numeric; v_revision int; v_name text; v_format text;
 v_before sales_kpi_private.results; v_after sales_kpi_private.results;
begin
 if v_user is null or not public.has_permission('SALES_KPI_MANAGE') or not public.user_has_unit(p_unit) then
   raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>4096 then raise exception 'KPI_INVALID'; end if;
 if p_action='LINK' then
   v_person:=(p_data->>'profile_id')::uuid;
   if not exists(select 1 from sales_kpi_private.eligible(p_unit) p where p.id=v_person) then raise exception 'KPI_PROFILE_UNAVAILABLE'; end if;
   insert into sales_kpi_private.members(unit,profile_id,linked_by) values(p_unit,v_person,v_user) on conflict(unit,profile_id) do update
     set linked_by=excluded.linked_by, linked_at=now(), unlinked_at=null, unlinked_by=null
     where sales_kpi_private.members.unlinked_at is not null;
 elsif p_action='UNLINK' then
   v_person:=(p_data->>'profile_id')::uuid;
   update sales_kpi_private.members set unlinked_at=now(), unlinked_by=v_user
     where unit=p_unit and profile_id=v_person and unlinked_at is null;
   if not found then raise exception 'KPI_PROFILE_UNAVAILABLE'; end if;
 elsif p_action='CREATE_METRIC' then
   v_name:=btrim(p_data->>'name');
   insert into sales_kpi_private.metrics(unit,name,format,direction,created_by) values(p_unit,v_name,p_data->>'format',p_data->>'direction',v_user);
 elsif p_action in ('ARCHIVE_METRIC','RESTORE_METRIC') then
   v_metric:=(p_data->>'metric_id')::uuid;
   perform 1 from sales_kpi_private.metrics d where d.unit=p_unit and d.id=v_metric for update;
   if not found then raise exception 'KPI_INVALID_METRIC'; end if;
   if p_action='ARCHIVE_METRIC' then
     if exists(select 1 from sales_kpi_private.pc_setting s where s.unit=p_unit and s.metric_id=v_metric) then
       raise exception 'KPI_METRIC_HAS_SOURCE';
     end if;
     update sales_kpi_private.metrics set archived_at=now(),archived_by=v_user
       where unit=p_unit and id=v_metric and archived_at is null;
   else
     update sales_kpi_private.metrics set archived_at=null,archived_by=null
       where unit=p_unit and id=v_metric and archived_at is not null;
   end if;
 elsif p_action='SET_DAILY_TARGET' then
   v_person:=(p_data->>'profile_id')::uuid; v_metric:=(p_data->>'metric_id')::uuid;
   v_date:=(p_data->>'period')::date; v_target:=(p_data->>'target')::numeric; v_revision:=(p_data->>'revision')::int;
   if v_date is null or v_date not between date '2020-01-01' and date '2100-12-01' or extract(day from v_date)<>1
     or v_revision is null or v_revision<0 or not (p_data ? 'target')
     or (v_revision=0 and v_target is null)
     or v_target='NaN'::numeric or abs(v_target)>=1000000000000 or scale(v_target)>4 then
     raise exception 'KPI_INVALID';
   end if;
   perform 1 from sales_kpi_private.members m join sales_kpi_private.eligible(p_unit) p on p.id=m.profile_id
     where m.unit=p_unit and m.profile_id=v_person and m.unlinked_at is null for share of m;
   if not found then raise exception 'KPI_PROFILE_UNAVAILABLE'; end if;
   select d.format into v_format from sales_kpi_private.metrics d where d.unit=p_unit and d.id=v_metric and d.archived_at is null for share;
   if not found then raise exception 'KPI_INVALID_METRIC'; end if;
   if v_format in('BRL','PERCENT') and scale(v_target)>2 then raise exception 'KPI_INVALID'; end if;
   if v_revision=0 then
     insert into sales_kpi_private.daily_targets(unit,profile_id,metric_id,month,target,updated_by)
       values(p_unit,v_person,v_metric,v_date,v_target,v_user) on conflict do nothing;
   else
     update sales_kpi_private.daily_targets set target=v_target, revision=revision+1, updated_by=v_user, updated_at=now()
       where unit=p_unit and profile_id=v_person and metric_id=v_metric and month=v_date and revision=v_revision;
   end if;
   if not found then raise exception 'KPI_REVISION_CONFLICT'; end if;
 elsif p_action='SAVE_RESULT' then
   v_person:=(p_data->>'profile_id')::uuid;v_metric:=(p_data->>'metric_id')::uuid;v_date:=(p_data->>'period')::date;v_frequency:=coalesce(p_data->>'frequency','MONTH');
   v_target:=(p_data->>'target')::numeric;v_actual:=(p_data->>'actual')::numeric;v_revision:=(p_data->>'revision')::int;
   if v_frequency not in('MONTH','DAY') or v_date is null or v_date not between date '2020-01-01' and date '2100-12-31'
   or (v_frequency='MONTH' and extract(day from v_date)<>1)
   or v_revision is null or v_revision<0 or not (p_data ? 'target') or v_actual is null
   or v_target='NaN'::numeric or v_actual='NaN'::numeric
   or abs(v_target)>=1000000000000 or abs(v_actual)>=1000000000000
   or scale(v_actual)>4 or scale(v_target)>4 then raise exception 'KPI_INVALID'; end if;
   perform 1 from sales_kpi_private.members m join sales_kpi_private.eligible(p_unit) p on p.id=m.profile_id
     where m.unit=p_unit and m.profile_id=v_person and m.unlinked_at is null for share of m;
   if not found then raise exception 'KPI_PROFILE_UNAVAILABLE'; end if;
   select d.format into v_format from sales_kpi_private.metrics d where d.unit=p_unit and d.id=v_metric and d.archived_at is null for share;
   if not found then raise exception 'KPI_INVALID_METRIC'; end if;
   if v_format in('BRL','PERCENT') and (scale(v_target)>2 or scale(v_actual)>2) then raise exception 'KPI_INVALID'; end if;
   if v_revision=0 then
     insert into sales_kpi_private.results(unit,profile_id,metric_id,period,frequency,target,actual,updated_by)
      values(p_unit,v_person,v_metric,v_date,v_frequency,v_target,v_actual,v_user)
      on conflict do nothing returning * into v_after;
   else
     select * into v_before from sales_kpi_private.results
      where unit=p_unit and profile_id=v_person and metric_id=v_metric and period=v_date and frequency=v_frequency and revision=v_revision for update;
     if not found then raise exception 'KPI_REVISION_CONFLICT'; end if;
     if v_before.target is not distinct from v_target and v_before.actual=v_actual then return; end if;
     update sales_kpi_private.results set target=v_target,actual=v_actual,revision=revision+1,updated_by=v_user,updated_at=now()
      where unit=p_unit and profile_id=v_person and metric_id=v_metric and period=v_date and frequency=v_frequency and revision=v_revision returning * into v_after;
   end if;
   if not found then raise exception 'KPI_REVISION_CONFLICT'; end if;
   insert into sales_kpi_private.result_history(unit,profile_id,metric_id,period,frequency,change,actor)
    values(p_unit,v_person,v_metric,v_date,v_frequency,jsonb_build_object('before',case when v_revision=0 then null else to_jsonb(v_before) end,'after',to_jsonb(v_after)),v_user);
 else raise exception 'KPI_INVALID_ACTION';
 end if;
end $$;

create or replace function sales_kpi_private.import_actuals(p_unit text,p_rows jsonb,p_apply boolean,p_frequency text)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_row record; v_count integer; v_revision integer; v_format text;
 v_old numeric; v_target numeric; v_preview_target numeric; v_action text; v_response jsonb:='[]'::jsonb;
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
     where m.unit=p_unit and m.profile_id=v_row.profile_id and m.unlinked_at is null) then raise exception 'KPI_PROFILE_UNAVAILABLE'; end if;
   select format into v_format from sales_kpi_private.metrics where unit=p_unit and id=v_row.metric_id and archived_at is null for share;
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
     v_preview_target:=v_target;
     if p_frequency='DAY' and v_preview_target is null then
       select t.target into v_preview_target from sales_kpi_private.daily_targets t
        where t.unit=p_unit and t.profile_id=v_row.profile_id and t.metric_id=v_row.metric_id
          and t.month=date_trunc('month',v_row.period::timestamp)::date;
     end if;
     v_response:=v_response||jsonb_build_array(jsonb_build_object(
       'profile_id',v_row.profile_id,'metric_id',v_row.metric_id,'period',v_row.period,
       'target',v_preview_target,'before',v_old,'revision',v_revision,'action',v_action));
   end if;
 end loop;
 return jsonb_build_object('new',v_new,'changed',v_changed,'unchanged',v_unchanged,'rows',v_response);
end $$;

create or replace function sales_kpi_private.pc_manage(p_unit text,p_op text,p_data jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid(); v_metric uuid; v_person uuid; v_sector text;
 v_kind text; v_date date; v_rows jsonb; v_revision integer; v_before integer; v_coverage integer;
 v_mapped integer;
begin
 if v_user is null or not public.user_has_unit(p_unit) or not public.has_permission('SALES_KPI_MANAGE') then
   raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>1572864 then raise exception 'PC_INVALID'; end if;
 if p_op='CONFIG' then
   return jsonb_build_object(
     'metric_id',(select metric_id from sales_kpi_private.pc_setting where unit=p_unit),
     'sectors',coalesce((select jsonb_agg(jsonb_build_object('sector',s.sector,'profile_id',s.profile_id) order by s.sector)
       from sales_kpi_private.pc_sector s where s.unit=p_unit),'[]'::jsonb),
     'sources',coalesce((select jsonb_agg(jsonb_build_object('kind',f.kind,'source_date',f.source_date,'count',jsonb_array_length(f.rows),
          'coverage',f.coverage,'uploaded_at',f.uploaded_at))
       from (select distinct on(kind) * from sales_kpi_private.pc_source where unit=p_unit order by kind,source_date desc) f),'[]'::jsonb)
   );
 elsif p_op='METRIC' then
   v_metric:=(p_data->>'metric_id')::uuid;
   perform 1 from sales_kpi_private.metrics where unit=p_unit and id=v_metric and archived_at is null for share;
   if not found then raise exception 'PC_INVALID'; end if;
   insert into sales_kpi_private.pc_setting(unit,metric_id) values(p_unit,v_metric)
     on conflict(unit) do update set metric_id=excluded.metric_id;
   return '{}'::jsonb;
 elsif p_op='SECTOR' then
   v_sector:=p_data->>'sector';v_person:=(p_data->>'profile_id')::uuid;
   if v_sector is null or v_sector !~ '^(0|[1-9][0-9]{0,9})$' then raise exception 'PC_INVALID'; end if;
   if v_person is null then
     delete from sales_kpi_private.pc_sector where unit=p_unit and sector=v_sector;
   else
     perform 1 from sales_kpi_private.members m join sales_kpi_private.eligible(p_unit) e on e.id=m.profile_id
      where m.unit=p_unit and m.profile_id=v_person and m.unlinked_at is null for share of m;
     if not found then raise exception 'PC_INVALID'; end if;
     insert into sales_kpi_private.pc_sector(unit,sector,profile_id) values(p_unit,v_sector,v_person)
       on conflict(unit,sector) do update set profile_id=excluded.profile_id;
   end if;
   return '{}'::jsonb;
 elsif p_op in ('PREVIEW','APPLY') then
   v_kind:=p_data->>'kind'; v_date:=(p_data->>'date')::date; v_rows:=p_data->'rows';
   v_coverage:=(p_data->>'coverage')::integer;
   if v_kind is null or v_kind not in ('detail','tasks') or v_date is null or v_date not between date '2020-01-01' and date '2100-12-31'
     or jsonb_typeof(v_rows) is distinct from 'array' or jsonb_array_length(v_rows)>5000
     or v_coverage is null or v_coverage not between greatest(1,jsonb_array_length(v_rows)) and 125000
     or (v_kind='detail' and jsonb_array_length(v_rows)=0) then raise exception 'PC_INVALID'; end if;
   if not exists(select 1 from sales_kpi_private.pc_setting where unit=p_unit) then raise exception 'PC_NO_METRIC'; end if;
   if exists(select 1 from jsonb_array_elements(v_rows) a(r) where
      jsonb_typeof(r) is distinct from 'object' or coalesce(r->>'pdv','') !~ '^[1-9][0-9]{0,9}$'
      or coalesce(r->>'sector','') !~ '^(0|[1-9][0-9]{0,9})$') then raise exception 'PC_INVALID'; end if;
   if v_kind='detail' then
     if exists(select 1 from jsonb_array_elements(v_rows) a(r) where
       coalesce(char_length(btrim(r->>'name')),0) not between 1 and 180
       or jsonb_typeof(r->'days') is distinct from 'array'
       or not (r->'days' <@ '[1,2,3,4,5,6,7]'::jsonb)
       or coalesce(jsonb_typeof(r->'joined'),'') not in ('boolean','null')
       or coalesce(jsonb_typeof(r->'adhered'),'') not in ('boolean','null')
       or coalesce(jsonb_typeof(r->'executed'),'') not in ('boolean','null')
       or ((r->'joined')='true'::jsonb and ((r->'adhered') is distinct from 'true'::jsonb or (r->'executed') is distinct from 'true'::jsonb))
       or ((r->'joined')='false'::jsonb and (r->'adhered')='true'::jsonb and (r->'executed')='true'::jsonb))
      or exists(select 1 from jsonb_array_elements(v_rows) a(r) group by r->>'pdv' having count(*)>1)
      then raise exception 'PC_INVALID'; end if;
     select coalesce(jsonb_agg(jsonb_build_object('pdv',r->'pdv','sector',r->'sector','name',r->'name','days',r->'days',
        'joined',r->'joined','adhered',r->'adhered','executed',r->'executed')),'[]'::jsonb)
       into v_rows from jsonb_array_elements(v_rows) a(r);
   else
     if exists(select 1 from jsonb_array_elements(v_rows) a(r) where
       jsonb_typeof(r->'reasons') is distinct from 'array' or r->'reasons'='[]'::jsonb
       or not (r->'reasons' <@ '["ttc","faixa","cardapio"]'::jsonb))
      or exists(select 1 from jsonb_array_elements(v_rows) a(r) group by r->>'pdv',r->>'sector' having count(*)>1)
      then raise exception 'PC_INVALID'; end if;
     select coalesce(jsonb_agg(jsonb_build_object('pdv',r->'pdv','sector',r->'sector','reasons',r->'reasons')),'[]'::jsonb)
       into v_rows from jsonb_array_elements(v_rows) a(r);
   end if;
   select revision,jsonb_array_length(rows) into v_revision,v_before from sales_kpi_private.pc_source
     where unit=p_unit and kind=v_kind and source_date=v_date;
   select count(*) into v_mapped from jsonb_array_elements(v_rows) a(r)
      join sales_kpi_private.pc_sector s on s.unit=p_unit and s.sector=r->>'sector'
      join sales_kpi_private.members m on m.unit=p_unit and m.profile_id=s.profile_id and m.unlinked_at is null
      join sales_kpi_private.eligible(p_unit) e on e.id=m.profile_id;
   if p_op='PREVIEW' then return jsonb_build_object('revision',coalesce(v_revision,0),'previous',v_before,
      'rows',jsonb_array_length(v_rows),'mapped',v_mapped,'coverage',v_coverage); end if;
   if p_data->'full' is distinct from 'true'::jsonb or (p_data->>'revision')::integer is distinct from coalesce(v_revision,0) then
     raise exception 'PC_CONFLICT'; end if;
   if v_revision is null then
     insert into sales_kpi_private.pc_source(unit,kind,source_date,rows,coverage,uploaded_by)
       values(p_unit,v_kind,v_date,v_rows,v_coverage,v_user) on conflict do nothing;
   else
     update sales_kpi_private.pc_source set rows=v_rows,coverage=v_coverage,revision=revision+1,uploaded_by=v_user,uploaded_at=now()
       where unit=p_unit and kind=v_kind and source_date=v_date and revision=v_revision;
   end if;
   if not found then raise exception 'PC_CONFLICT'; end if;
   return jsonb_build_object('rows',jsonb_array_length(v_rows),'mapped',v_mapped);
 end if;
 raise exception 'PC_INVALID';
end $$;
