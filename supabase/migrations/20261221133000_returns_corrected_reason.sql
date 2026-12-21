begin;

create table public.delivery_return_reason_corrections (
 unit text not null references public.units(name),
 operation_date date not null,
 customer_code text not null,
 map_number text not null,
 reason_code text not null,
 revision integer not null default 1,
 updated_by uuid not null references public.profiles(id),
 updated_by_name text not null,
 updated_at timestamptz not null default now(),
 primary key(unit,operation_date,customer_code,map_number)
);
create table public.delivery_return_correction_audit (
 id bigint generated always as identity primary key,
 unit text not null references public.units(name),
 operation_date date not null,
 customer_code text not null,
 map_number text not null,
 actor_id uuid not null references public.profiles(id),
 actor_name text not null,
 previous jsonb,
 next jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.delivery_return_reason_corrections enable row level security;
alter table public.delivery_return_correction_audit enable row level security;
revoke all on public.delivery_return_reason_corrections,public.delivery_return_correction_audit from public,anon,authenticated;
grant select on public.delivery_return_reason_corrections,public.delivery_return_correction_audit to authenticated;
create policy returns_correction_read on public.delivery_return_reason_corrections for select to authenticated using(public.returns_can(unit,'RETURNS_VIEW'));
create policy returns_correction_audit_read on public.delivery_return_correction_audit for select to authenticated using(public.returns_can(unit,'RETURNS_VIEW'));

create function disb_private.corrected_return_reason(p_unit text,p_data jsonb) returns jsonb
language sql stable set search_path=public as $$
 select to_jsonb(c)||jsonb_build_object('description',o.description,'responsible',o.responsible)
 from public.delivery_return_reason_corrections c
 join public.delivery_return_reason_owners o on o.unit=c.unit and o.reason_key='C:'||c.reason_code
 where c.unit=p_unit and c.operation_date=(p_data->>'operation_date')::date
 and c.customer_code=p_data->>'customer_code' and c.map_number=coalesce(p_data->>'map_number','')
$$;

do $$declare body text;begin
 body=pg_get_functiondef('public.returns_enrich(text,jsonb)'::regprocedure);
 if strpos(body,'public.returns_enrich(')=0 then raise exception 'RETURNS_ENRICH_SOURCE_CHANGED';end if;
 execute replace(body,'public.returns_enrich(','disb_private.returns_enrich_before_correction(');
 body=pg_get_functiondef('disb_private.return_reason_parts(text,jsonb)'::regprocedure);
 if strpos(body,'disb_private.return_reason_parts(')=0 then raise exception 'RETURNS_REASON_SOURCE_CHANGED';end if;
 execute replace(body,'disb_private.return_reason_parts(','disb_private.return_reason_parts_before_correction(');
 body=pg_get_functiondef('public.returns_customer_occurrences(text,uuid)'::regprocedure);
 if strpos(body,'public.returns_customer_occurrences(')=0 then raise exception 'RETURNS_OCCURRENCES_SOURCE_CHANGED';end if;
 execute replace(body,'public.returns_customer_occurrences(','disb_private.returns_customer_occurrences_before_correction(');
end$$;

create function disb_private.apply_return_correction(p_unit text,p_data jsonb) returns jsonb
language plpgsql stable set search_path=public as $$
declare correction jsonb;begin
 if not (p_data ? 'reason' or p_data ? 'reasons') then return p_data;end if;
 correction=disb_private.corrected_return_reason(p_unit,p_data);
 if correction is null then return p_data;end if;
 return p_data||jsonb_build_object(
  'original_reason',p_data->>'reason','original_reason_code',p_data->>'reason_code',
  'original_reasons',p_data->'reasons','reason_correction',correction,
  'reason',correction->>'description','reason_code',correction->>'reason_code',
  'reasons',jsonb_build_array(jsonb_build_object('reason',correction->>'description','reason_code',correction->>'reason_code',
   'amount_cents',p_data->'amount_cents','volume_hl',p_data->'volume_hl')));
end$$;

create or replace function public.returns_enrich(p_unit text,p_data jsonb) returns jsonb
language sql stable security definer set search_path=public as $$
 select disb_private.apply_return_correction(p_unit,disb_private.returns_enrich_before_correction(p_unit,p_data))
$$;

create or replace function public.returns_customer_occurrences(p_unit text,p_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare result jsonb;begin
 result=disb_private.returns_customer_occurrences_before_correction(p_unit,p_id);
 return jsonb_set(result,'{rows}',coalesce((select jsonb_agg(disb_private.apply_return_correction(p_unit,row.value) order by row.ordinality)
  from jsonb_array_elements(result->'rows') with ordinality row(value,ordinality)),'[]'::jsonb));
end$$;

create or replace function disb_private.return_reason_parts(p_unit text,p_data jsonb) returns jsonb
language plpgsql stable set search_path=public as $$
declare correction jsonb;begin
 correction=disb_private.corrected_return_reason(p_unit,p_data);
 if correction is null then return disb_private.return_reason_parts_before_correction(p_unit,p_data);end if;
 return jsonb_build_array(jsonb_build_object('reason_code',correction->>'reason_code','reason',correction->>'description',
  'reason_key','C:'||(correction->>'reason_code'),'responsible',correction->>'responsible'));
end$$;

create function public.returns_correct_reason(p_unit text,p_case_id uuid,p_revision integer,p_code text,p_operation uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare audited public.delivery_return_cases%rowtype;old public.delivery_return_reason_corrections%rowtype;
 current_correction public.delivery_return_reason_corrections%rowtype;op public.delivery_return_operations%rowtype;
 payload jsonb;result jsonb;actor text;begin
 if not public.returns_can(p_unit,'RETURNS_VIEW') or not public.returns_can(p_unit,'RETURNS_EDIT') then raise exception 'FORBIDDEN';end if;
 if p_case_id is null or p_operation is null or p_revision is null or p_revision<0
 or coalesce(p_code,'') not in ('23','34','37','38','39','40','41','42','43','50','52','53','55','60','61','62','63','64','65','68','70','71','72','73','74','76','80','81','82','83','85','86','87','89','92','93','99','45','33','58','88') then
  raise exception 'INVALID_CORRECTED_REASON';
 end if;
 payload=jsonb_build_object('kind','REASON_CORRECTION','case_id',p_case_id,'revision',p_revision,'code',p_code);
 perform pg_advisory_xact_lock(hashtextextended('returns-penalties:'||p_unit,0));
 perform pg_advisory_xact_lock(hashtextextended('returns-operation:'||p_operation,0));
 select * into op from public.delivery_return_operations where id=p_operation;
 if found then
  if op.unit<>p_unit or op.actor_id<>auth.uid() or op.payload<>payload then raise exception 'OPERATION_CONFLICT';end if;
  return op.result;
 end if;
 select * into audited from public.delivery_return_cases where id=p_case_id and unit=p_unit for update;
 if not found then raise exception 'RETURN_AUDIT_NOT_FOUND';end if;
 if not exists(select 1 from public.delivery_return_records r where r.unit=p_unit and r.kind='REPORT'
  and r.operation_date=audited.operation_date and r.data->>'customer_code'=audited.customer_code and r.data->>'map_number'=audited.map_number)
 then raise exception 'OCCURRENCE_NOT_FOUND';end if;
 perform disb_private.seed_return_reasons(p_unit);
 select * into old from public.delivery_return_reason_corrections where unit=p_unit and operation_date=audited.operation_date
  and customer_code=audited.customer_code and map_number=audited.map_number for update;
 if coalesce(old.revision,0)<>p_revision then raise exception 'REASON_CORRECTION_CONFLICT';end if;
 select name into actor from public.profiles where id=auth.uid();
 insert into public.delivery_return_reason_corrections(unit,operation_date,customer_code,map_number,reason_code,updated_by,updated_by_name)
 values(p_unit,audited.operation_date,audited.customer_code,audited.map_number,p_code,auth.uid(),actor)
 on conflict(unit,operation_date,customer_code,map_number) do update set
  reason_code=excluded.reason_code,revision=delivery_return_reason_corrections.revision+1,
  updated_by=excluded.updated_by,updated_by_name=excluded.updated_by_name,updated_at=now()
 returning * into current_correction;
 insert into public.delivery_return_correction_audit(unit,operation_date,customer_code,map_number,actor_id,actor_name,previous,next)
 values(p_unit,audited.operation_date,audited.customer_code,audited.map_number,auth.uid(),actor,
  case when old.unit is null then null else to_jsonb(old) end,to_jsonb(current_correction));
 perform disb_private.refresh_return_penalties(p_unit);
 result=to_jsonb(current_correction);
 insert into public.delivery_return_operations values(p_operation,auth.uid(),p_unit,payload,result);
 return result;
end$$;
revoke all on function public.returns_enrich(text,jsonb),disb_private.corrected_return_reason(text,jsonb),
 disb_private.apply_return_correction(text,jsonb),disb_private.returns_customer_occurrences_before_correction(text,uuid),
 disb_private.returns_enrich_before_correction(text,jsonb),disb_private.return_reason_parts_before_correction(text,jsonb) from public,anon,authenticated;
revoke all on function public.returns_correct_reason(text,uuid,integer,text,uuid) from public,anon;
grant execute on function public.returns_correct_reason(text,uuid,integer,text,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
