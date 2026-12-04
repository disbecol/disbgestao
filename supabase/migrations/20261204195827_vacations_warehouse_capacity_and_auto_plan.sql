begin;
create table public.escala_warehouse_capacity(
 unit text not null references public.units(name),year integer not null check(year between 2020 and 2100),
 config jsonb not null,revision integer not null default 1,updated_at timestamptz not null default now(),updated_by uuid references public.profiles(id),primary key(unit,year)
);
alter table public.escala_warehouse_capacity enable row level security;
revoke all on public.escala_warehouse_capacity from public,anon,authenticated;
grant select on public.escala_warehouse_capacity to authenticated;
create policy warehouse_capacity_read on public.escala_warehouse_capacity for select to authenticated using(escala_private.has_access(unit));

alter function escala_private.vacations_state(text,integer) rename to vacations_state_base;
alter function escala_private.vacations_command(text,integer,text,uuid,integer,jsonb,uuid) rename to vacations_command_base;
revoke all on function escala_private.vacations_state_base(text,integer),escala_private.vacations_command_base(text,integer,text,uuid,integer,jsonb,uuid) from public,anon,authenticated;

create function escala_private.vacations_state(p_unit text,p_year integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb;
begin
 data=escala_private.vacations_state_base(p_unit,p_year);
 data=data||jsonb_build_object('warehouse',(select to_jsonb(c) from public.escala_warehouse_capacity c where unit=p_unit and year=p_year),'warehouse_context',(select config from public.escala_warehouse_settings where unit=p_unit));
 return data||jsonb_build_object('planning_token',md5(data::text));
end;$$;

create function escala_private.vacation_capacity_config(c jsonb) returns void language plpgsql immutable set search_path='' as $$
declare item jsonb;field text;
begin
 if jsonb_typeof(c) is distinct from 'object' or coalesce(c->>'reference_daily_hl','')!~'^[0-9]+(\.[0-9]+)?$' or (c->>'reference_daily_hl')::numeric not between 0.01 and 100000000 or length(coalesce(c->>'notes',''))>2000 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
 if jsonb_typeof(c->'roles') is distinct from 'array' or jsonb_array_length(c->'roles')<>3 or (select count(distinct value->>'role') from jsonb_array_elements(c->'roles'))<>3 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
 for item in select value from jsonb_array_elements(c->'roles') loop
  if coalesce(item->>'role','') not in('CHECKER','FORKLIFT','WAREHOUSE_HELPER') then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
  foreach field in array array['reference_staff','minimum'] loop if coalesce(item->>field,'')!~'^[0-9]+$' or (item->>field)::int>1000 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;end loop;
 end loop;
 if jsonb_typeof(c->'equipment') is distinct from 'array' or jsonb_array_length(c->'equipment')<>2 or (select count(distinct value->>'id') from jsonb_array_elements(c->'equipment'))<>2 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
 for item in select value from jsonb_array_elements(c->'equipment') loop
  if coalesce(item->>'id','') not in('FORKLIFT','PALLET') then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
  foreach field in array array['available','reference_units','availability'] loop if coalesce(item->>field,'')!~'^[0-9]+$' or (item->>field)::int>1000 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;end loop;
  if (item->>'availability')::int not between 1 and 100 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
 end loop;
 if jsonb_typeof(c->'months') is distinct from 'array' or jsonb_array_length(c->'months')<>12 or (select count(distinct value->>'month') from jsonb_array_elements(c->'months'))<>12 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
 for item in select value from jsonb_array_elements(c->'months') loop
  if coalesce(item->>'month','')!~'^[0-9]+$' or (item->>'month')::int not between 1 and 12 or coalesce(item->>'working_days','')!~'^[0-9]+$' or (item->>'working_days')::int not between 1 and 31 or coalesce(item->>'extra_hl','')!~'^[0-9]+(\.[0-9]+)?$' or (item->>'extra_hl')::numeric>100000000 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
 end loop;
 if jsonb_typeof(c->'coverage') is distinct from 'array' or jsonb_array_length(c->'coverage')>100 or (select count(*)<>count(distinct (value->>'role',value->>'shift_id')) from jsonb_array_elements(c->'coverage')) then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
 for item in select value from jsonb_array_elements(c->'coverage') loop
  if coalesce(item->>'role','') not in('CHECKER','FORKLIFT','WAREHOUSE_HELPER') or coalesce(item->>'shift_id','')!~'^[A-Z0-9_]{1,40}$' or coalesce(item->>'minimum','')!~'^[0-9]+$' or (item->>'minimum')::int>1000 then raise exception 'VACATION_WAREHOUSE_INVALID';end if;
 end loop;
end;$$;

-- Revalidação do lote no servidor. O cliente não pode ignorar a capacidade.
create function escala_private.vacation_plan_check(p_unit text,p_year integer,entries jsonb) returns void language plpgsql stable security definer set search_path='' as $$
declare state jsonb;cfg jsonb;v jsonb;p jsonb;day date;first_day date;last_day date;m jsonb;wm jsonb;role text;need numeric;ratio numeric;fleet numeric;counts jsonb;available_people jsonb;entry jsonb;shift_id text;minimum integer;
begin
 if not escala_private.has_access(p_unit,'ESCALA_MANAGE') then raise exception 'FORBIDDEN';end if;
 state=escala_private.vacations_state(p_unit,p_year);cfg=state->'warehouse'->'config';
 if jsonb_typeof(entries) is distinct from 'array' or jsonb_array_length(entries) not between 1 and 300 or (select count(*)<>count(distinct value->>'staff_id') from jsonb_array_elements(entries)) or (select count(*)<>count(distinct value->>'id') from jsonb_array_elements(entries)) then raise exception 'VACATION_PLAN_INVALID';end if;
 for v in select value from jsonb_array_elements(entries) loop
  select value into p from jsonb_array_elements(state->'staff') where value->>'id'=v->>'staff_id';
  if p is null or p->>'status'<>'ACTIVE' or coalesce(v->>'status','')<>'DRAFT' or coalesce(v->>'id','')='' or (v->>'starts_on')::date<make_date(p_year,1,1) or (v->>'ends_on')::date>make_date(p_year,12,31) or (v->>'starts_on')::date<(now() at time zone 'America/Sao_Paulo')::date+30 or (v->>'ends_on')::date-(v->>'starts_on')::date+1 not in(15,20,30) or extract(isodow from (v->>'starts_on')::date)>3 then raise exception 'VACATION_PLAN_INVALID';end if;
  if exists(select 1 from jsonb_array_elements(state->'vacations') x where x->>'staff_id'=v->>'staff_id' and x->>'status'<>'CANCELLED') or exists(select 1 from jsonb_array_elements(state->'holidays') h where (h->>'enabled')::boolean and h->>'kind'<>'OPTIONAL' and (h->>'date')::date between (v->>'starts_on')::date and (v->>'starts_on')::date+2) then raise exception 'VACATION_PLAN_CHANGED';end if;
 end loop;
 select min((value->>'starts_on')::date),max((value->>'ends_on')::date) into first_day,last_day from jsonb_array_elements(entries);
 for day in select generate_series(first_day,last_day,'1 day')::date loop
  if not exists(select 1 from jsonb_array_elements(entries) x where day between (x->>'starts_on')::date and (x->>'ends_on')::date) then continue;end if;
  select coalesce(jsonb_agg(candidate),'[]') into available_people from jsonb_array_elements(state->'staff') candidate where candidate->>'status'<>'LEAVE' and not (candidate->>'status'='VACATION' and (nullif(candidate->>'vacation_start','') is null or day>=(candidate->>'vacation_start')::date and (nullif(candidate->>'vacation_end','') is null or day<=(candidate->>'vacation_end')::date))) and candidate->>'job'!~*'intermitente' and not exists(select 1 from jsonb_array_elements((state->'vacations')||entries) x where x->>'staff_id'=candidate->>'id' and x->>'status'<>'CANCELLED' and day between (x->>'starts_on')::date and (x->>'ends_on')::date) and not exists(select 1 from jsonb_array_elements(state->'unavailable') u where u->>'staff_id'=candidate->>'id' and day between (u->>'starts_on')::date and (u->>'ends_on')::date);
  select value into m from jsonb_array_elements(coalesce(state->'forecast'->'months','[]')) where (value->>'month')::int=extract(month from day);
  for p in select value from jsonb_array_elements(state->'staff') x where exists(select 1 from jsonb_array_elements(entries) requested where requested->>'staff_id'=x->>'id' and day between (requested->>'starts_on')::date and (requested->>'ends_on')::date) loop
   if m is null then raise exception 'VACATION_PLAN_CAPACITY';end if;
   if translate(lower(p->>'area'),'áãâéêíóôõúç','aaaeeiooouc')='entrega' then
    if p->>'job'~*'intermitente' or p->>'job'!~*'^(motorista|ajudante)' then raise exception 'VACATION_PLAN_CAPACITY';end if;
    role=case when p->>'job'~*'^motorista' then 'motorista' else 'ajudante' end;
    fleet=case when m->>'mode'='PLANNED' then (m->>'planned_fleet')::numeric else ceil(((m->>'beer_hl')::numeric+(m->>'nab_hl')::numeric+(m->>'market_hl')::numeric-(m->>'counter_hl')::numeric)/(m->>'working_days')::numeric/(m->>'productivity_hl')::numeric-0.000000001) end;
    need=ceil((fleet+(m->>'reserve_drivers')::numeric)*case when role='ajudante' then (m->>'helper_factor')::numeric else 1 end-0.000000001);
    if (select count(*) from jsonb_array_elements(available_people) x where translate(lower(x->>'area'),'áãâéêíóôõúç','aaaeeiooouc')='entrega' and lower(x->>'job') like role||'%')<need then raise exception 'VACATION_PLAN_CAPACITY';end if;
   else
    if cfg is null or cfg='null'::jsonb then raise exception 'VACATION_PLAN_CAPACITY';end if;
    role=case when p->>'job'~*'conferente' then 'CHECKER' when p->>'job'~*'empilh' then 'FORKLIFT' when p->>'job'~*'ajudante' then 'WAREHOUSE_HELPER' else null end;
    if role is null then raise exception 'VACATION_PLAN_CAPACITY';end if;
    shift_id=coalesce(state->'warehouse_context'->'people'->(p->>'person_id')->>'base_shift',case when role='WAREHOUSE_HELPER' then state->'warehouse_context'->>'helper_shift' end,'UNASSIGNED');
    if shift_id='UNASSIGNED' or role='CHECKER' and shift_id='CHECK_AM' and extract(isodow from (select (requested->>'starts_on')::date from jsonb_array_elements(entries) requested where requested->>'staff_id'=p->>'id'))=1 then raise exception 'VACATION_PLAN_CAPACITY';end if;
    select value into wm from jsonb_array_elements(cfg->'months') where (value->>'month')::int=extract(month from day);
    ratio=((m->>'beer_hl')::numeric+(m->>'nab_hl')::numeric+(m->>'market_hl')::numeric+(wm->>'extra_hl')::numeric)/(wm->>'working_days')::numeric/(cfg->>'reference_daily_hl')::numeric;
    select greatest(ceil((r->>'reference_staff')::numeric*ratio-0.000000001),(r->>'minimum')::int,coalesce((select sum((c->>'minimum')::int) from jsonb_array_elements(cfg->'coverage') c where c->>'role'=role),0)) into need from jsonb_array_elements(cfg->'roles') r where r->>'role'=role;
    select (c->>'minimum')::int into minimum from jsonb_array_elements(cfg->'coverage') c where c->>'role'=role and c->>'shift_id'=shift_id;
    if need is null or minimum is null then raise exception 'VACATION_PLAN_CAPACITY';end if;
    select jsonb_build_object('total',count(*),'shift',count(*) filter(where coalesce(state->'warehouse_context'->'people'->(x->>'person_id')->>'base_shift',case when role='WAREHOUSE_HELPER' then state->'warehouse_context'->>'helper_shift' end,'UNASSIGNED')=shift_id)) into counts from jsonb_array_elements(available_people) x where translate(lower(x->>'area'),'áãâéêíóôõúç','aaaeeiooouc')='armazem' and case when x->>'job'~*'conferente' then 'CHECKER' when x->>'job'~*'empilh' then 'FORKLIFT' when x->>'job'~*'ajudante' then 'WAREHOUSE_HELPER' end=role;
    if (counts->>'total')::int<need or (counts->>'shift')::int<minimum then raise exception 'VACATION_PLAN_CAPACITY';end if;
    for entry in select value from jsonb_array_elements(cfg->'equipment') loop if (entry->>'reference_units')::int=0 or ceil((entry->>'reference_units')::numeric*ratio/((entry->>'availability')::numeric/100)-0.000000001)>(entry->>'available')::int then raise exception 'VACATION_PLAN_CAPACITY';end if;end loop;
   end if;
  end loop;
 end loop;
end;$$;

create function escala_private.vacations_command(p_unit text,p_year integer,p_action text,p_id uuid,p_revision integer,p_payload jsonb,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare prior public.escala_audit;row public.escala_warehouse_capacity;fingerprint text;result jsonb;entry jsonb;items jsonb:='[]';idx integer:=0;state jsonb;permission text;
begin
 if p_action is null then raise exception 'VACATION_INVALID';end if;
 if p_action not in('WAREHOUSE','PLAN') then return escala_private.vacations_command_base(p_unit,p_year,p_action,p_id,p_revision,p_payload,p_request_id);end if;
 permission=case when p_action='WAREHOUSE' then 'ESCALA_CONFIG' else 'ESCALA_MANAGE' end;
 if not escala_private.has_access(p_unit,permission) or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'FORBIDDEN';end if;
 if p_year is null or p_year not between 2020 and 2100 or p_request_id is null or p_revision is null or p_revision<0 or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>500000 then raise exception 'VACATION_INVALID';end if;
 perform pg_advisory_xact_lock(hashtextextended('vacations|'||p_unit,0));
 fingerprint=md5(jsonb_build_object('year',p_year,'action',p_action,'id',p_id,'revision',p_revision,'data',p_payload)::text);
 select * into prior from public.escala_audit where unit=p_unit and request_id=p_request_id;
 if found then if prior.request_hash<>fingerprint or prior.actor_id<>auth.uid() then raise exception 'VACATION_REQUEST_CONFLICT';end if;return prior.result;end if;
 if p_action='WAREHOUSE' then
  perform escala_private.vacation_capacity_config(p_payload->'config');
  select * into row from public.escala_warehouse_capacity where unit=p_unit and year=p_year for update;
  if coalesce(row.revision,0)<>p_revision then raise exception 'VACATION_VERSION_CONFLICT';end if;
  insert into public.escala_warehouse_capacity(unit,year,config,updated_by) values(p_unit,p_year,p_payload->'config',auth.uid()) on conflict(unit,year) do update set config=excluded.config,updated_by=auth.uid(),updated_at=now(),revision=escala_warehouse_capacity.revision+1 returning to_jsonb(escala_warehouse_capacity.*) into result;
 else
  state=escala_private.vacations_state(p_unit,p_year);
  if coalesce(p_payload->>'planning_token','')<>state->>'planning_token' then raise exception 'VACATION_PLAN_CHANGED';end if;
  perform escala_private.vacation_plan_check(p_unit,p_year,p_payload->'periods');
  for entry in select value from jsonb_array_elements(p_payload->'periods') loop
   -- RH nunca é inferido pelo gerador. Apenas rascunhos novos são aceitos.
   if exists(select 1 from public.escala_vacations where id=(entry->>'id')::uuid) then raise exception 'VACATION_PLAN_CHANGED';end if;
   idx=idx+1;
   items=items||jsonb_build_array(escala_private.vacations_command_base(p_unit,p_year,'SAVE',(entry->>'id')::uuid,0,entry||jsonb_build_object('status','DRAFT','accrual_start',null,'accrual_end',null,'notice_date',null,'entitlement_days',30,'sold_days',0,'split_agreed',false),md5(p_request_id::text||':'||idx)::uuid));
  end loop;
  result=jsonb_build_object('saved',idx,'periods',items);
 end if;
 insert into public.escala_audit(unit,action,record_id,actor_id,actor_name,reason,"before","after",request_id,request_hash,result) values(p_unit,'VACATION_'||p_action,p_id,auth.uid(),coalesce((select name from public.profiles where id=auth.uid()),'Usuário'),'Planejamento de férias',case when p_action='WAREHOUSE' then to_jsonb(row) end,result,p_request_id,fingerprint,result);
 return result;
end;$$;
create or replace function public.escala_vacations_state(p_unit text,p_year integer) returns jsonb language sql stable security invoker set search_path='' as $$select escala_private.vacations_state(p_unit,p_year);$$;
create or replace function public.escala_vacations_command(p_unit text,p_year integer,p_action text,p_id uuid,p_revision integer,p_payload jsonb,p_request_id uuid) returns jsonb language sql security invoker set search_path='' as $$select escala_private.vacations_command(p_unit,p_year,p_action,p_id,p_revision,p_payload,p_request_id);$$;
revoke all on function escala_private.vacations_state(text,integer),escala_private.vacations_command(text,integer,text,uuid,integer,jsonb,uuid),escala_private.vacation_capacity_config(jsonb),escala_private.vacation_plan_check(text,integer,jsonb) from public,anon,authenticated;
grant execute on function escala_private.vacations_state(text,integer),escala_private.vacations_command(text,integer,text,uuid,integer,jsonb,uuid) to authenticated;

-- Quantidades informadas pela gestão para a Matriz. Não replica estoque para a Filial.
insert into public.escala_warehouse_capacity(unit,year,config)
select f.unit,f.year,jsonb_build_object(
 'reference_daily_hl',(select max(((m->>'beer_hl')::numeric+(m->>'nab_hl')::numeric+(m->>'market_hl')::numeric)/(m->>'working_days')::numeric) from jsonb_array_elements(f.months) m),
 'roles',(select jsonb_agg(jsonb_build_object('role',r.role,'reference_staff',(select count(*) from public.escala_staff s join public.staff_people p on p.id=s.person_id and p.active join public.staff_people_units u on u.person_id=p.id and u.unit=s.unit where s.unit=f.unit and s.deleted_at is null and s.status<>'INACTIVE' and p.area='Armazém' and p.job!~*'intermitente' and case when p.job~*'conferente' then 'CHECKER' when p.job~*'empilh' then 'FORKLIFT' when p.job~*'ajudante' then 'WAREHOUSE_HELPER' end=r.role),'minimum',1)) from (values('CHECKER'),('FORKLIFT'),('WAREHOUSE_HELPER')) r(role)),
 'coverage',coalesce((select jsonb_agg(jsonb_build_object('role',role,'shift_id',shift_id,'minimum',1)) from(select distinct case when p.job~*'conferente' then 'CHECKER' when p.job~*'empilh' then 'FORKLIFT' else 'WAREHOUSE_HELPER' end role,coalesce(w.config->'people'->p.id::text->>'base_shift',case when p.job~*'ajudante' then w.config->>'helper_shift' end,'UNASSIGNED') shift_id from public.escala_staff s join public.staff_people p on p.id=s.person_id and p.active join public.staff_people_units u on u.person_id=p.id and u.unit=s.unit left join public.escala_warehouse_settings w on w.unit=s.unit where s.unit=f.unit and s.deleted_at is null and s.status<>'INACTIVE' and p.area='Armazém' and p.job~*'(conferente|empilh|ajudante)' and p.job!~*'intermitente') c),'[]'::jsonb),
 'equipment',jsonb_build_array(jsonb_build_object('id','FORKLIFT','available',2,'reference_units',2,'availability',100),jsonb_build_object('id','PALLET','available',4,'reference_units',4,'availability',100)),
 'months',(select jsonb_agg(jsonb_build_object('month',m->'month','extra_hl',0,'working_days',m->'working_days') order by (m->>'month')::int) from jsonb_array_elements(f.months) m),
 'notes','Estimativa inicial pelo quadro atual e pico de volume diário. Equipamentos informados: 2 empilhadeiras e 4 paleteiras. Validar capacidade real e cobertura por turno.')
from public.escala_vacation_forecasts f where f.unit='Matriz Caicó' and f.year=2027;
notify pgrst,'reload schema';
commit;
