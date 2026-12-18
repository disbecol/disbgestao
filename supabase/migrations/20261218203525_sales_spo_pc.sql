-- Independent sources for the Aderência customer view. Never writes KPI results.
create table sales_kpi_private.pc_setting(
 unit text primary key references public.units(name),
 metric_id uuid not null,
 foreign key(unit,metric_id) references sales_kpi_private.metrics(unit,id)
);
create table sales_kpi_private.pc_sector(
 unit text not null references public.units(name),
 sector text not null check(sector ~ '^[0-9]{1,10}$'),
 profile_id uuid not null,
 primary key(unit,sector),
 foreign key(unit,profile_id) references sales_kpi_private.members(unit,profile_id) on delete cascade
);
create table sales_kpi_private.pc_source(
 unit text not null references public.units(name),
 kind text not null check(kind in ('detail','tasks')),
 source_date date not null,
 rows jsonb not null,
 coverage integer not null check(coverage>0),
 revision integer not null default 1,
 uploaded_at timestamptz not null default now(),
 uploaded_by uuid references public.profiles(id) on delete set null,
 primary key(unit,kind,source_date)
);
alter table sales_kpi_private.pc_setting enable row level security;
alter table sales_kpi_private.pc_sector enable row level security;
alter table sales_kpi_private.pc_source enable row level security;
revoke all on sales_kpi_private.pc_setting,sales_kpi_private.pc_sector,sales_kpi_private.pc_source from public,anon,authenticated;

create function sales_kpi_private.pc_manage(p_unit text,p_op text,p_data jsonb)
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
   if not exists(select 1 from sales_kpi_private.metrics where unit=p_unit and id=v_metric) then raise exception 'PC_INVALID'; end if;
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

create function sales_kpi_private.pc_view(p_unit text,p_metric uuid,p_date date,p_scope text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid(); v_detail sales_kpi_private.pc_source; v_portfolio sales_kpi_private.pc_source; v_tasks sales_kpi_private.pc_source; v_rows jsonb;
begin
 if v_user is null or not public.user_has_unit(p_unit) or not public.has_permission('SALES_KPI_OWN')
    or not exists(select 1 from sales_kpi_private.members m where m.unit=p_unit and m.profile_id=v_user and m.unlinked_at is null)
    or not exists(select 1 from sales_kpi_private.eligible(p_unit) e where e.id=v_user) then
   raise exception 'FORBIDDEN' using errcode='42501';
 end if;
 if p_date is null or p_date not between date '2020-01-01' and date '2100-12-31'
   or p_scope is null or p_scope not in ('route','book') then raise exception 'PC_INVALID'; end if;
 if not exists(select 1 from sales_kpi_private.pc_setting where unit=p_unit and metric_id=p_metric) then
   return jsonb_build_object('status','no_source'); end if;
 if not exists(select 1 from sales_kpi_private.pc_sector where unit=p_unit and profile_id=v_user) then
   return jsonb_build_object('status','no_sector'); end if;
 select * into v_detail from sales_kpi_private.pc_source where unit=p_unit and kind='detail' and source_date<=p_date
   and source_date>=date_trunc('month',p_date::timestamp)::date order by source_date desc limit 1;
 if not found then return jsonb_build_object('status','no_detail'); end if;
 select * into v_portfolio from sales_kpi_private.pc_source where unit=p_unit and kind='detail'
   and source_date<=(now() at time zone 'America/Fortaleza')::date order by source_date desc limit 1;
 select * into v_tasks from sales_kpi_private.pc_source where unit=p_unit and kind='tasks' and source_date=p_date;
 with current_portfolio as (select x->>'pdv' as pdv,x->>'sector' as sector
   from jsonb_array_elements(coalesce(v_portfolio.rows,'[]'::jsonb)) a(x)),
 task as (select x->>'pdv' as pdv,x->>'sector' as sector,x->'reasons' as reasons
   from jsonb_array_elements(coalesce(v_tasks.rows,'[]'::jsonb)) a(x)),
 clients as (
   select d as r, t.reasons,
     case when d->'joined'='true'::jsonb then 'ok'
       when d->'joined'='false'::jsonb and d->'adhered'='true'::jsonb and d->'executed'='false'::jsonb and t.reasons is not null then 'op'
       when d->'joined'='null'::jsonb or d->'adhered'='null'::jsonb or d->'executed'='null'::jsonb then 'missing'
       when d->'adhered'='false'::jsonb then 'not_adhered'
       else 'without_task' end as status
   from jsonb_array_elements(v_detail.rows) a(d)
   join sales_kpi_private.pc_sector s on s.unit=p_unit and s.sector=d->>'sector' and s.profile_id=v_user
   join current_portfolio p on p.pdv=d->>'pdv' and p.sector=d->>'sector'
   left join task t on t.pdv=d->>'pdv' and t.sector=d->>'sector'
   where p_scope='book' or d->'days' @> jsonb_build_array(extract(isodow from p_date)::int)
 )
 select coalesce(jsonb_agg(r||jsonb_build_object('status',status,'reasons',case when status='op' then reasons else '[]'::jsonb end)
   order by (status='op') desc,r->>'name',r->>'pdv'),'[]'::jsonb) into v_rows from clients;
 return jsonb_build_object('status','ready','detail_date',v_detail.source_date,'tasks_date',v_tasks.source_date,'rows',v_rows);
end $$;

create function public.sales_spo_pc_manage(p_unit text,p_op text,p_data jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$select sales_kpi_private.pc_manage(p_unit,p_op,p_data)$$;
create function public.sales_spo_pc_view(p_unit text,p_metric uuid,p_date date,p_scope text)
returns jsonb language sql stable security invoker set search_path='' as $$select sales_kpi_private.pc_view(p_unit,p_metric,p_date,p_scope)$$;
revoke all on function public.sales_spo_pc_manage(text,text,jsonb),public.sales_spo_pc_view(text,uuid,date,text),
  sales_kpi_private.pc_manage(text,text,jsonb),sales_kpi_private.pc_view(text,uuid,date,text) from public,anon,authenticated;
grant execute on function public.sales_spo_pc_manage(text,text,jsonb),public.sales_spo_pc_view(text,uuid,date,text),
  sales_kpi_private.pc_manage(text,text,jsonb),sales_kpi_private.pc_view(text,uuid,date,text) to authenticated;
