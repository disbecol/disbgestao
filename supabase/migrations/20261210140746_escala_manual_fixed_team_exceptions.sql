-- Permit an explicit date-level exception in the individual draft only.
-- Keep the normal fixed-team rule for automatic rows and keep approval validation.
do $migration$
declare
 source text;
 old_piece text := $old$then 'REST' else 'ROUTE' end) then raise exception 'ESCALA_FIXED_TEAM_SCHEDULE';end if;$old$;
 new_piece text := $new$then 'REST' else 'ROUTE' end)
     and not (
      coalesce((a->>'manual')::boolean,false)
      and (coalesce((p_payload->>'manual')::boolean,false) or
           (coalesce((v_prior_assignment->>'manual')::boolean,false) and v_prior_assignment->>'mode'=v_mode))
      and not coalesce(v_old_day.locked,false)
      and person.available
      and v_mode in ('ROUTE','REST')
      and extract(dow from v_date) between 1 and 6
      and not escala_private.operational_closed_date(p_unit,v_date)
      and not exists(select 1 from escala_holidays h where h.unit=p_unit and h.date=v_date and h.enabled and h.kind<>'OPTIONAL' and not h.operates)
     ) then raise exception 'ESCALA_FIXED_TEAM_SCHEDULE';end if;$new$;
begin
 source:=replace(pg_get_functiondef('escala_private.escala_command(text,text,uuid,integer,jsonb,uuid)'::regprocedure),chr(13),'');
 if strpos(source,new_piece)>0 then return;end if;
 if (length(source)-length(replace(source,old_piece,'')))/length(old_piece)<>1 then
  raise exception 'ESCALA_MANUAL_FIXED_TEAM_BASE';
 end if;
 execute replace(source,old_piece,new_piece);
end $migration$;
