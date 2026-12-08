begin;

-- Keep existing records without a classification; require an explicit choice
-- on subsequent saves. Monitoring status remains separate from report matches.
alter table public.delivery_return_monitoring add constraint returns_monitoring_status_valid check (
 not(data?'status') or (jsonb_typeof(data->'status')='string' and coalesce(data->>'status' in
 ('EM_TRATAMENTO','AGUARDANDO_REPASSE','DEVOLVIDO','PARCIAL','REVERTIDO'),false))
);
do $migration$
declare source text;anchor text;
begin
 source:=replace(pg_get_functiondef('public.returns_save_monitoring(uuid,text,integer,uuid,jsonb)'::regprocedure),chr(13),'');
 anchor:=' clean=jsonb_build_object(';
 if (length(source)-length(replace(source,anchor,'')))/length(anchor)<>1 then raise exception 'RETURNS_MONITORING_SAVE_CHANGED';end if;
 source:=replace(source,anchor,$patch$
 if jsonb_typeof(p_data->'status') is distinct from 'string' or coalesce(p_data->>'status','') not in
 ('EM_TRATAMENTO','AGUARDANDO_REPASSE','DEVOLVIDO','PARCIAL','REVERTIDO') then raise exception 'INVALID_MONITORING_STATUS';end if;
 clean=jsonb_build_object('status',p_data->>'status',$patch$);
 execute source;
end;$migration$;

create schema if not exists returns_monitoring_private;
revoke all on schema returns_monitoring_private from public,anon;
grant usage on schema returns_monitoring_private to authenticated;

create function returns_monitoring_private.set_status(p_id uuid,p_unit text,p_revision integer,p_operation uuid,p_status text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare old public.delivery_return_monitoring%rowtype;v public.delivery_return_monitoring%rowtype;
 op public.delivery_return_monitoring_operations%rowtype;payload jsonb;actor text;result jsonb;
begin
 if not public.returns_can(p_unit,'RETURNS_EDIT') or not public.returns_can(p_unit,'RETURNS_VIEW') then raise exception 'FORBIDDEN';end if;
 if p_id is null or p_revision is null or p_revision<1 or p_operation is null then raise exception 'INVALID_MONITORING';end if;
 if p_status is null or p_status not in ('EM_TRATAMENTO','AGUARDANDO_REPASSE','DEVOLVIDO','PARCIAL','REVERTIDO') then raise exception 'INVALID_MONITORING_STATUS';end if;
 payload:=jsonb_build_object('action','STATUS','id',p_id,'revision',p_revision,'status',p_status);
 perform pg_advisory_xact_lock(hashtextextended('returns-monitoring-operation:'||p_operation,0));
 select * into op from public.delivery_return_monitoring_operations where id=p_operation;
 if found then
  if op.unit<>p_unit or op.actor_id<>auth.uid() or op.payload<>payload then raise exception 'MONITORING_OPERATION_CONFLICT';end if;
  return op.result;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('returns-monitoring:'||p_id,0));
 select * into old from public.delivery_return_monitoring where id=p_id for update;
 if not found then raise exception 'MONITORING_NOT_FOUND';end if;
 if old.unit<>p_unit then raise exception 'FORBIDDEN';end if;
 if old.revision<>p_revision then raise exception 'MONITORING_VERSION_CONFLICT';end if;
 select name into actor from public.profiles where id=auth.uid();
 update public.delivery_return_monitoring set data=jsonb_set(data,'{status}',to_jsonb(p_status)),revision=revision+1,
  updated_by=auth.uid(),updated_by_name=actor,updated_at=now() where id=p_id returning * into v;
 insert into public.delivery_return_monitoring_audit(monitoring_id,unit,actor_id,actor_name,previous,next)
 values(p_id,p_unit,auth.uid(),actor,to_jsonb(old),to_jsonb(v));
 result:=(to_jsonb(v)-'data')||v.data;
 insert into public.delivery_return_monitoring_operations values(p_operation,auth.uid(),p_unit,payload,result);
 return result;
end;$$;
revoke all on function returns_monitoring_private.set_status(uuid,text,integer,uuid,text) from public,anon,authenticated;
grant execute on function returns_monitoring_private.set_status(uuid,text,integer,uuid,text) to authenticated;

create function public.returns_set_monitoring_status(p_id uuid,p_unit text,p_revision integer,p_operation uuid,p_status text)
returns jsonb language sql security invoker set search_path=public,pg_temp as $$
 select returns_monitoring_private.set_status(p_id,p_unit,p_revision,p_operation,p_status);
$$;
revoke all on function public.returns_set_monitoring_status(uuid,text,integer,uuid,text) from public,anon;
grant execute on function public.returns_set_monitoring_status(uuid,text,integer,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
