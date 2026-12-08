begin;
-- Weekends have no configurable headcount limit. A registered closure remains
-- closed; Sunday is still the common rest day. Keep legacy weekday settings.
create or replace function escala_private.staffing_goal(config jsonb,p_date date,p_role text) returns integer
language sql immutable set search_path=pg_catalog,pg_temp as $$
 select case when extract(dow from p_date)=0 or escala_private.closed_saturday(config,p_date) then 0
 when extract(dow from p_date)=6 or escala_private.closed_saturday_week(config,p_date) then null
 else escala_private.staffing_goal_before_rest_sequence(config,p_date,p_role) end;
$$;
revoke all on function escala_private.staffing_goal(jsonb,date,text) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
