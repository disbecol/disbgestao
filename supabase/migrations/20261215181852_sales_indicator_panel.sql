begin;
insert into public.permissions(code,module,name,description,sort_order,active) values
 ('SALES_KPI_OWN','Painel de Indicadores','Meus indicadores','Consultar apenas os próprios indicadores como RN.',10,true),
 ('SALES_KPI_MANAGE','Painel de Indicadores','Gerenciar indicadores','Vincular RNs, cadastrar indicadores e lançar resultados nas unidades autorizadas.',20,true)
on conflict(code) do nothing;
insert into public.role_permissions(role,permission_code) values ('VENDEDOR','SALES_KPI_OWN') on conflict do nothing;

create schema sales_kpi_private;
revoke all on schema sales_kpi_private from public,anon,authenticated;
grant usage on schema sales_kpi_private to authenticated;
create table sales_kpi_private.members(
 unit text not null references public.units(name), profile_id uuid not null references public.profiles(id) on delete cascade,
 linked_by uuid references public.profiles(id) on delete set null, linked_at timestamptz not null default now(),
 primary key(unit,profile_id)
);
create table sales_kpi_private.metrics(
 unit text not null references public.units(name), id uuid not null default gen_random_uuid(),
 name text not null check(char_length(btrim(name)) between 1 and 100),
 format text not null check(format in('NUMBER','PERCENT','BRL')),
 direction text not null check(direction in('HIGHER','LOWER')),
 created_by uuid references public.profiles(id) on delete set null,
 created_at timestamptz not null default now(), primary key(unit,id)
);
create unique index sales_kpi_metric_name on sales_kpi_private.metrics(unit,lower(name));
create table sales_kpi_private.results(
 unit text not null, profile_id uuid not null, metric_id uuid not null,
 frequency text not null default 'MONTH' check(frequency in('MONTH','DAY')),
 period date not null check(period between date '2020-01-01' and date '2100-12-31' and (frequency='DAY' or extract(day from period)=1)),
 target numeric(16,4) check(target<>'NaN'::numeric),
 actual numeric(16,4) not null check(actual<>'NaN'::numeric),
 revision int not null default 1 check(revision>0),
 updated_by uuid references public.profiles(id) on delete set null, updated_at timestamptz not null default now(),
 primary key(unit,profile_id,frequency,metric_id,period),
 foreign key(unit,profile_id) references sales_kpi_private.members(unit,profile_id) on delete cascade,
 foreign key(unit,metric_id) references sales_kpi_private.metrics(unit,id)
);
create index sales_kpi_results_period on sales_kpi_private.results(unit,profile_id,frequency,period);
create table sales_kpi_private.result_history(
 id bigint generated always as identity primary key, unit text not null, profile_id uuid not null, metric_id uuid not null,
 period date not null, frequency text not null, change jsonb not null, actor uuid references public.profiles(id) on delete set null,
 changed_at timestamptz not null default now()
);
alter table sales_kpi_private.members enable row level security;
alter table sales_kpi_private.metrics enable row level security;
alter table sales_kpi_private.results enable row level security;
alter table sales_kpi_private.result_history enable row level security;
revoke all on all tables in schema sales_kpi_private from public,anon,authenticated;

create function sales_kpi_private.eligible(p_unit text) returns table(id uuid,name text,username text)
language sql stable set search_path='' as $$
 select p.id,p.name,p.username from public.profiles p
 where p.active and exists(select 1 from public.user_units u where u.user_id=p.id and u.unit_name=p_unit)
 and exists(select 1 from public.permissions perm where perm.code='SALES_KPI_OWN' and perm.active)
 and (p.role='ADMIN' or coalesce(
    (select x.allowed from public.user_permissions x where x.user_id=p.id and x.permission_code='SALES_KPI_OWN'),
    exists(select 1 from public.role_permissions rp where rp.role=p.role and rp.permission_code='SALES_KPI_OWN')))
$$;
revoke all on function sales_kpi_private.eligible(text) from public,anon,authenticated;

create function sales_kpi_private.state(p_unit text,p_period date,p_profile uuid,p_manage boolean,p_frequency text)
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

create function sales_kpi_private.command(p_unit text,p_action text,p_data jsonb)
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
   insert into sales_kpi_private.members(unit,profile_id,linked_by) values(p_unit,v_person,v_user) on conflict do nothing;
 elsif p_action='CREATE_METRIC' then
   v_name:=btrim(p_data->>'name');
   insert into sales_kpi_private.metrics(unit,name,format,direction,created_by) values(p_unit,v_name,p_data->>'format',p_data->>'direction',v_user);
 elsif p_action='SAVE_RESULT' then
   v_person:=(p_data->>'profile_id')::uuid;v_metric:=(p_data->>'metric_id')::uuid;v_date:=(p_data->>'period')::date;v_frequency:=coalesce(p_data->>'frequency','MONTH');
   v_target:=(p_data->>'target')::numeric;v_actual:=(p_data->>'actual')::numeric;v_revision:=(p_data->>'revision')::int;
   if v_frequency not in('MONTH','DAY') or v_date is null or v_date not between date '2020-01-01' and date '2100-12-31'
   or (v_frequency='MONTH' and extract(day from v_date)<>1)
   or v_revision is null or v_revision<0 or not (p_data ? 'target') or v_actual is null
   or v_target='NaN'::numeric or v_actual='NaN'::numeric
   or abs(v_target)>=1000000000000 or abs(v_actual)>=1000000000000
   or scale(v_actual)>4 or scale(v_target)>4 then raise exception 'KPI_INVALID'; end if;
   if not exists(select 1 from sales_kpi_private.members m join sales_kpi_private.eligible(p_unit) p on p.id=m.profile_id where m.unit=p_unit and m.profile_id=v_person) then raise exception 'KPI_PROFILE_UNAVAILABLE'; end if;
   select d.format into v_format from sales_kpi_private.metrics d where d.unit=p_unit and d.id=v_metric;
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

create function public.sales_kpi_state(p_unit text,p_period date,p_profile uuid default null,p_manage boolean default false,p_frequency text default 'MONTH')
returns jsonb language sql stable security invoker set search_path='' as $$select sales_kpi_private.state(p_unit,p_period,p_profile,p_manage,p_frequency)$$;
create function public.sales_kpi_command(p_unit text,p_action text,p_data jsonb)
returns void language sql volatile security invoker set search_path='' as $$select sales_kpi_private.command(p_unit,p_action,p_data)$$;
revoke all on function public.sales_kpi_state(text,date,uuid,boolean,text),public.sales_kpi_command(text,text,jsonb),sales_kpi_private.state(text,date,uuid,boolean,text),sales_kpi_private.command(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.sales_kpi_state(text,date,uuid,boolean,text),public.sales_kpi_command(text,text,jsonb),sales_kpi_private.state(text,date,uuid,boolean,text),sales_kpi_private.command(text,text,jsonb) to authenticated;
commit;
