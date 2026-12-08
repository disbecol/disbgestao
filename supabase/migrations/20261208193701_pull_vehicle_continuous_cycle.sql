-- Novos ciclos da conta da placa são contínuos; viagens congeladas mantêm a versão original.
-- Nenhum evento ou runtime existente é alterado por esta migração.
create or replace function public.pull_checklist_requirements(p_trip_id uuid)
returns table(checkpoint_code text,checklist_type text,driver_no smallint,after_action text,gate_action text,sort_order integer)
language sql stable security definer set search_path=public,pg_temp as $$
 select v.checkpoint_code,v.checklist_type,v.driver_no::smallint,
  case when t.operator_user_id is not null and t.checklist_flow_version>=4 and v.checkpoint_code='D1_UNIT_LAST'
   then 'ARRIVE_SUPPORT_RETURN' else v.after_action end,v.gate_action,v.sort_order
 from public.pull_trips t
 cross join lateral (values
  ('D1_START','DEPARTURE',1,'START_TRIP','ARRIVE_SUPPORT_OUT',10,
   t.cycle_type='PULL' and t.week_trip_type='FIRST' and not t.solo_trip),
  ('D1_SUPPORT_OUT','RETURN',1,'ARRIVE_SUPPORT_OUT','DRIVER_SWAP_OUT',20,
   t.cycle_type='PULL' and t.week_trip_type is not null and not t.solo_trip),
  ('D2_SUPPORT_OUT','DEPARTURE',2,
   case when t.checklist_flow_version>=2 then 'ARRIVE_SUPPORT_OUT' else 'DRIVER_SWAP_OUT' end,
   case when t.checklist_flow_version>=2 then 'DRIVER_SWAP_OUT' else 'ARRIVE_FACTORY' end,30,
   t.cycle_type='PULL' and t.week_trip_type is not null and not t.solo_trip),
  ('D2_SUPPORT_RETURN','RETURN',2,'ARRIVE_SUPPORT_RETURN','DRIVER_SWAP_RETURN',40,
   t.cycle_type='PULL' and t.week_trip_type is not null and not t.solo_trip),
  ('D1_SUPPORT_RETURN','DEPARTURE',1,
   case when t.checklist_flow_version>=2 then 'ARRIVE_SUPPORT_RETURN' else 'DRIVER_SWAP_RETURN' end,
   case when t.checklist_flow_version>=2 then 'DRIVER_SWAP_RETURN' else 'ARRIVE_UNIT' end,50,
   t.cycle_type='PULL' and t.week_trip_type is not null and not t.solo_trip),
  ('D1_UNIT_LAST','RETURN',1,'DRIVER_SWAP_RETURN','ARRIVE_UNIT',60,
   t.cycle_type='PULL' and t.week_trip_type='LAST' and not t.solo_trip),
  ('SOLO_START','DEPARTURE',1,'START_TRIP','ARRIVE_FACTORY',10,
   t.cycle_type='PULL' and t.week_trip_type is not null and t.solo_trip),
  ('SOLO_UNIT_LAST','RETURN',1,'LEAVE_FACTORY','ARRIVE_UNIT',60,
   t.cycle_type='PULL' and t.week_trip_type='LAST' and t.solo_trip),
  ('TRANSFER_START','DEPARTURE',1,'TRANSFER_START','TRANSFER_ARRIVE_BRANCH',10,
   t.cycle_type='TRANSFER' and t.week_trip_type is not null),
  ('TRANSFER_END','RETURN',1,'TRANSFER_LEAVE_BRANCH','TRANSFER_ARRIVE_MATRIX',60,
   t.cycle_type='TRANSFER' and t.week_trip_type is not null)
 ) v(checkpoint_code,checklist_type,driver_no,after_action,gate_action,sort_order,required)
 where t.id=p_trip_id and v.required
 and (t.operator_user_id is null or t.checklist_flow_version<4
  or v.checkpoint_code not in('D1_SUPPORT_OUT','D2_SUPPORT_OUT','D2_SUPPORT_RETURN','D1_SUPPORT_RETURN'));
$$;

create or replace function public.pull_app_freeze(p_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.pull_trips%rowtype;s jsonb;q jsonb;r jsonb;required boolean;continuous boolean;begin
 if exists(select 1 from public.pull_app_runtime where trip_id=p_id) then return;end if;
 select * into strict t from public.pull_trips where id=p_id;
 continuous:=t.operator_user_id is not null and t.checklist_flow_version>=4;
 select coalesce(jsonb_agg(jsonb_build_object('key',action_code,'label',name,'order',sort_order,
  'executor',case when t.solo_trip or continuous then 1 else coalesce(executor_driver,1) end,'legacyId',id) order by sort_order),'[]') into s
 from public.pull_steps where step_type='MAIN' and active and flow_type in(t.cycle_type,'BOTH')
 and (not t.solo_trip or not coalesce(skip_when_solo,false))
 and (not continuous or action_code not in('DRIVER_SWAP_OUT','DRIVER_SWAP_RETURN'));
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'text',question,'critical',critical,'active',true,'order',sort_order) order by sort_order),'[]') into q from public.pull_checklist_questions where active;
 required:=coalesce((select checklist_enabled from public.pull_settings where singleton),false) and t.week_trip_type is not null;
 select coalesce(jsonb_agg(jsonb_build_object('checkpoint',checkpoint_code,'label',replace(checkpoint_code,'_',' '),'type',checklist_type,'driverNo',driver_no,
  'afterAction',case when continuous and checkpoint_code='D1_UNIT_LAST' then 'ARRIVE_SUPPORT_RETURN' else after_action end,
  'gateStage',gate_action,'order',sort_order) order by sort_order),'[]') into r
 from public.pull_checklist_requirements(t.id)
 where (t.checklist_flow_version<3 or checkpoint_code not in('D1_START','SOLO_START','TRANSFER_START'))
 and (not continuous or checkpoint_code not in('D1_SUPPORT_OUT','D2_SUPPORT_OUT','D2_SUPPORT_RETURN','D1_SUPPORT_RETURN'));
 insert into public.pull_app_runtime(trip_id,workflow_version,steps,questions,requirements,checklist_required)
 values(t.id,t.checklist_flow_version,s,q,case when required then r else '[]' end,required) on conflict do nothing;
end;$$;
revoke all on function public.pull_app_freeze(uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pull_app_start(p_plan uuid, p_body jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare p public.profiles%rowtype;plan public.pull_trip_plans%rowtype;meta public.pull_app_plan_runtime%rowtype;
 prior public.pull_app_receipts%rowtype;t public.pull_trips%rowtype;prev public.pull_trips%rowtype;r public.pull_app_runtime%rowtype;
 cid uuid:=(p_body->>'commandId')::uuid;payload jsonb:=p_body||jsonb_build_object('_planId',p_plan);
 at_time timestamptz:=(p_body->>'occurredAt')::timestamptz;first_step jsonb;n jsonb;event_id uuid;code text;required boolean;checkpoint text;operator_id uuid;begin
 p:=public.pull_app_guard('PULL_TRIP');if cid is null then perform public.pull_app_error('INVALID_COMMAND','Identificador de início obrigatório.');end if;
 perform pg_advisory_xact_lock(hashtextextended('pull-command:'||cid::text,0));
 select * into prior from public.pull_app_receipts where command_id=cid;
 if found then
  if prior.actor_id<>p.id or prior.payload<>payload then perform public.pull_app_error('COMMAND_ID_REUSED','Este identificador já foi usado com outro conteúdo.',409);end if;
  return public.pull_app_receipt(cid,true);
 end if;
 perform pg_advisory_xact_lock(72940117);
 select * into plan from public.pull_trip_plans where id=p_plan for update;
 if plan.id is null then perform public.pull_app_error('NOT_FOUND','Programação não encontrada.',404);end if;
 perform public.assert_user_unit(plan.origin_unit);
 operator_id:=public.pull_app_vehicle_account(plan.plate,plan.origin_unit);
 if operator_id is not null then
  if p.role<>'CARRETA_PUXADA' or p.id is distinct from operator_id then perform public.pull_app_error('VEHICLE_ACCOUNT_REQUIRED','Inicie a viagem no celular da carreta, usando o usuário da placa.',403);end if;
 elsif p.role='CARRETA_PUXADA' or p.id is distinct from plan.driver1_id then perform public.pull_app_error('WRONG_DRIVER','Confira o usuário responsável por iniciar esta viagem.',403);end if;
 if plan.status<>'PLANNED' then perform public.pull_app_error('PLAN_NOT_AVAILABLE','Esta programação já foi iniciada ou cancelada.',409);end if;
 if at_time is null or at_time<now()-interval '5 minutes' or at_time>now()+interval '5 minutes' then perform public.pull_app_error('START_REQUEST_EXPIRED','Atualize a programação e tente iniciar novamente.',422);end if;
 perform public.pull_app_validate_location(p_body);
 if not exists(select 1 from public.units where name=plan.origin_unit and active) or not exists(select 1 from public.pull_vehicles where plate=plan.plate and active)
  or not exists(select 1 from public.profiles where id=plan.driver1_id and active and role='MOTORISTA_PUXADOR')
  or not exists(select 1 from public.user_units where user_id=plan.driver1_id and unit_name=plan.origin_unit)
  or (not plan.solo_trip and (not exists(select 1 from public.profiles where id=plan.driver2_id and active and role='MOTORISTA_PUXADOR') or not exists(select 1 from public.user_units where user_id=plan.driver2_id and unit_name=plan.origin_unit))) then
  perform public.pull_app_error('INVALID_PLAN','Confira a placa, os motoristas e o acesso à unidade desta programação.');end if;
 select * into meta from public.pull_app_plan_runtime where plan_id=p_plan;
 required:=coalesce(meta.checklist_required,false) and coalesce((select checklist_enabled from public.pull_settings where singleton),false);
 select * into prev from public.pull_trips where plate=plan.plate and status='ARRIVED' and next_started_at is null and ended_at is not null order by ended_at desc limit 1 for update;
 if prev.id is not null and prev.ended_at>at_time then perform public.pull_app_error('INVALID_TIME','O início não pode ser anterior à chegada da viagem anterior.');end if;
 select 'PUX-'||lpad((coalesce(max(nullif(regexp_replace(trip_code,'[^0-9]','','g'),'')::bigint),0)+1)::text,6,'0') into code from public.pull_trips;
 insert into public.pull_trips(trip_code,origin_unit,plate,carrier,factory,driver1_id,driver1_name,driver2_id,driver2_name,active_driver_id,active_driver_name,started_at,start_latitude,start_longitude,start_accuracy,cycle_type,solo_trip,appointment_at,week_trip_type,checklist_flow_version,operator_user_id)
 values(code,plan.origin_unit,plan.plate,plan.carrier,plan.factory,plan.driver1_id,plan.driver1_name,coalesce(plan.driver2_id,plan.driver1_id),coalesce(plan.driver2_name,plan.driver1_name),plan.driver1_id,plan.driver1_name,at_time,(p_body#>>'{location,latitude}')::float8,(p_body#>>'{location,longitude}')::float8,(p_body#>>'{location,accuracy}')::float8,plan.cycle_type,plan.solo_trip,plan.scheduled_at,case when required then coalesce(plan.week_trip_type,'ROUTINE') end,case when operator_id is not null then 4 else 3 end,operator_id) returning * into t;
 if required then update public.pull_app_runtime set questions=meta.questions where trip_id=t.id;end if;
 select * into strict r from public.pull_app_runtime where trip_id=t.id;
 select s into first_step from jsonb_array_elements(r.steps) s order by (s->>'order')::int limit 1;
 if first_step->>'key' is distinct from (case when t.cycle_type='TRANSFER' then 'TRANSFER_START' else 'START_TRIP' end) then perform public.pull_app_error('INVALID_WORKFLOW','A etapa de saída não está configurada corretamente.');end if;
 if required and (t.cycle_type='TRANSFER' or t.solo_trip or t.week_trip_type='FIRST') then
  checkpoint:=case when t.cycle_type='TRANSFER' then 'TRANSFER_START' when t.solo_trip then 'SOLO_START' else 'D1_START' end;
  perform public.pull_app_checklist(t.id,p_body,jsonb_build_object('checkpoint',checkpoint,'type','DEPARTURE','driverNo',1),at_time);
 end if;
 insert into public.pull_events(trip_id,step_id,step_name,action_code,step_order,user_id,user_name,recorded_at,device_at,latitude,longitude,gps_accuracy,geofence_status,app_received_at,app_location_status,app_location)
 values(t.id,(first_step->>'legacyId')::uuid,first_step->>'label',first_step->>'key',(first_step->>'order')::int,p.id,p.name,at_time,at_time,t.start_latitude,t.start_longitude,t.start_accuracy,'NOT_APPLICABLE',clock_timestamp(),coalesce(p_body->>'locationStatus','Unavailable'),p_body->'location') returning id into event_id;
 if prev.id is not null then update public.pull_trips set next_started_at=at_time,kpi_status='CLOSED' where id=prev.id;end if;
 update public.pull_trip_plans set status='STARTED',trip_id=t.id,updated_by=p.id,updated_at=now() where id=plan.id;
 n:=public.pull_app_snapshot(t.id)->'nextStep';
 update public.pull_trips set active_driver_id=coalesce((n->>'driverUserId')::uuid,plan.driver1_id),active_driver_name=coalesce(n->>'driverName',plan.driver1_name) where id=t.id;
 insert into public.pull_app_receipts(command_id,actor_id,trip_id,payload,event_id) values(cid,p.id,t.id,payload,event_id);
 return public.pull_app_receipt(cid);
end;$function$;
revoke all on function public.pull_app_start(uuid,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
