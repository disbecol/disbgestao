begin;
-- Admission is optional source data, never inferred from a vacation request.
alter table public.staff_people add column admission_date date;
-- Preserve the work/rest evidence captured before vacation planning makes the
-- same dates unavailable. Existing records deliberately remain without proof.
alter table public.escala_vacations add column start_context jsonb check(start_context is null or jsonb_typeof(start_context)='array' and jsonb_array_length(start_context) between 3 and 32 and pg_column_size(start_context)<12000);

do $migration$
declare src text;old text;replacement text;
begin
 src:=pg_get_functiondef('public.staff_directory_save(text,uuid,integer,jsonb)'::regprocedure);
 old:=' select array_agg(distinct btrim(value)) into unit_list';
 replacement:=$part$
 if p_payload?'admission_date' and p_payload->'admission_date'<>'null'::jsonb then
  begin
   if jsonb_typeof(p_payload->'admission_date')<>'string' or p_payload->>'admission_date'!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or (p_payload->>'admission_date')::date::text<>p_payload->>'admission_date' or coalesce((p_payload->>'active')::boolean,true) and (p_payload->>'admission_date')::date>(now() at time zone 'America/Sao_Paulo')::date then raise exception 'STAFF_ADMISSION_DATE_INVALID';end if;
  exception when others then raise exception 'STAFF_ADMISSION_DATE_INVALID';end;
 end if;
 select array_agg(distinct btrim(value)) into unit_list$part$;
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_ADMISSION_SAVE_BASE';end if;src:=replace(src,old,replacement);
 old:='notes=coalesce(p_payload->>''notes'',''''),revision=revision+1';replacement:='notes=coalesce(p_payload->>''notes'',''''),admission_date=case when p_payload?''admission_date'' then (p_payload->>''admission_date'')::date else admission_date end,revision=revision+1';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_ADMISSION_UPDATE_BASE';end if;src:=replace(src,old,replacement);
 old:='insert into staff_people(name,job,area,active,notes) values(';replacement:='insert into staff_people(name,job,area,active,admission_date,notes) values(';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_ADMISSION_INSERT_BASE';end if;src:=replace(src,old,replacement);
 old:='coalesce((p_payload->>''active'')::boolean,true),coalesce(p_payload->>''notes'','''')) returning';replacement:='coalesce((p_payload->>''active'')::boolean,true),(p_payload->>''admission_date'')::date,coalesce(p_payload->>''notes'','''')) returning';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_ADMISSION_INSERT_VALUE_BASE';end if;
 execute replace(src,old,replacement);
end;$migration$;

create function escala_private.has_planned_vacation(p_unit text,p_staff uuid,p_date date) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.escala_vacations v where v.unit=p_unit and v.staff_id=p_staff and v.status in('DRAFT','CONFIRMED') and p_date between v.starts_on and v.ends_on);
$$;
create function escala_private.person_has_planned_vacation(p_unit text,p_person uuid,p_date date) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.escala_vacations v join public.escala_staff s on s.id=v.staff_id and s.unit=v.unit where v.unit=p_unit and s.person_id=p_person and v.status in('DRAFT','CONFIRMED') and p_date between v.starts_on and v.ends_on);
$$;
create function escala_private.person_vacations(p_unit text,p_staff uuid) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'starts_on',starts_on,'ends_on',ends_on,'status',status) order by starts_on,id),'[]') from public.escala_vacations where unit=p_unit and staff_id=p_staff and status in('DRAFT','CONFIRMED');
$$;
create function escala_private.vacation_staff(p_unit text,rows jsonb) returns jsonb
language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(row||jsonb_build_object('admission_date',p.admission_date,'vacations',escala_private.person_vacations(p_unit,s.id)) order by ord),'[]') from jsonb_array_elements(rows) with ordinality e(row,ord) join public.escala_staff s on s.unit=p_unit and s.id=(row->>'id')::uuid left join public.staff_people p on p.id=s.person_id;
$$;
revoke all on function escala_private.has_planned_vacation(text,uuid,date),escala_private.person_has_planned_vacation(text,uuid,date),escala_private.person_vacations(text,uuid),escala_private.vacation_staff(text,jsonb) from public,anon,authenticated;

-- A vacation start is checked against that person's calendar, not the generic
-- weekday name. Unknown rotating dates remain unknown until a schedule exists.
create function escala_private.vacation_rest_day(p_unit text,p_staff uuid,p_date date) returns jsonb
language plpgsql stable set search_path=public,pg_temp as $$
declare staff public.escala_staff;area text;row jsonb;cfg jsonb;pattern jsonb;cell jsonb;shift jsonb;proof jsonb;fixed uuid;cycle integer;anchor date;source text;mode text;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 select * into staff from public.escala_staff s where s.unit=p_unit and s.id=p_staff;
 if staff.id is null then raise exception 'VACATION_PERSON';end if;
 select translate(lower(p.area),'áãâéêíóôõúç','aaaeeiooouc') into area from public.staff_people p where p.id=staff.person_id;
 if exists(select 1 from public.escala_holidays h where h.unit=p_unit and h.date=p_date and h.enabled and h.kind<>'OPTIONAL') then mode:='REST';source:='HOLIDAY';
 elsif extract(dow from p_date)=0 then mode:='REST';source:='SUNDAY';
 else
  if area='entrega' then
   select p into row from public.escala_days d cross join lateral jsonb_array_elements(escala_private.day_people(p_unit,d.id)) p where d.unit=p_unit and d.date=p_date and p->'person'->>'id'=p_staff::text;source:='DELIVERY_PLAN';
  else
   select p into row from public.escala_warehouse_months m cross join lateral jsonb_array_elements(m.days) d cross join lateral jsonb_array_elements(d->'people') p where m.unit=p_unit and (d->>'date')::date=p_date and p->'person'->>'id'=staff.person_id::text;source:='WAREHOUSE_PLAN';
  end if;
  mode:=case row->>'mode' when 'REST' then 'REST' when 'WORK' then 'WORK' when 'ROUTE' then 'WORK' when 'RESERVE' then 'WORK' else null end;
  if row->>'mode'='UNAVAILABLE' and not escala_private.has_planned_vacation(p_unit,p_staff,p_date) then mode:='UNAVAILABLE';end if;
  if mode is null then
   -- A captured pre-vacation snapshot is used only where the current snapshot
   -- is absent/unavailable due to that same registered vacation period.
   if row is null or row->>'mode'='UNAVAILABLE' then
    select d into proof from public.escala_vacations v cross join lateral jsonb_array_elements(coalesce(v.start_context,'[]')) d where v.unit=p_unit and v.staff_id=p_staff and v.status<>'CANCELLED' and p_date between v.starts_on and v.ends_on and d->>'date'=p_date::text and d->>'mode' in('REST','WORK') order by v.updated_at desc limit 1;
    if proof is not null then mode:=proof->>'mode';source:=proof->>'source';end if;
   end if;
   if mode is null and area='entrega' then
    select m.team_id into fixed from public.escala_memberships m join public.escala_teams t on t.id=m.team_id and t.unit=m.unit where m.unit=p_unit and m.staff_id=p_staff and m.origin='MANUAL' and m.starts_on<=p_date and (m.ends_on is null or m.ends_on>=p_date) and t.active and t.deleted_at is null and t.fixed_group order by m.starts_on desc limit 1;
    if escala_private.operational_closed_date(p_unit,p_date) then mode:='REST';source:='CLOSED_SATURDAY';
    elsif fixed is not null then mode:=case when extract(dow from p_date)=6 then 'REST' else 'WORK' end;source:='FIXED_TEAM';end if;
   elsif mode is null and area='armazem' then
    select config into cfg from public.escala_warehouse_settings where unit=p_unit;anchor:=nullif(cfg->>'anchor_date','')::date;pattern:=cfg->'people'->staff.person_id::text;
    select s into shift from jsonb_array_elements(coalesce(cfg->'shifts','[]')) s where s->>'id'=pattern->>'base_shift';
    if anchor is not null and p_date>=anchor then
     if staff.job~*'conferente' and jsonb_array_length(coalesce(shift->'segments','[]'))=1 and split_part(shift->'segments'->0->>'start',':',1)::int<12 and (extract(dow from p_date) in(1,6) or cfg->>'planning_mode' is distinct from 'CYCLE') then mode:=case when extract(dow from p_date)=1 then 'REST' else 'WORK' end;source:='WAREHOUSE_FIXED';
     elsif cfg->>'planning_mode'='CYCLE' and staff.job~*'(conferente|empilh)' and jsonb_array_length(coalesce(pattern->'weeks','[]'))>0 then
      cycle:=(((p_date-((extract(dow from p_date)::int+6)%7)-anchor)/7)%jsonb_array_length(pattern->'weeks')+jsonb_array_length(pattern->'weeks'))%jsonb_array_length(pattern->'weeks');cell:=pattern->'weeks'->cycle->((extract(dow from p_date)::int+6)%7);mode:=case when cell->>'mode' in('REST','WORK') then cell->>'mode' end;source:='WAREHOUSE_CYCLE';
     end if;
    end if;
   end if;
   if mode is null and row->>'mode'='UNAVAILABLE' and not escala_private.has_planned_vacation(p_unit,p_staff,p_date) then mode:='UNAVAILABLE';end if;
  end if;
 end if;
 return jsonb_build_object('staff_id',p_staff,'date',p_date,'mode',coalesce(mode,'UNKNOWN'),'source',case when mode is null then 'UNKNOWN' else source end);
end;$$;
create function escala_private.vacation_start_context(p_unit text,p_staff uuid,p_start date) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_agg(escala_private.vacation_rest_day(p_unit,p_staff,p_start+i) order by i) from generate_series(0,2) i;
$$;
create function escala_private.vacation_period_context(p_unit text,p_staff uuid,p_start date,p_end date) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_agg(escala_private.vacation_rest_day(p_unit,p_staff,d::date) order by d) from generate_series(p_start,p_end+2,interval '1 day') d;
$$;
create function escala_private.vacation_start_check(p_unit text,p_staff uuid,p_start date,p_require_known boolean default true) returns void
language plpgsql stable set search_path='' as $$
declare ctx jsonb;
begin
 ctx:=escala_private.vacation_start_context(p_unit,p_staff,p_start);
 if exists(select 1 from jsonb_array_elements(ctx) d where d->>'mode'='REST') then raise exception 'VACATION_START';end if;
 if p_require_known and exists(select 1 from jsonb_array_elements(ctx) d where d->>'mode' in('UNKNOWN','UNAVAILABLE')) then raise exception 'VACATION_REST_CONTEXT_REQUIRED';end if;
end;$$;
create function escala_private.vacation_warnings(p_unit text,p_staff uuid,p_start date,p_accrual date) returns jsonb
language plpgsql stable set search_path='' as $$
declare result jsonb:='[]';admission date;ctx jsonb;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 select p.admission_date into admission from public.escala_staff s join public.staff_people p on p.id=s.person_id where s.unit=p_unit and s.id=p_staff;
 if admission is null then result:=result||jsonb_build_array(jsonb_build_object('code','VACATION_ADMISSION_UNKNOWN','message','Data de admissão não cadastrada. Confira o período aquisitivo com o RH.','severity','WARN'));
 elsif p_start<(admission+interval '1 year')::date then result:=result||jsonb_build_array(jsonb_build_object('code','VACATION_ADMISSION_NOT_ACCRUED','message','O início previsto antecede doze meses da admissão. Confira o direito e o período aquisitivo com o RH.','severity','WARN'));end if;
 if p_accrual<admission then result:=result||jsonb_build_array(jsonb_build_object('code','VACATION_ACCRUAL_BEFORE_ADMISSION','message','O período aquisitivo informado começa antes da admissão cadastrada. Confira os dados com o RH.','severity','WARN'));end if;
 ctx:=escala_private.vacation_start_context(p_unit,p_staff,p_start);
 if exists(select 1 from jsonb_array_elements(ctx) d where d->>'mode'='REST') then result:=result||jsonb_build_array(jsonb_build_object('code','VACATION_START','message','O início coincide com descanso/feriado ou ocorre nos dois dias anteriores. Escolha outra data antes de confirmar.','severity','WARN'));
 elsif exists(select 1 from jsonb_array_elements(ctx) d where d->>'mode' in('UNKNOWN','UNAVAILABLE')) then result:=result||jsonb_build_array(jsonb_build_object('code','VACATION_REST_CONTEXT_REQUIRED','message','Conferência dos repousos pendente: a escala individual ainda não informa todos os três dias do início.','severity','WARN'));end if;
 return result;
end;$$;
revoke all on function escala_private.vacation_rest_day(text,uuid,date),escala_private.vacation_start_context(text,uuid,date),escala_private.vacation_period_context(text,uuid,date,date),escala_private.vacation_start_check(text,uuid,date,boolean),escala_private.vacation_warnings(text,uuid,date,date) from public,anon,authenticated;

-- Read each calendar once for the annual view. The scalar helper above is for
-- validating a single request; calling it thousands of times would repeat RLS
-- checks and JSON calendar scans for every person/day.
create function escala_private.vacation_rest_context(p_unit text,rows jsonb,p_from date,p_to date) returns jsonb
language plpgsql stable set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 with cfg as materialized(select (select config from public.escala_warehouse_settings where unit=p_unit) warehouse,(select daily_staffing from public.escala_rules where unit=p_unit) delivery),
 people as materialized(
  select s.id,s.person_id,s.job,translate(lower(p.area),'áãâéêíóôõúç','aaaeeiooouc') area,c.warehouse,c.delivery,c.warehouse->'people'->s.person_id::text pattern
  from jsonb_array_elements(rows) row join public.escala_staff s on s.unit=p_unit and s.id=(row->>'id')::uuid join public.staff_people p on p.id=s.person_id cross join cfg c
 ), delivery as materialized(
  select d.date,(p->'person'->>'id')::uuid staff_id,p->>'mode' mode from public.escala_days d cross join lateral jsonb_array_elements(escala_private.day_people(p_unit,d.id)) p where d.unit=p_unit and d.date between p_from and p_to
 ), warehouse as materialized(
  select (d->>'date')::date date,s.id staff_id,p->>'mode' mode from public.escala_warehouse_months m cross join lateral jsonb_array_elements(m.days) d cross join lateral jsonb_array_elements(d->'people') p join people s on s.person_id::text=p->'person'->>'id' where m.unit=p_unit and m.month<=p_to and m.month+interval '1 month'>p_from and (d->>'date')::date between p_from and p_to
 ), proofs as materialized(
  select distinct on(v.staff_id,d->>'date') v.staff_id,(d->>'date')::date date,d from public.escala_vacations v cross join lateral jsonb_array_elements(coalesce(v.start_context,'[]')) d where v.unit=p_unit and v.status<>'CANCELLED' and (d->>'date')::date between greatest(v.starts_on,p_from) and least(v.ends_on,p_to) and d->>'mode' in('REST','WORK') order by v.staff_id,d->>'date',v.updated_at desc
 ), points as (
  select p.*,dates.day::date date,case when p.area='entrega' then de.mode else wh.mode end saved_mode,pr.d proof,
   exists(select 1 from public.escala_holidays h where h.unit=p_unit and h.date=dates.day::date and h.enabled and h.kind<>'OPTIONAL') holiday,
   exists(select 1 from public.escala_vacations v where v.unit=p_unit and v.staff_id=p.id and v.status in('DRAFT','CONFIRMED') and dates.day::date between v.starts_on and v.ends_on) vacation,
   exists(select 1 from public.escala_memberships m join public.escala_teams t on t.id=m.team_id and t.unit=m.unit where m.unit=p_unit and m.staff_id=p.id and m.origin='MANUAL' and m.starts_on<=dates.day::date and (m.ends_on is null or m.ends_on>=dates.day::date) and t.active and t.deleted_at is null and t.fixed_group) fixed,
   sh.shift
  from people p cross join generate_series(p_from,p_to,interval '1 day') dates(day)
  left join delivery de on de.staff_id=p.id and de.date=dates.day::date
  left join warehouse wh on wh.staff_id=p.id and wh.date=dates.day::date
  left join proofs pr on pr.staff_id=p.id and pr.date=dates.day::date
  left join lateral(select shift from jsonb_array_elements(coalesce(p.warehouse->'shifts','[]')) shift where shift->>'id'=p.pattern->>'base_shift') sh on true
 ), base as (
  select *,case when area='entrega' and escala_private.closed_saturday(delivery,date) then 'REST'
    when area='entrega' and fixed then case when extract(dow from date)=6 then 'REST' else 'WORK' end
    when area='armazem' and nullif(warehouse->>'anchor_date','') is not null and date>=(warehouse->>'anchor_date')::date then
     case when job~*'conferente' and jsonb_array_length(coalesce(shift->'segments','[]'))=1 and split_part(shift->'segments'->0->>'start',':',1)::int<12 and (extract(dow from date) in(1,6) or warehouse->>'planning_mode' is distinct from 'CYCLE') then case when extract(dow from date)=1 then 'REST' else 'WORK' end
     when warehouse->>'planning_mode'='CYCLE' and job~*'(conferente|empilh)' and jsonb_array_length(coalesce(pattern->'weeks','[]'))>0 then pattern->'weeks'->((((date-((extract(dow from date)::int+6)%7)-(warehouse->>'anchor_date')::date)/7)%jsonb_array_length(pattern->'weeks')+jsonb_array_length(pattern->'weeks'))%jsonb_array_length(pattern->'weeks'))->((extract(dow from date)::int+6)%7)->>'mode' end
   end base_mode,
   case when area='entrega' and escala_private.closed_saturday(delivery,date) then 'CLOSED_SATURDAY' when area='entrega' and fixed then 'FIXED_TEAM' when job~*'conferente' and jsonb_array_length(coalesce(shift->'segments','[]'))=1 and split_part(shift->'segments'->0->>'start',':',1)::int<12 and (extract(dow from date) in(1,6) or warehouse->>'planning_mode' is distinct from 'CYCLE') then 'WAREHOUSE_FIXED' else 'WAREHOUSE_CYCLE' end base_source
  from points
 ), normalized as (
  select *,case when base_mode in('REST','WORK') then base_mode end known_mode from base
 ), resolved as (
  select id,date,case when holiday or extract(dow from date)=0 then 'REST' when saved_mode in('REST','WORK') then saved_mode when saved_mode in('ROUTE','RESERVE') then 'WORK' when saved_mode='UNAVAILABLE' and not vacation then 'UNAVAILABLE' when saved_mode is null or saved_mode='UNAVAILABLE' then coalesce(proof->>'mode',known_mode,'UNKNOWN') else coalesce(known_mode,'UNKNOWN') end mode,
   case when holiday then 'HOLIDAY' when extract(dow from date)=0 then 'SUNDAY' when saved_mode in('REST','WORK','ROUTE','RESERVE') or saved_mode='UNAVAILABLE' and not vacation then case area when 'entrega' then 'DELIVERY_PLAN' else 'WAREHOUSE_PLAN' end when (saved_mode is null or saved_mode='UNAVAILABLE') and proof is not null then proof->>'source' when known_mode is not null then base_source else 'UNKNOWN' end source from normalized
 )select coalesce(jsonb_agg(jsonb_build_object('staff_id',id,'date',date,'mode',mode,'source',source) order by id,date),'[]') into result from resolved;
 return result;
end;$$;
revoke all on function escala_private.vacation_rest_context(text,jsonb,date,date) from public,anon,authenticated;

-- Admission and scheduled vacation periods are present in all operational
-- roster responses. Confirmed periods still have their official absence row.
alter function escala_private.warehouse_people(text) rename to warehouse_people_before_vacation_rest;
create function escala_private.warehouse_people(p_unit text) returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 select coalesce(jsonb_agg(row||jsonb_build_object('admission_date',p.admission_date,'vacations',escala_private.person_vacations(p_unit,s.id)) order by ord),'[]') into result from jsonb_array_elements(escala_private.warehouse_people_before_vacation_rest(p_unit)) with ordinality e(row,ord) join public.staff_people p on p.id=(row->>'id')::uuid left join public.escala_staff s on s.unit=p_unit and s.person_id=p.id and s.deleted_at is null;
 return result;
end;$$;
alter function escala_private.escala_state(text,date) rename to escala_state_before_vacation_rest;
create function escala_private.escala_state(p_unit text,p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb;
begin
 data:=escala_private.escala_state_before_vacation_rest(p_unit,p_month);
 return data||jsonb_build_object('staff',escala_private.vacation_staff(p_unit,data->'staff'));
end;$$;
alter function escala_private.vacations_state(text,integer) rename to vacations_state_before_personal_rest;
create function escala_private.vacations_state(p_unit text,p_year integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare data jsonb;ctx jsonb;first_day date;last_day date;
begin
 data:=escala_private.vacations_state_before_personal_rest(p_unit,p_year);first_day:=make_date(p_year-1,12,1);last_day:=make_date(p_year+1,1,31);
 data:=data||jsonb_build_object('staff',escala_private.vacation_staff(p_unit,data->'staff'));
 ctx:=escala_private.vacation_rest_context(p_unit,data->'staff',first_day,last_day);
 data:=(data-'planning_token')||jsonb_build_object('rest_context',ctx,'rest_coverage',jsonb_build_object('from',first_day,'to',last_day));
 return data||jsonb_build_object('planning_token',md5(data::text));
end;$$;
revoke all on function escala_private.warehouse_people_before_vacation_rest(text),escala_private.warehouse_people(text),escala_private.escala_state_before_vacation_rest(text,date),escala_private.escala_state(text,date),escala_private.vacations_state_before_personal_rest(text,integer),escala_private.vacations_state(text,integer) from public,anon,authenticated;
grant execute on function escala_private.escala_state(text,date),escala_private.vacations_state(text,integer) to authenticated;

-- Keep the audited command, balances, notice, unit checks and revisions. Only
-- replace the generic start-weekday test and capture the evidence atomically.
do $migration$
declare src text;old text;replacement text;
begin
 src:=pg_get_functiondef('escala_private.vacations_command_base(text,integer,text,uuid,integer,jsonb,uuid)'::regprocedure);
 old:=$part$if exists(select 1 from generate_series(1,2) i where extract(dow from v.starts_on+i)=0) or exists(select 1 from public.escala_holidays h where h.unit=p_unit and h.enabled and h.kind<>'OPTIONAL' and h.date between v.starts_on+1 and v.starts_on+2) then raise exception 'VACATION_START';end if;$part$;
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_PERSONAL_START_BASE';end if;src:=replace(src,old,'perform escala_private.vacation_start_check(p_unit,v.staff_id,v.starts_on,false);');
 old:='split_agreed,notes,created_by,updated_by) values(';replacement:='split_agreed,notes,start_context,created_by,updated_by) values(';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_START_PROOF_COLUMNS';end if;src:=replace(src,old,replacement);
 old:='v.split_agreed,v.notes,auth.uid(),auth.uid())';replacement:='v.split_agreed,v.notes,case when v.status=''CANCELLED'' then v.start_context else escala_private.vacation_period_context(p_unit,v.staff_id,v.starts_on,v.ends_on) end,auth.uid(),auth.uid())';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_START_PROOF_VALUES';end if;src:=replace(src,old,replacement);
 old:='notes=excluded.notes,updated_by=auth.uid()';replacement:='notes=excluded.notes,start_context=excluded.start_context,updated_by=auth.uid()';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_START_PROOF_UPDATE';end if;src:=replace(src,old,replacement);
 old:='  if result is null then raise exception ''VACATION_PERSON'';end if;';replacement:=old||E'\n  result:=result||jsonb_build_object(''warnings'',case when v.status=''CANCELLED'' then ''[]''::jsonb else escala_private.vacation_warnings(p_unit,v.staff_id,v.starts_on,v.accrual_start) end);';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_WARNINGS_RESULT';end if;execute replace(src,old,replacement);
 src:=pg_get_functiondef('escala_private.vacation_plan_check(text,integer,jsonb)'::regprocedure);
 old:=' or extract(isodow from (v->>''starts_on'')::date)>3';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_PLAN_WEEKDAY_BASE';end if;src:=replace(src,old,'');
 old:='  if exists(select 1 from jsonb_array_elements(state->''vacations'')';replacement:='  perform escala_private.vacation_start_check(p_unit,(v->>''staff_id'')::uuid,(v->>''starts_on'')::date,false);'||E'\n'||old;
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_PLAN_START_BASE';end if;execute replace(src,old,replacement);
end;$migration$;

-- Both planned and confirmed periods reserve the person in the draw. No
-- existing calendar or official absence is rewritten by this migration.
alter function escala_private.individual_roster(text,date) rename to individual_roster_before_vacation_rest;
create function escala_private.individual_roster(p_unit text,p_date date) returns table(id uuid,name text,job text,profile_id uuid,fixed_team_id uuid,available boolean)
language sql stable set search_path='' as $$
 select r.id,r.name,r.job,r.profile_id,r.fixed_team_id,r.available and not escala_private.has_planned_vacation(p_unit,r.id,p_date) from escala_private.individual_roster_before_vacation_rest(p_unit,p_date) r;
$$;
alter function escala_private.is_weekly_rest(text,date,jsonb) rename to is_weekly_rest_before_vacation_rest;
create function escala_private.is_weekly_rest(p_unit text,p_date date,p jsonb) returns boolean language sql stable set search_path='' as $$
 select not escala_private.has_planned_vacation(p_unit,(p->'person'->>'id')::uuid,p_date) and escala_private.is_weekly_rest_before_vacation_rest(p_unit,p_date,p);
$$;
revoke all on function escala_private.individual_roster_before_vacation_rest(text,date),escala_private.individual_roster(text,date),escala_private.is_weekly_rest_before_vacation_rest(text,date,jsonb),escala_private.is_weekly_rest(text,date,jsonb) from public,anon,authenticated;

do $migration$
declare src text;old text;replacement text;fn regprocedure;matches integer:=0;
begin
 src:=pg_get_functiondef('escala_private.escala_command(text,text,uuid,integer,jsonb,uuid)'::regprocedure);
 old:='if v_mode=''UNAVAILABLE'' and (person.available or person.fixed_team_id is not null and extract(dow from v_date)=6)';replacement:='if v_mode=''UNAVAILABLE'' and person.available';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_FIXED_UNAVAILABLE_BASE';end if;src:=replace(src,old,replacement);
 old:='case when extract(dow from v_date) in(0,6) then ''REST'' when not person.available then ''UNAVAILABLE''';replacement:='case when extract(dow from v_date)=0 then ''REST'' when not person.available then ''UNAVAILABLE'' when extract(dow from v_date)=6 then ''REST''';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_FIXED_EXPECTED_BASE';end if;execute replace(src,old,replacement);
 for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='escala_private' and p.proname like 'individual_issues%' loop
  src:=pg_get_functiondef(fn);old:='count(*) filter(where p->>''mode''=''UNAVAILABLE'') unavailable';
  if strpos(src,old)>0 then
   replacement:='count(*) filter(where p->>''mode''=''UNAVAILABLE'' or escala_private.has_planned_vacation(p_unit,(p->''person''->>''id'')::uuid,date)) unavailable';src:=replace(src,old,replacement);
   old:='case when extract(dow from d.date) in(0,6) then ''REST'' when not v.available then ''UNAVAILABLE''';replacement:='case when extract(dow from d.date)=0 then ''REST'' when not v.available then ''UNAVAILABLE'' when extract(dow from d.date)=6 then ''REST''';
   if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_FIXED_ISSUES_BASE';end if;src:=replace(src,old,replacement);
   old:=$part$(r.daily_staffing->>'mode' is distinct from 'REST' or exists(select 1 from escala_private.individual_roster(p_unit,d.date) roster where roster.id=(p->'person'->>'id')::uuid and roster.available))$part$;
   replacement:=$part$exists(select 1 from escala_private.individual_roster(p_unit,d.date) roster where roster.id=(p->'person'->>'id')::uuid and roster.available)$part$;
   if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_REST_COUNT_BASE';end if;execute replace(src,old,replacement);matches:=matches+1;
  end if;
 end loop;
 if matches<>1 then raise exception 'VACATION_WEEKLY_ISSUES_BASE';end if;
 src:=pg_get_functiondef('escala_private.consecutive_rest_issues(text,date)'::regprocedure);old:='from calendar where';replacement:='from (select * from calendar where not escala_private.has_planned_vacation(p_unit,person_id::uuid,date)) calendar where';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_SEQUENCE_ISSUES_BASE';end if;execute replace(src,old,replacement);
 src:=pg_get_functiondef('escala_private.warehouse_command(text,text,integer,jsonb,uuid)'::regprocedure);
 old:=$part$exists(select 1 from jsonb_array_elements(coalesce(person->'unavailable','[]'::jsonb)) x where (x->>'starts_on')::date<=v_date and (x->>'ends_on')::date>=v_date)$part$;
 replacement:=old||$part$ or exists(select 1 from jsonb_array_elements(coalesce(person->'vacations','[]'::jsonb)) x where x->>'status'<>'CANCELLED' and (x->>'starts_on')::date<=v_date and (x->>'ends_on')::date>=v_date)$part$;
 if (length(src)-length(replace(src,old,'')))/length(old)<>2 then raise exception 'VACATION_WAREHOUSE_AVAILABLE_BASE';end if;execute replace(src,old,replacement);
 src:=pg_get_functiondef('escala_private.warehouse_issues(text,jsonb)'::regprocedure);old:='count(*) filter(where p->>''mode''=''UNAVAILABLE'') unavailable';replacement:='count(*) filter(where p->>''mode''=''UNAVAILABLE'' or escala_private.person_has_planned_vacation(p_unit,(p->''person''->>''id'')::uuid,date)) unavailable';
 if (length(src)-length(replace(src,old,'')))/length(old)<>1 then raise exception 'VACATION_WAREHOUSE_WEEKLY_BASE';end if;execute replace(src,old,replacement);
end;$migration$;

create function escala_private.vacation_calendar_issues(p_unit text,p_month date,p_area text,p_days jsonb default null) returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb:='[]';v record;ctx jsonb;adjusted jsonb;point jsonb;assignment jsonb;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 for v in select x.*,p.name,s.person_id from public.escala_vacations x join public.escala_staff s on s.id=x.staff_id and s.unit=x.unit join public.staff_people p on p.id=s.person_id where x.unit=p_unit and x.status in('DRAFT','CONFIRMED') and x.starts_on>=p_month-2 and x.starts_on<p_month+interval '1 month' and translate(lower(p.area),'áãâéêíóôõúç','aaaeeiooouc')=p_area loop
  ctx:=escala_private.vacation_start_context(p_unit,v.staff_id,v.starts_on);
  if jsonb_typeof(p_days)='array' then
   adjusted:='[]';
   for point in select value from jsonb_array_elements(ctx) loop
    select p into assignment from jsonb_array_elements(p_days) d cross join lateral jsonb_array_elements(d->'people') p where d->>'date'=point->>'date' and p->'person'->>'id'=case when p_area='armazem' then v.person_id::text else v.staff_id::text end;
    if point->>'source' not in('SUNDAY','HOLIDAY') and assignment->>'mode' in('REST','WORK','ROUTE','RESERVE') then point:=point||jsonb_build_object('mode',case when assignment->>'mode'='REST' then 'REST' else 'WORK' end,'source',case when p_area='armazem' then 'WAREHOUSE_PLAN' else 'DELIVERY_PLAN' end);end if;
    adjusted:=adjusted||jsonb_build_array(point);
   end loop;
   ctx:=adjusted;
  end if;
  if exists(select 1 from jsonb_array_elements(ctx) d where d->>'mode'='REST') then result:=result||jsonb_build_array(jsonb_build_object('code','VACATION_START','message',v.name||': a escala coloca o início das férias no descanso/feriado ou nos dois dias anteriores. Revise as datas.','date',v.starts_on,'severity','ERROR'));
  elsif exists(select 1 from jsonb_array_elements(ctx) d where d->>'mode' in('UNKNOWN','UNAVAILABLE')) then result:=result||jsonb_build_array(jsonb_build_object('code','VACATION_REST_CONTEXT_REQUIRED','message',v.name||': conferência dos repousos no início das férias ainda pendente.','date',v.starts_on,'severity','WARN'));end if;
 end loop;
 return result;
end;$$;
revoke all on function escala_private.vacation_calendar_issues(text,date,text,jsonb) from public,anon,authenticated;
alter function escala_private.individual_issues(text,date) rename to individual_issues_before_vacation_calendar;
create function escala_private.individual_issues(p_unit text,p_month date) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 return escala_private.individual_issues_before_vacation_calendar(p_unit,p_month)||escala_private.vacation_calendar_issues(p_unit,p_month,'entrega');
end;$$;
revoke all on function escala_private.individual_issues_before_vacation_calendar(text,date),escala_private.individual_issues(text,date) from public,anon,authenticated;

alter function escala_private.warehouse_issues(text,jsonb) rename to warehouse_issues_before_vacation_rest;
create function escala_private.warehouse_issues(p_unit text,p_plan jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare result jsonb;conflicts jsonb;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 result:=escala_private.warehouse_issues_before_vacation_rest(p_unit,p_plan);
 select coalesce(jsonb_agg(jsonb_build_object('code','VACATION_UNAVAILABLE','message',(p->'person'->>'name')||': está de férias cadastradas nesta data. Revise a escala.','date',d->>'date','person',p->'person'->>'id','severity','ERROR')),'[]') into conflicts from jsonb_array_elements(p_plan->'days') d cross join lateral jsonb_array_elements(d->'people') p where p->>'mode'='WORK' and escala_private.person_has_planned_vacation(p_unit,(p->'person'->>'id')::uuid,(d->>'date')::date);
 return result||conflicts||escala_private.vacation_calendar_issues(p_unit,(p_plan->>'month')::date,'armazem',p_plan->'days');
end;$$;
revoke all on function escala_private.warehouse_issues_before_vacation_rest(text,jsonb),escala_private.warehouse_issues(text,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
