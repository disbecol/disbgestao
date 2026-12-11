-- Fixed Matriz crews rest on enabled holidays even if the operation continues.
-- This migration changes policy only; it never rewrites an existing month.
create function escala_private.fixed_holiday_rest(p_unit text,p_date date) returns boolean
language sql stable set search_path='' as $$
 select p_unit='Matriz Caicó' and exists(select 1 from public.escala_holidays h
  where h.unit=p_unit and h.date=p_date and h.enabled and h.kind<>'OPTIONAL');
$$;
revoke all on function escala_private.fixed_holiday_rest(text,date) from public,anon,authenticated;

do $migration$
declare src text;old_piece text;fn regprocedure;matches integer:=0;
begin
 src:=replace(pg_get_functiondef('escala_private.preserved_mode(text,uuid,date)'::regprocedure),chr(13),'');
 old_piece:='h.date=p_date and h.enabled and h.kind<>''OPTIONAL'' and not h.operates';
 if strpos(src,old_piece)=0 then raise exception 'MATRIZ_HOLIDAY_PRESERVED_BASE';end if;
 execute replace(src,old_piece,'h.date=p_date and h.enabled and h.kind<>''OPTIONAL'' and (not h.operates or p_unit=''Matriz Caicó'')');

 src:=replace(pg_get_functiondef('escala_private.escala_command(text,text,uuid,integer,jsonb,uuid)'::regprocedure),chr(13),'');
 old_piece:='h.date=v_date and h.enabled and h.kind<>''OPTIONAL'' and not h.operates) then ''REST'' else ''ROUTE'' end)';
 if strpos(src,old_piece)=0 then raise exception 'MATRIZ_HOLIDAY_COMMAND_BASE';end if;
 src:=replace(src,old_piece,'h.date=v_date and h.enabled and h.kind<>''OPTIONAL'' and (not h.operates or p_unit=''Matriz Caicó'')) then ''REST'' else ''ROUTE'' end)');
 old_piece:='if person.fixed_team_id is not null and v_mode<>';
 if strpos(src,old_piece)=0 then raise exception 'MATRIZ_HOLIDAY_GUARD_BASE';end if;
 src:=replace(src,old_piece,'if person.fixed_team_id is not null and v_mode in(''ROUTE'',''RESERVE'') and escala_private.fixed_holiday_rest(p_unit,v_date) then raise exception ''ESCALA_FIXED_HOLIDAY_REST'';end if; '||old_piece);
 execute src;

 for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='escala_private' and p.proname like 'individual_issues%' loop
  src:=replace(pg_get_functiondef(fn),chr(13),'');
  old_piece:='h.date=d.date and h.enabled and h.kind<>''OPTIONAL'' and not h.operates) then ''REST'' else ''ROUTE'' end';
  if strpos(src,old_piece)>0 then
   execute replace(src,old_piece,'h.date=d.date and h.enabled and h.kind<>''OPTIONAL'' and (not h.operates or p_unit=''Matriz Caicó'')) then ''REST'' else ''ROUTE'' end');matches:=matches+1;
  end if;
 end loop;
 if matches<>1 then raise exception 'MATRIZ_HOLIDAY_ISSUES_BASE';end if;

 -- A closed day can be corrected to REST, including an old intermittent entry.
 -- ROUTE and UNASSIGNED remain forbidden on closed days; all other guards stay.
 src:=pg_get_functiondef('escala_private.delivery_intermittent_save(text,date,uuid,text,integer)'::regprocedure);
 old_piece:='then raise exception ''ESCALA_INTERMIT_CLOSED'';end if;';
 if strpos(src,old_piece)=0 then raise exception 'CLOSED_MANUAL_ROSTER_BASE';end if;
 execute replace(src,old_piece,'then if p_mode<>''REST'' then raise exception ''ESCALA_INTERMIT_CLOSED'';end if;end if;');
end;
$migration$;
