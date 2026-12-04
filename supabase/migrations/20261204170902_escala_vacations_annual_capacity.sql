-- Férias anuais e premissas de dimensionamento. O arquivo comercial é carregado
-- separadamente por unidade, nunca publicado como ativo estático do site.
begin;
create table public.escala_vacation_forecasts(
 unit text not null references public.units(name),year integer not null check(year between 2020 and 2100),
 months jsonb not null check(jsonb_typeof(months)='array' and jsonb_array_length(months)=12),source jsonb,
 revision integer not null default 1,updated_at timestamptz not null default now(),updated_by uuid references public.profiles(id),primary key(unit,year)
);
create table public.escala_vacations(
 id uuid primary key default gen_random_uuid(),unit text not null references public.units(name),staff_id uuid not null,
 starts_on date not null,ends_on date not null,status text not null default 'DRAFT' check(status in('DRAFT','CONFIRMED','CANCELLED')),
 accrual_start date,accrual_end date,entitlement_days integer not null default 30 check(entitlement_days in(12,18,24,30)),sold_days integer not null default 0 check(sold_days>=0 and sold_days<=entitlement_days/3),
 notice_date date,split_agreed boolean not null default false,notes text not null default '' check(length(notes)<=2000),
 revision integer not null default 1,created_by uuid references public.profiles(id),updated_by uuid references public.profiles(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key(unit,staff_id) references public.escala_staff(unit,id),check(ends_on-starts_on between 4 and 29),check(accrual_end is null or accrual_start is not null and accrual_end>=accrual_start)
);
create index escala_vacations_period on public.escala_vacations(unit,starts_on,ends_on) where status<>'CANCELLED';
create index escala_vacations_person on public.escala_vacations(staff_id,accrual_start,accrual_end);
alter table public.escala_vacation_forecasts enable row level security;
alter table public.escala_vacations enable row level security;
revoke all on public.escala_vacation_forecasts,public.escala_vacations from public,anon,authenticated;
grant select on public.escala_vacation_forecasts,public.escala_vacations to authenticated;
create policy vacation_forecast_read on public.escala_vacation_forecasts for select to authenticated using(escala_private.has_access(unit));
create policy vacation_read on public.escala_vacations for select to authenticated using(escala_private.has_access(unit));

create function escala_private.vacation_unavailability_guard() returns trigger language plpgsql set search_path='' as $$
declare v public.escala_vacations;
begin
 select * into v from public.escala_vacations where id=old.id and status='CONFIRMED';
 if found then
  if tg_op='DELETE' then raise exception 'VACATION_USE_MODULE';end if;
  if new.cancelled_at is not null or new.unit is distinct from v.unit or new.staff_id is distinct from v.staff_id or new.team_id is not null or new.starts_on is distinct from v.starts_on or new.ends_on is distinct from v.ends_on then raise exception 'VACATION_USE_MODULE';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
revoke all on function escala_private.vacation_unavailability_guard() from public,anon,authenticated;
create trigger vacation_unavailability_guard before update or delete on public.escala_unavailable for each row execute function escala_private.vacation_unavailability_guard();

create function escala_private.vacations_state(p_unit text,p_year integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not escala_private.has_access(p_unit) or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'FORBIDDEN';end if;
 if p_year not between 2020 and 2100 then raise exception 'VACATION_INVALID';end if;
 return jsonb_build_object(
 'forecast',(select to_jsonb(f) from public.escala_vacation_forecasts f where unit=p_unit and year=p_year),
 'staff',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('area',p.area) order by p.name) from public.escala_staff s join public.staff_people p on p.id=s.person_id and p.active join public.staff_people_units u on u.person_id=p.id and u.unit=p_unit where s.unit=p_unit and s.deleted_at is null and s.status<>'INACTIVE' and translate(lower(p.area),'áãâéêíóôõúç','aaaeeiooouc') in('entrega','armazem')),'[]'),
 'vacations',coalesce((select jsonb_agg(to_jsonb(v) order by starts_on) from public.escala_vacations v where v.unit=p_unit and v.starts_on<=make_date(p_year,12,31) and v.ends_on>=make_date(p_year,1,1)),'[]'),
 'unavailable',coalesce((select jsonb_agg(to_jsonb(u)) from public.escala_unavailable u where u.unit=p_unit and u.cancelled_at is null and u.starts_on<=make_date(p_year,12,31) and u.ends_on>=make_date(p_year,1,1)),'[]'),
 'holidays',coalesce((select jsonb_agg(to_jsonb(h)) from public.escala_holidays h where h.unit=p_unit and h.date between make_date(p_year-1,12,1) and make_date(p_year+1,2,1)),'[]'));
end;$$;

create function escala_private.vacations_command(p_unit text,p_year integer,p_action text,p_id uuid,p_revision integer,p_payload jsonb,p_request_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare old public.escala_vacations;v public.escala_vacations;forecast public.escala_vacation_forecasts;person public.escala_staff;prior public.escala_audit;result jsonb;fingerprint text;actor text;entry jsonb;count_periods integer;total_days integer;longest integer;deadline date;changed_from date;changed_to date;permission text;
begin
 permission=case p_action when 'FORECAST' then 'ESCALA_CONFIG' when 'CONFIRM' then 'ESCALA_APPROVE' else 'ESCALA_MANAGE' end;
 if not escala_private.has_access(p_unit,permission) or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'FORBIDDEN';end if;
 if p_year is null or p_year not between 2020 and 2100 or p_revision is null or p_revision<0 or p_request_id is null or p_action is null or p_action not in('FORECAST','SAVE','CONFIRM','CANCEL') or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>200000 then raise exception 'VACATION_INVALID';end if;
 fingerprint=md5(jsonb_build_object('year',p_year,'action',p_action,'id',p_id,'revision',p_revision,'data',p_payload)::text);
 perform pg_advisory_xact_lock(hashtextextended('vacations|'||p_unit,0));
 select * into prior from public.escala_audit where unit=p_unit and request_id=p_request_id;
 if found then if prior.request_hash<>fingerprint or prior.actor_id<>auth.uid() then raise exception 'VACATION_REQUEST_CONFLICT';end if;return prior.result;end if;
 select name into actor from public.profiles where id=auth.uid();
 if p_action='FORECAST' then
  if jsonb_typeof(p_payload->'months') is distinct from 'array' or jsonb_array_length(p_payload->'months')<>12 then raise exception 'VACATION_CAPACITY_INVALID';end if;
  if (select count(distinct value->>'month') from jsonb_array_elements(p_payload->'months'))<>12 then raise exception 'VACATION_CAPACITY_INVALID';end if;
  for entry in select value from jsonb_array_elements(p_payload->'months') loop
   if (entry->>'month')::int not between 1 and 12 or coalesce(entry->>'mode','') not in('VOLUME','PLANNED') or
    exists(select 1 from unnest(array['beer_hl','nab_hl','market_hl','counter_hl','working_days','productivity_hl','planned_fleet','helper_factor','reserve_drivers']) field where coalesce(entry->>field,'')!~'^[0-9]+(\.[0-9]+)?$') then raise exception 'VACATION_CAPACITY_INVALID';end if;
   if (entry->>'working_days')::numeric not between 1 and 31 or (entry->>'working_days')::numeric<>trunc((entry->>'working_days')::numeric) or (entry->>'productivity_hl')::numeric not between 0.01 and 100000 or (entry->>'helper_factor')::numeric not between 0.01 and 20 or (entry->>'planned_fleet')::numeric>1000 or (entry->>'reserve_drivers')::numeric>1000 or (entry->>'beer_hl')::numeric+(entry->>'nab_hl')::numeric+(entry->>'market_hl')::numeric>100000000 or (entry->>'counter_hl')::numeric>(entry->>'beer_hl')::numeric+(entry->>'nab_hl')::numeric+(entry->>'market_hl')::numeric then raise exception 'VACATION_CAPACITY_INVALID';end if;
  end loop;
  select * into forecast from public.escala_vacation_forecasts where unit=p_unit and year=p_year for update;
  if coalesce(forecast.revision,0)<>p_revision then raise exception 'VACATION_VERSION_CONFLICT';end if;
  insert into public.escala_vacation_forecasts(unit,year,months,updated_by) values(p_unit,p_year,(select jsonb_agg(value order by (value->>'month')::int) from jsonb_array_elements(p_payload->'months')),auth.uid()) on conflict(unit,year) do update set months=excluded.months,revision=escala_vacation_forecasts.revision+1,updated_by=auth.uid(),updated_at=now() returning to_jsonb(escala_vacation_forecasts.*) into result;
 else
  select * into old from public.escala_vacations where unit=p_unit and id=p_id for update;
  if coalesce(old.revision,0)<>p_revision or (p_action in('CONFIRM','CANCEL') and old.id is null) then raise exception 'VACATION_VERSION_CONFLICT';end if;
  if p_action='SAVE' then
   v.id=coalesce(p_id,gen_random_uuid());v.unit=p_unit;v.staff_id=(p_payload->>'staff_id')::uuid;v.starts_on=(p_payload->>'starts_on')::date;v.ends_on=(p_payload->>'ends_on')::date;v.status=coalesce(p_payload->>'status','DRAFT');v.accrual_start=nullif(p_payload->>'accrual_start','')::date;v.accrual_end=nullif(p_payload->>'accrual_end','')::date;v.entitlement_days=(p_payload->>'entitlement_days')::int;v.sold_days=coalesce((p_payload->>'sold_days')::int,0);v.notice_date=nullif(p_payload->>'notice_date','')::date;v.split_agreed=coalesce((p_payload->>'split_agreed')::boolean,false);v.notes=coalesce(p_payload->>'notes','');
   if v.status not in('DRAFT','CONFIRMED') or v.staff_id is null or v.starts_on is null or v.ends_on is null or v.ends_on-v.starts_on not between 4 and 29 or v.ends_on<make_date(p_year,1,1) or v.starts_on>make_date(p_year,12,31) or v.entitlement_days not in(12,18,24,30) or v.sold_days<0 or v.sold_days>v.entitlement_days/3 or length(v.notes)>2000 or (v.accrual_end is not null and (v.accrual_start is null or v.accrual_end<v.accrual_start)) then raise exception 'VACATION_INVALID';end if;
  else v=old;v.status=case p_action when 'CONFIRM' then 'CONFIRMED' else 'CANCELLED' end;end if;
  if (v.status='CONFIRMED' or old.status='CONFIRMED') and not escala_private.has_access(p_unit,'ESCALA_APPROVE') then raise exception 'FORBIDDEN';end if;
  select * into person from public.escala_staff s where s.unit=p_unit and s.id=v.staff_id and (p_action='CANCEL' or s.deleted_at is null and s.status<>'INACTIVE' and exists(select 1 from public.staff_people p join public.staff_people_units u on u.person_id=p.id and u.unit=p_unit where p.id=s.person_id and p.active and translate(lower(p.area),'áãâéêíóôõúç','aaaeeiooouc') in('entrega','armazem')));
  if person.id is null then raise exception 'VACATION_PERSON';end if;
  if v.status<>'CANCELLED' then
   if exists(select 1 from public.escala_vacations x join public.escala_staff s on s.id=x.staff_id where x.id<>v.id and x.status<>'CANCELLED' and (x.staff_id=v.staff_id or person.person_id is not null and s.person_id=person.person_id) and x.starts_on<=v.ends_on and x.ends_on>=v.starts_on) or exists(select 1 from public.escala_unavailable u where u.unit=p_unit and u.staff_id=v.staff_id and u.id<>v.id and u.cancelled_at is null and u.starts_on<=v.ends_on and u.ends_on>=v.starts_on) then raise exception 'VACATION_OVERLAP';end if;
  end if;
  if v.status='CONFIRMED' then
   if v.accrual_start is null or v.accrual_end is null or v.accrual_end>=v.starts_on then raise exception 'VACATION_ACCRUAL_REQUIRED';end if;
   if v.notice_date is null or v.notice_date>(now() at time zone 'America/Sao_Paulo')::date or v.starts_on-v.notice_date<30 then raise exception 'VACATION_NOTICE';end if;
   if exists(select 1 from generate_series(1,2) i where extract(dow from v.starts_on+i)=0) or exists(select 1 from public.escala_holidays h where h.unit=p_unit and h.enabled and h.kind<>'OPTIONAL' and h.date between v.starts_on+1 and v.starts_on+2) then raise exception 'VACATION_START';end if;
   deadline=(v.accrual_end+interval '1 year')::date;if v.ends_on>deadline then raise exception 'VACATION_DEADLINE';end if;
   select count(*)+1,coalesce(sum(ends_on-starts_on+1),0)+(v.ends_on-v.starts_on+1),greatest(coalesce(max(ends_on-starts_on+1),0),v.ends_on-v.starts_on+1) into count_periods,total_days,longest from public.escala_vacations x where x.staff_id=v.staff_id and x.id<>v.id and x.status<>'CANCELLED' and x.accrual_start=v.accrual_start and x.accrual_end=v.accrual_end;
   if count_periods>3 or total_days+v.sold_days>v.entitlement_days or count_periods>1 and (not v.split_agreed or longest<14 and (count_periods=3 or v.entitlement_days-v.sold_days-total_days<14)) or exists(select 1 from public.escala_vacations x where x.staff_id=v.staff_id and x.id<>v.id and x.status<>'CANCELLED' and x.accrual_start=v.accrual_start and x.accrual_end=v.accrual_end and (x.entitlement_days<>v.entitlement_days or x.sold_days<>v.sold_days)) then raise exception 'VACATION_BALANCE';end if;
  end if;
  if v.status='CONFIRMED' or old.status='CONFIRMED' then
   changed_from=least(v.starts_on,coalesce(old.starts_on,v.starts_on));changed_to=greatest(v.ends_on,coalesce(old.ends_on,v.ends_on));
   if exists(select 1 from public.escala_months m where m.unit=p_unit and m.status<>'DRAFT' and m.month<=changed_to and m.month+interval '1 month'>changed_from) or exists(select 1 from public.escala_days d join public.escala_duties a on a.day_id=d.id where d.unit=p_unit and d.date between changed_from and changed_to and (d.locked or a.completed) and exists(select 1 from jsonb_array_elements(a.members) p where p->>'id'=v.staff_id::text)) or exists(select 1 from public.escala_warehouse_months m where m.unit=p_unit and m.month<=changed_to and m.month+interval '1 month'>changed_from and (m.status<>'DRAFT' or exists(select 1 from jsonb_array_elements(m.days) d cross join lateral jsonb_array_elements(d->'people') p where (d->>'date')::date between changed_from and changed_to and p->'person'->>'id'=person.person_id::text and (coalesce((d->>'locked')::boolean,false) or coalesce((p->>'completed')::boolean,false))))) then raise exception 'VACATION_APPROVED_CALENDAR';end if;
  end if;
  insert into public.escala_vacations(id,unit,staff_id,starts_on,ends_on,status,accrual_start,accrual_end,entitlement_days,sold_days,notice_date,split_agreed,notes,created_by,updated_by) values(v.id,p_unit,v.staff_id,v.starts_on,v.ends_on,v.status,v.accrual_start,v.accrual_end,v.entitlement_days,v.sold_days,v.notice_date,v.split_agreed,v.notes,auth.uid(),auth.uid()) on conflict(id) do update set starts_on=excluded.starts_on,ends_on=excluded.ends_on,status=excluded.status,accrual_start=excluded.accrual_start,accrual_end=excluded.accrual_end,entitlement_days=excluded.entitlement_days,sold_days=excluded.sold_days,notice_date=excluded.notice_date,split_agreed=excluded.split_agreed,notes=excluded.notes,updated_by=auth.uid(),updated_at=now(),revision=escala_vacations.revision+1 where escala_vacations.unit=p_unit and escala_vacations.staff_id=excluded.staff_id returning to_jsonb(escala_vacations.*) into result;
  if result is null then raise exception 'VACATION_PERSON';end if;
  if v.status='CONFIRMED' then insert into public.escala_unavailable(id,unit,staff_id,starts_on,ends_on,reason) values(v.id,p_unit,v.staff_id,v.starts_on,v.ends_on,'Férias confirmadas') on conflict(id) do update set starts_on=excluded.starts_on,ends_on=excluded.ends_on,cancelled_at=null,reason=excluded.reason,revision=escala_unavailable.revision+1,updated_at=now() where escala_unavailable.unit=p_unit;else update public.escala_unavailable set cancelled_at=now(),revision=revision+1,updated_at=now() where unit=p_unit and id=v.id and cancelled_at is null;end if;
 end if;
 insert into public.escala_audit(unit,action,record_id,actor_id,actor_name,reason,"before","after",request_id,request_hash,result) values(p_unit,'VACATION_'||p_action,p_id,auth.uid(),coalesce(actor,'Usuário'),coalesce(p_payload->>'notes',''),case when p_action='FORECAST' then to_jsonb(forecast) else to_jsonb(old) end,result,p_request_id,fingerprint,result);
 return result;
end;$$;
create function public.escala_vacations_state(p_unit text,p_year integer) returns jsonb language sql stable security invoker set search_path='' as $$select escala_private.vacations_state(p_unit,p_year);$$;
create function public.escala_vacations_command(p_unit text,p_year integer,p_action text,p_id uuid,p_revision integer,p_payload jsonb,p_request_id uuid) returns jsonb language sql security invoker set search_path='' as $$select escala_private.vacations_command(p_unit,p_year,p_action,p_id,p_revision,p_payload,p_request_id);$$;
revoke all on function public.escala_vacations_state(text,integer),public.escala_vacations_command(text,integer,text,uuid,integer,jsonb,uuid),escala_private.vacations_state(text,integer),escala_private.vacations_command(text,integer,text,uuid,integer,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.escala_vacations_state(text,integer),public.escala_vacations_command(text,integer,text,uuid,integer,jsonb,uuid),escala_private.vacations_state(text,integer),escala_private.vacations_command(text,integer,text,uuid,integer,jsonb,uuid) to authenticated;

-- O Armazém usa IDs do Cadastro de Equipes; as indisponibilidades usam a
-- inscrição dessa pessoa na Escala. Mantém os dois identificadores sem recriar pessoas.
do $$declare definition text;old_check text;new_check text;begin
 if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid='escala_private.warehouse_people(text)'::regprocedure)<>'b74ff553685df83e7ea497fd99f9847d' or (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid='escala_private.warehouse_command(text,text,integer,jsonb,uuid)'::regprocedure)<>'32775db4d89d4ab9c0c5bc9d07254009' then raise exception 'VACATION_WAREHOUSE_SOURCE_CHANGED';end if;
 definition=pg_get_functiondef('escala_private.warehouse_people(text)'::regprocedure);
 definition=replace(definition,'''vacation_end'',e.vacation_end)','''vacation_end'',e.vacation_end,''unavailable'',coalesce((select jsonb_agg(jsonb_build_object(''starts_on'',x.starts_on,''ends_on'',x.ends_on,''reason'',x.reason)) from public.escala_unavailable x where x.unit=p_unit and x.staff_id=e.id and x.cancelled_at is null),''[]''::jsonb))');
 execute definition;
 old_check=$check$person->>'status'='LEAVE' or person->>'status'='VACATION' and (person->>'vacation_start' is null or (person->>'vacation_start')::date<=v_date and (person->>'vacation_end' is null or (person->>'vacation_end')::date>=v_date))$check$;
 new_check='('||old_check||') or exists(select 1 from jsonb_array_elements(coalesce(person->''unavailable'',''[]''::jsonb)) x where (x->>''starts_on'')::date<=v_date and (x->>''ends_on'')::date>=v_date)';
 definition=pg_get_functiondef('escala_private.warehouse_command(text,text,integer,jsonb,uuid)'::regprocedure);
 if (length(definition)-length(replace(definition,old_check,'')))/length(old_check)<>2 then raise exception 'VACATION_WAREHOUSE_CHECK_CHANGED';end if;
 execute replace(definition,old_check,new_check);
end;$$;
notify pgrst,'reload schema';
commit;
