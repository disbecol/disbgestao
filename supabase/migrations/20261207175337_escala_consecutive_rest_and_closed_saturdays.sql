begin;
-- Operational closures are separate from holidays. Existing settings, plans,
-- memberships, completed work and audit rows are deliberately left unchanged.
alter function escala_private.valid_daily_staffing(jsonb) rename to valid_daily_staffing_before_rest_sequence;
revoke all on function escala_private.valid_daily_staffing_before_rest_sequence(jsonb) from public,anon,authenticated;
create function escala_private.valid_daily_staffing(config jsonb) returns boolean
language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare item jsonb;seen text[]:='{}';value text;
begin
 if jsonb_typeof(config) is distinct from 'object' or pg_column_size(config)>100000 then return false;end if;
 if not escala_private.valid_daily_staffing_before_rest_sequence(config-'closed_saturdays') then return false;end if;
 if config?'closed_saturdays' then
  if jsonb_typeof(config->'closed_saturdays') is distinct from 'array' or jsonb_array_length(config->'closed_saturdays')>3660 then return false;end if;
  for item in select * from jsonb_array_elements(config->'closed_saturdays') loop
   if jsonb_typeof(item) is distinct from 'string' then return false;end if;
   value:=item#>>'{}';
   if value!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or value::date::text<>value or extract(dow from value::date)<>6 or value=any(seen) then return false;end if;
   seen:=array_append(seen,value);
  end loop;
 end if;
 return true;
exception when others then return false;
end;$$;
revoke all on function escala_private.valid_daily_staffing(jsonb) from public,anon,authenticated;
-- A check constraint binds the function OID, so rebind it to the new validator.
alter table public.escala_rules drop constraint escala_daily_staffing_valid;
alter table public.escala_rules add constraint escala_daily_staffing_valid check(escala_private.valid_daily_staffing(daily_staffing));

create function escala_private.closed_saturday(config jsonb,p_date date) returns boolean
language sql immutable set search_path=pg_catalog,pg_temp as $$
 select coalesce(extract(dow from p_date)=6 and config->'closed_saturdays'?p_date::text,false);
$$;
create function escala_private.closed_saturday_week(config jsonb,p_date date) returns boolean
language sql immutable set search_path=pg_catalog,pg_temp as $$
 select escala_private.closed_saturday(config,p_date-((extract(dow from p_date)::integer+6)%7)+5);
$$;
create function escala_private.operational_closed_date(p_unit text,p_date date) returns boolean
language plpgsql stable set search_path=public,pg_temp as $$
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 return coalesce((select escala_private.closed_saturday(r.daily_staffing,p_date) from public.escala_rules r where r.unit=p_unit),false);
end;$$;
revoke all on function escala_private.closed_saturday(jsonb,date),escala_private.closed_saturday_week(jsonb,date),escala_private.operational_closed_date(text,date) from public,anon,authenticated;

alter function escala_private.is_weekly_rest(text,date,jsonb) rename to is_weekly_rest_before_rest_sequence;
create function escala_private.is_weekly_rest(p_unit text,p_date date,p jsonb) returns boolean
language sql stable set search_path=public,pg_temp as $$
 select p->>'mode'='REST' and (escala_private.operational_closed_date(p_unit,p_date) or escala_private.is_weekly_rest_before_rest_sequence(p_unit,p_date,p));
$$;
revoke all on function escala_private.is_weekly_rest_before_rest_sequence(text,date,jsonb),escala_private.is_weekly_rest(text,date,jsonb) from public,anon,authenticated;

alter function escala_private.staffing_goal(jsonb,date,text) rename to staffing_goal_before_rest_sequence;
alter function escala_private.rest_goal(jsonb,date,text) rename to rest_goal_before_rest_sequence;
create function escala_private.staffing_goal(config jsonb,p_date date,p_role text) returns integer
language sql immutable set search_path=pg_catalog,pg_temp as $$
 select case when extract(dow from p_date)=0 or escala_private.closed_saturday(config,p_date) then 0
 when escala_private.closed_saturday_week(config,p_date) then null
 else escala_private.staffing_goal_before_rest_sequence(config,p_date,p_role) end;
$$;
create function escala_private.rest_goal(config jsonb,p_date date,p_role text) returns integer
language sql immutable set search_path=pg_catalog,pg_temp as $$
 select case when escala_private.closed_saturday_week(config,p_date) then null
 else escala_private.rest_goal_before_rest_sequence(config,p_date,p_role) end;
$$;
revoke all on function escala_private.staffing_goal_before_rest_sequence(jsonb,date,text),escala_private.rest_goal_before_rest_sequence(jsonb,date,text),escala_private.staffing_goal(jsonb,date,text),escala_private.rest_goal(jsonb,date,text) from public,anon,authenticated;

-- Keep the established validation intact and bypass daily targets only in the
-- week whose Saturday is closed: everyone already has Saturday and Sunday off.
do $migration$
declare source text;old_piece text;new_piece text;
begin
 source:=replace(pg_get_functiondef('escala_private.escala_command(text,text,uuid,integer,jsonb,uuid)'::regprocedure),chr(13),'');
 old_piece:='when extract(dow from v_date)=0 or person.fixed_team_id is not null and extract(dow from v_date)=6 then true';
 new_piece:='when extract(dow from v_date)=0 or person.fixed_team_id is not null and extract(dow from v_date)=6 or escala_private.operational_closed_date(p_unit,v_date) then true';
 if (length(source)-length(replace(source,old_piece,'')))/length(old_piece)<>1 then raise exception 'ESCALA_CLOSED_WEEKLY_REST_BASE';end if;
 execute replace(source,old_piece,new_piece);
 source:=replace(pg_get_functiondef('escala_private.individual_issues(text,date)'::regprocedure),chr(13),'');
 old_piece:='  if extract(dow from d.date) between 1 and 6 and not exists';
 new_piece:='  if extract(dow from d.date) between 1 and 6 and not escala_private.closed_saturday_week(r.daily_staffing,d.date) and not exists';
 if (length(source)-length(replace(source,old_piece,'')))/length(old_piece)<>1 then raise exception 'ESCALA_CLOSED_WEEK_ISSUES_BASE';end if;
 execute replace(source,old_piece,new_piece);
end;$migration$;

create function escala_private.consecutive_rest_issues(p_unit text,p_month date) returns jsonb
language plpgsql stable set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'ESCALA_MONTH_INVALID';end if;
 with dates as (
  select generate_series(p_month-2,(p_month+interval '1 month')::date+1,interval '1 day')::date date
 ), saved as (
  select d.date,p->'person'->>'id' person_id,p->'person'->>'name' name,p
  from public.escala_days d
  cross join lateral jsonb_array_elements(escala_private.day_people(p_unit,d.id)) p
  where d.unit=p_unit and d.date between p_month-2 and (p_month+interval '1 month')::date+1
 ), people as (
  select person_id,max(name) name from saved group by person_id
 ), calendar as (
  select dates.date,people.person_id,coalesce(saved.name,people.name) name,saved.p,roster.id roster_id,roster.available,
   extract(dow from dates.date)=0
    or extract(dow from dates.date)=6 and coalesce(nullif(saved.p->>'fixed_team_id',''),roster.fixed_team_id::text) is not null
    or escala_private.operational_closed_date(p_unit,dates.date)
    or exists(select 1 from public.escala_holidays h where h.unit=p_unit and h.date=dates.date and h.enabled and h.kind<>'OPTIONAL' and not h.operates) mandatory
  from dates cross join people left join saved on saved.date=dates.date and saved.person_id=people.person_id
  left join lateral escala_private.individual_roster(p_unit,dates.date) roster on roster.id::text=people.person_id
 ), rest_days as (
  select date,person_id,name,not mandatory optional,date-row_number() over(partition by person_id order by date)::integer block
  from calendar where p->>'mode'='REST' or p is null and (date<p_month or date>=p_month+interval '1 month')
   and (extract(dow from date)=0 and roster_id is not null or available and mandatory)
 ), blocks as (
  select person_id,max(name) name,min(date) starts_on,max(date) ends_on,count(*) days,bool_or(optional) optional
  from rest_days group by person_id,block
 )
 select coalesce(jsonb_agg(jsonb_build_object('code','CONSECUTIVE_REST','message',name||': tem '||days||' dias consecutivos de folga de '||to_char(starts_on,'DD/MM/YYYY')||' a '||to_char(ends_on,'DD/MM/YYYY')||'. Remaneje a folga programada para evitar três dias seguidos.','date',greatest(starts_on,p_month),'severity','ERROR') order by starts_on,name,person_id),'[]') into result
 from blocks where days>=3 and optional and ends_on>=p_month and starts_on<p_month+interval '1 month';
 return result;
end;$$;
revoke all on function escala_private.consecutive_rest_issues(text,date) from public,anon,authenticated;

alter function escala_private.individual_issues(text,date) rename to individual_issues_before_rest_sequence;
create function escala_private.individual_issues(p_unit text,p_month date) returns jsonb
language plpgsql stable set search_path=public,pg_temp as $$
declare result jsonb;closures jsonb;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 result:=escala_private.individual_issues_before_rest_sequence(p_unit,p_month);
 select coalesce(jsonb_agg(jsonb_build_object('code','CLOSED_SATURDAY','message',(p->'person'->>'name')||': está escalado em sábado sem operação. Mantenha o descanso e revise a semana.','date',d.date,'severity','ERROR') order by d.date,p->'person'->>'name'),'[]') into closures
 from public.escala_days d join public.escala_months m on m.id=d.month_id
 cross join lateral jsonb_array_elements(escala_private.day_people(p_unit,d.id)) p
 where d.unit=p_unit and m.month=p_month and escala_private.operational_closed_date(p_unit,d.date) and p->>'mode' in('ROUTE','RESERVE');
 return result||closures||escala_private.consecutive_rest_issues(p_unit,p_month);
end;$$;
revoke all on function escala_private.individual_issues_before_rest_sequence(text,date),escala_private.individual_issues(text,date) from public,anon,authenticated;

alter function escala_private.escala_state(text,date) rename to escala_state_before_rest_sequence;
create function escala_private.escala_state(p_unit text,p_month date) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;adjacent jsonb;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 result:=escala_private.escala_state_before_rest_sequence(p_unit,p_month);
 select coalesce(jsonb_agg(day||jsonb_build_object('status',m.status,'revision',m.revision) order by day->>'date'),'[]') into adjacent
 from public.escala_months m
 cross join lateral jsonb_array_elements(public.escala_days_json(p_unit,m.id)) day
 where m.unit=p_unit and m.month<>p_month
  and m.month between (p_month-interval '1 month')::date and (p_month+interval '1 month')::date
  and (day->>'date')::date between p_month-6 and (p_month+interval '1 month')::date+5;
 return result||jsonb_build_object('adjacent_days',adjacent);
end;$$;
revoke all on function escala_private.escala_state_before_rest_sequence(text,date),escala_private.escala_state(text,date) from public,anon,authenticated;
grant execute on function escala_private.escala_state(text,date) to authenticated;
notify pgrst,'reload schema';
commit;
