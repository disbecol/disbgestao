begin;
-- A projected name catalog for NRI. Does not duplicate the staff directory,
-- mutate login profiles or widen table-level access to users and memberships.
create schema if not exists nri_private;
revoke all on schema nri_private from public,anon;
grant usage on schema nri_private to authenticated;

create function nri_private.driver_catalog(p_unit text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null
  or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.access_archived_at is null)
  or not (public.has_permission('NRI_CREATE') or public.has_permission('NRI_PRINT'))
  or not public.user_has_unit(p_unit)
  or not exists(select 1 from public.units u where u.name=p_unit and u.active)
 then raise exception 'FORBIDDEN';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('name',driver.name) order by lower(driver.name),driver.name)
 from(select min(btrim(p.name)) name from public.profiles p
  join public.user_units u on u.user_id=p.id and u.unit_name=p_unit
  where p.role='MOTORISTA_PUXADOR' and p.active and p.access_archived_at is null and btrim(p.name)<>''
  group by lower(btrim(p.name))) driver),'[]'::jsonb);
end;
$$;
create function public.nri_driver_catalog(p_unit text) returns jsonb
language sql stable security invoker set search_path='' as $$select nri_private.driver_catalog(p_unit);$$;
revoke all on function nri_private.driver_catalog(text),public.nri_driver_catalog(text) from public,anon,authenticated;
grant execute on function nri_private.driver_catalog(text),public.nri_driver_catalog(text) to authenticated;
notify pgrst,'reload schema';
commit;
