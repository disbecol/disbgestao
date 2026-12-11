-- Extend the existing fixed-crew holiday policy to the branch.
-- Calendar data is changed only by a separate, revisioned application command.
create or replace function escala_private.fixed_holiday_rest(p_unit text,p_date date) returns boolean
language sql stable set search_path='' as $$
 select p_unit in('Matriz Caicó','Filial Pau dos Ferros') and exists(select 1 from public.escala_holidays h
  where h.unit=p_unit and h.date=p_date and h.enabled and h.kind<>'OPTIONAL');
$$;
revoke all on function escala_private.fixed_holiday_rest(text,date) from public,anon,authenticated;

do $migration$
declare src text;fn regprocedure;matches integer:=0;old_piece text:='p_unit=''Matriz Caicó''';
begin
 for fn in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='escala_private' and (p.proname in('preserved_mode','escala_command') or p.proname like 'individual_issues%') loop
  src:=replace(pg_get_functiondef(fn),chr(13),'');
  if strpos(src,old_piece)>0 then
   execute replace(src,old_piece,'p_unit in(''Matriz Caicó'',''Filial Pau dos Ferros'')');matches:=matches+1;
  end if;
 end loop;
 if matches<>3 then raise exception 'FILIAL_HOLIDAY_POLICY_BASE';end if;
end;
$migration$;
