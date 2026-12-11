-- Extend the existing manual roster, without changing regular month/day rows.
alter table escala_private.delivery_intermittents
 add column kind text not null default 'INTERMITTENT' check(kind in ('INTERMITTENT','TRANSFER')),
 add column staff_person_id uuid references public.staff_people(id);
create unique index delivery_manual_person_unit on escala_private.delivery_intermittents(unit,staff_person_id) where staff_person_id is not null;

insert into escala_private.delivery_intermittents(id,unit,name,role,starts_on,kind,staff_person_id)
select p.id,u.unit,case when p.name='ALMICIO PABLO GOMES DE MEDEIROS' then 'PABLO' else 'AFONSO' end,'DRIVER','2026-12-14','TRANSFER',p.id
from public.staff_people p join public.staff_people_units u on u.person_id=p.id
where p.active and p.area='Entrega' and p.job ilike '%transferidor%'
 and p.name in ('ALMICIO PABLO GOMES DE MEDEIROS','AFONSO VICTOR FREITAS DOS SANTOS') and u.unit='Matriz Caicó'
on conflict(unit,staff_person_id) where staff_person_id is not null do nothing;

create or replace function escala_private.delivery_intermittent_state(p_unit text,p_month date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare first_date date;last_date date;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 if p_month is null or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2100-12-01' then raise exception 'ESCALA_MONTH_INVALID';end if;
 first_date:=p_month-interval '1 month';last_date:=p_month+interval '2 months';
 return jsonb_build_object(
 'people',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'role',i.role,'kind',i.kind,'starts_on',i.starts_on) order by i.kind,i.role,i.name)
 from escala_private.delivery_intermittents i where i.unit=p_unit and i.starts_on<last_date and (i.kind='INTERMITTENT' or exists(select 1 from public.staff_people p join public.staff_people_units u on u.person_id=p.id and u.unit=p_unit where p.id=i.staff_person_id and p.active))),'[]'::jsonb),
 'assignments',coalesce((select jsonb_agg(jsonb_build_object('person_id',d.person_id,'date',d.date,'mode',d.mode,'revision',d.revision) order by d.date,d.person_id) from escala_private.delivery_intermittent_days d where d.unit=p_unit and d.date>=first_date and d.date<last_date),'[]'::jsonb));
end;
$$;

-- Keep the existing guarded save RPC and its revision/idempotency checks.
-- Transfer rows use the same private roster and never enter MONTH_SAVE.
revoke all on function escala_private.delivery_intermittent_state(text,date) from public,anon;
grant execute on function escala_private.delivery_intermittent_state(text,date) to authenticated;

create or replace function escala_private.rest_goal(config jsonb,p_date date,p_role text) returns integer
language sql immutable set search_path='' as $$
 select case when escala_private.closed_saturday_week(config,p_date) then
  case when config->>'mode'='REST' and extract(dow from p_date) between 1 and 5 then 0 else null end
 else escala_private.rest_goal_before_rest_sequence(config,p_date,p_role) end;
$$;

do $migration$
declare source text;old_piece text;fn regprocedure;matches integer:=0;
begin
 -- Retain every existing vacation/permission guard in the current functions.
 for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='escala_private' and p.proname like 'individual_issues%' loop
  source:=replace(pg_get_functiondef(fn),chr(13),'');
  old_piece:='and not escala_private.closed_saturday_week(r.daily_staffing,d.date) and not exists';
  if strpos(source,old_piece)>0 then
   execute replace(source,old_piece,'and (not escala_private.closed_saturday_week(r.daily_staffing,d.date) or r.daily_staffing->>''mode''=''REST'') and not exists');
   matches:=matches+1;
  end if;
 end loop;
 if matches<>1 then raise exception 'ESCALA_CLOSED_WEEK_VALIDATION_BASE';end if;
 source:=pg_get_functiondef('escala_private.individual_roster(text,date)'::regprocedure);
 old_piece:='from escala_private.individual_roster_before_vacation_rest(p_unit,p_date) r';
 if strpos(source,old_piece)=0 then raise exception 'ESCALA_TRANSFER_ROSTER_BASE';end if;
 execute replace(source,old_piece,old_piece||' where r.job !~* ''(transferidor|intermitente)''');
 source:=pg_get_functiondef('escala_private.delivery_intermittent_save(text,date,uuid,text,integer)'::regprocedure);
 old_piece:='i.starts_on<=p_date)';
 if strpos(source,old_piece)=0 then raise exception 'ESCALA_TRANSFER_SAVE_BASE';end if;
 execute replace(source,old_piece,'i.starts_on<=p_date and (i.kind=''INTERMITTENT'' or exists(select 1 from public.staff_people p join public.staff_people_units u on u.person_id=p.id and u.unit=p_unit where p.id=i.staff_person_id and p.active)))');
end;
$migration$;
