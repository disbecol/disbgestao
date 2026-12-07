begin;
-- Existing envelopes without a mode retain their available-headcount meaning.
-- No stored setting, calendar, membership, actual or audit row is rewritten.
create or replace function escala_private.valid_daily_staffing(config jsonb) returns boolean
language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare section record;day record;goal record;mode text:=coalesce(config->>'mode','AVAILABLE');
begin
 if jsonb_typeof(config) is distinct from 'object' or pg_column_size(config)>100000 then return false;end if;
 if config?'mode' and (jsonb_typeof(config->'mode') is distinct from 'string' or mode not in('AVAILABLE','REST')) then return false;end if;
 for section in select * from jsonb_each(config) loop
  if section.key='mode' then continue;end if;
  if section.key not in('weekdays','dates') or jsonb_typeof(section.value) is distinct from 'object' then return false;end if;
  for day in select * from jsonb_each(section.value) loop
   if section.key='weekdays' and (day.key!~'^[1-6]$' or mode='REST' and day.key='6') then return false;end if;
   if section.key='dates' then
    if day.key!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or day.key::date::text<>day.key or extract(dow from day.key::date)=0 or mode='REST' and extract(dow from day.key::date)=6 then return false;end if;
   end if;
   if jsonb_typeof(day.value) is distinct from 'object' then return false;end if;
   for goal in select * from jsonb_each(day.value) loop
    if goal.key not in('drivers','helpers') or jsonb_typeof(goal.value) is distinct from 'number' or goal.value::text!~'^[0-9]{1,4}$' or (goal.value::text)::int>1000 then return false;end if;
   end loop;
  end loop;
 end loop;
 return true;
exception when others then return false;
end;
$$;
revoke all on function escala_private.valid_daily_staffing(jsonb) from public,anon,authenticated;

create or replace function escala_private.staffing_goal(config jsonb,p_date date,p_role text) returns integer
language sql immutable set search_path=pg_catalog,pg_temp as $$
 select case when extract(dow from p_date)=0 then 0 when config->>'mode'='REST' then null
 else coalesce(config->'dates'->p_date::text->>p_role,config->'weekdays'->(extract(dow from p_date)::int)::text->>p_role)::integer end;
$$;
revoke all on function escala_private.staffing_goal(jsonb,date,text) from public,anon,authenticated;

create function escala_private.rest_goal(config jsonb,p_date date,p_role text) returns integer
language sql immutable set search_path=pg_catalog,pg_temp as $$
 select case when config->>'mode'='REST' and extract(dow from p_date) between 1 and 5 and p_role in('drivers','helpers')
 then coalesce(config->'dates'->p_date::text->>p_role,config->'weekdays'->(extract(dow from p_date)::int)::text->>p_role)::integer else null end;
$$;
revoke all on function escala_private.rest_goal(jsonb,date,text) from public,anon,authenticated;

do $migration$
declare source text;old_piece text;new_piece text;
begin
 source:=replace(pg_get_functiondef('escala_private.individual_issues(text,date)'::regprocedure),chr(13),'');
 old_piece:='count(*) filter(where p->>''mode''=''REST'' and nullif(p->>''fixed_team_id'','''') is null) rests';
 new_piece:='count(*) filter(where p->>''mode''=''REST'' and nullif(p->>''fixed_team_id'','''') is null and (r.daily_staffing->>''mode'' is distinct from ''REST'' or exists(select 1 from escala_private.individual_roster(p_unit,d.date) roster where roster.id=(p->''person''->>''id'')::uuid and roster.available))) rests';
 if (length(source)-length(replace(source,old_piece,'')))/length(old_piece)<>1 then raise exception 'ESCALA_REST_TARGET_COUNT_BASE';end if;
 source:=replace(source,old_piece,new_piece);
 old_piece:=replace($old$
    v_goal:=escala_private.staffing_goal(r.daily_staffing,d.date,case when v.role='DRIVER' then 'drivers' else 'helpers' end);
    if v_goal is null then
     if extract(dow from d.date)<6 and v.rests>(case when v.role='DRIVER' then 1 else 2 end) then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','REST_CAPACITY','message','Por dia útil, no máximo 1 motorista e 2 ajudantes de folga, salvo QLP diário configurado.','date',d.date,'severity','ERROR'));end if;
    elsif v.available<v_goal then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','QLP_SHORTAGE','message','QLP de '||(case when v.role='DRIVER' then 'motoristas' else 'ajudantes' end)||': '||v.available||' disponíveis; configurado '||v_goal||'. Faltam '||(v_goal-v.available)||'.','date',d.date,'severity','ERROR'));
    elsif v.available>v_goal then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','QLP_SURPLUS','message','QLP de '||(case when v.role='DRIVER' then 'motoristas' else 'ajudantes' end)||': '||v.available||' disponíveis; configurado '||v_goal||'. Revise a distribuição das folgas.','date',d.date,'severity','WARN'));
    end if;
$old$,chr(13),'');
 new_piece:=replace($new$
    if r.daily_staffing->>'mode'='REST' then
     v_goal:=escala_private.rest_goal(r.daily_staffing,d.date,case when v.role='DRIVER' then 'drivers' else 'helpers' end);
     if extract(dow from d.date)<6 then
      if v_goal is null then
       if v.rests>(case when v.role='DRIVER' then 1 else 2 end) then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','REST_CAPACITY','message','Por dia útil, no máximo 1 motorista e 2 ajudantes de folga, salvo meta de folgas configurada.','date',d.date,'severity','ERROR'));end if;
      elsif v.rests<v_goal then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','REST_TARGET_SHORTAGE','message','Folgas de '||(case when v.role='DRIVER' then 'motoristas' else 'ajudantes' end)||': '||v.rests||' de folga; configurado '||v_goal||'. Faltam '||(v_goal-v.rests)||' folga(s).','date',d.date,'severity','ERROR'));
      elsif v.rests>v_goal then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','REST_TARGET_SURPLUS','message','Folgas de '||(case when v.role='DRIVER' then 'motoristas' else 'ajudantes' end)||': '||v.rests||' de folga; configurado '||v_goal||'. Excedem '||(v.rests-v_goal)||' folga(s).','date',d.date,'severity','ERROR'));
      end if;
     end if;
    else
     v_goal:=escala_private.staffing_goal(r.daily_staffing,d.date,case when v.role='DRIVER' then 'drivers' else 'helpers' end);
     if v_goal is null then
      if extract(dow from d.date)<6 and v.rests>(case when v.role='DRIVER' then 1 else 2 end) then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','REST_CAPACITY','message','Por dia útil, no máximo 1 motorista e 2 ajudantes de folga, salvo QLP diário configurado.','date',d.date,'severity','ERROR'));end if;
     elsif v.available<v_goal then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','QLP_SHORTAGE','message','QLP de '||(case when v.role='DRIVER' then 'motoristas' else 'ajudantes' end)||': '||v.available||' disponíveis; configurado '||v_goal||'. Faltam '||(v_goal-v.available)||'.','date',d.date,'severity','ERROR'));
     elsif v.available>v_goal then v_result:=v_result||jsonb_build_array(jsonb_build_object('code','QLP_SURPLUS','message','QLP de '||(case when v.role='DRIVER' then 'motoristas' else 'ajudantes' end)||': '||v.available||' disponíveis; configurado '||v_goal||'. Revise a distribuição das folgas.','date',d.date,'severity','WARN'));
     end if;
    end if;
$new$,chr(13),'');
 if (length(source)-length(replace(source,old_piece,'')))/length(old_piece)<>1 then raise exception 'ESCALA_REST_TARGET_ISSUES_BASE';end if;
 execute replace(source,old_piece,new_piece);

 -- A manual marker applies to one person's assignment, independently of the
 -- legacy day-wide marker. Existing locked/completed rows keep their snapshot.
 source:=replace(pg_get_functiondef('escala_private.escala_command(text,text,uuid,integer,jsonb,uuid)'::regprocedure),chr(13),'');
 old_piece:='    v_seen:=array_append(v_seen,v_person_id);';
 new_piece:='    if a?''manual'' and jsonb_typeof(a->''manual'') is distinct from ''boolean'' then raise exception ''ESCALA_PEOPLE_INVALID'';end if;'||chr(10)||old_piece;
 if (length(source)-length(replace(source,old_piece,'')))/length(old_piece)<>1 then raise exception 'ESCALA_PERSON_MANUAL_CHECK_BASE';end if;
 source:=replace(source,old_piece,new_piece);
 old_piece:='''completed'',false,''work_minutes'',(select work_minutes from escala_rules where unit=p_unit)';
 new_piece:='''completed'',false,''manual'',coalesce((a->>''manual'')::boolean,false),''work_minutes'',(select work_minutes from escala_rules where unit=p_unit)';
 if (length(source)-length(replace(source,old_piece,'')))/length(old_piece)<>1 then raise exception 'ESCALA_PERSON_MANUAL_SAVE_BASE';end if;
 execute replace(source,old_piece,new_piece);
end;
$migration$;
notify pgrst,'reload schema';
commit;
