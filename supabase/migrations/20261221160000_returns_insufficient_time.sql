begin;

create or replace function disb_private.return_reason_parts_before_correction(p_unit text,p_data jsonb) returns jsonb
language plpgsql stable set search_path=public as $$
declare report_data jsonb=p_data;part jsonb;parts jsonb;result jsonb='[]';code text;label text;key text;owner text;source jsonb;part_index integer=0;begin
 if nullif(report_data->>'reason_code','') is null and nullif(report_data->>'invoice_number','') is not null then
  select r.data into source from public.delivery_return_records r where r.unit=p_unit and r.kind='REPORT'
  and r.operation_date=(report_data->>'operation_date')::date and r.data->>'customer_code'=report_data->>'customer_code'
  and r.data->>'map_number'=report_data->>'map_number' and r.data->>'invoice_number'=report_data->>'invoice_number'
  and coalesce(r.data->>'invoice_series','')=coalesce(report_data->>'invoice_series','') order by r.row_key limit 1;
  if source is not null then report_data=source;end if;
 end if;
 parts=case when jsonb_typeof(report_data->'reasons')='array' and jsonb_array_length(report_data->'reasons')>0 then report_data->'reasons' else jsonb_build_array(report_data) end;
 for part in select value from jsonb_array_elements(parts) loop
  part_index=part_index+1;
  label=coalesce(nullif(btrim(part->>'reason'),''),'Não informado');code=part->>'reason_code';
  if nullif(code,'') is null and (jsonb_array_length(parts)=1 or part_index=1) then code=report_data->>'reason_code';end if;
  key=disb_private.return_reason_key(p_unit,code,label);
  select responsible into owner from public.delivery_return_reason_owners where unit=p_unit and reason_key=key;
  result=result||jsonb_build_array(jsonb_build_object('reason_code',coalesce(code,''),'reason',label,'reason_key',key,'responsible',coalesce(owner,'SEM_RESPONSAVEL')));
 end loop;return result;
end$$;

create index delivery_return_records_customer_history on public.delivery_return_records
 (unit,kind,(data->>'customer_code'),operation_date);

create function disb_private.return_is_insufficient(p_unit text,p_data jsonb) returns boolean
language sql stable set search_path=public as $$
 select exists(
  select 1 from jsonb_array_elements(disb_private.return_reason_parts(p_unit,p_data)) part
  where part->>'reason_key' in ('C:45','C:87')
   or (part->>'reason_key' like 'T:%' and disb_private.return_reason_label_key(part->>'reason')='tempo insuficiente')
 )
$$;

create function public.returns_insufficient_page(p_unit text,p_from date,p_to date,p_offset integer default 0,p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare result jsonb;begin
 if not public.returns_can(p_unit,'RETURNS_VIEW') then raise exception 'FORBIDDEN';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366
  or p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then raise exception 'INVALID_PERIOD';end if;
 with grouped as (
  select r.operation_date,r.data->>'customer_code' customer_code,coalesce(r.data->>'map_number','') map_number,min(r.row_key) row_key
  from public.delivery_return_records r
  where r.unit=p_unit and r.kind='REPORT' and r.operation_date between p_from and p_to
   and nullif(btrim(r.data->>'customer_code'),'') is not null and disb_private.return_is_insufficient(p_unit,r.data)
  group by r.operation_date,r.data->>'customer_code',coalesce(r.data->>'map_number','')
 ), numbered as (
  select *,row_number() over(order by operation_date desc,customer_code,map_number) n
  from grouped order by operation_date desc,customer_code,map_number limit p_limit+1 offset p_offset
 ), items as (
  select g.n,public.returns_enrich(p_unit,r.data)||jsonb_build_object(
   'operation_date',g.operation_date,'customer_code',g.customer_code,'map_number',g.map_number,
   'previous_count',(select count(distinct (h.operation_date,coalesce(h.data->>'map_number','')))
    from public.delivery_return_records h
    where h.unit=p_unit and h.kind='REPORT' and h.data->>'customer_code'=g.customer_code
     and (h.operation_date<g.operation_date or (h.operation_date=g.operation_date and coalesce(h.data->>'map_number','')<>g.map_number))
     and disb_private.return_is_insufficient(p_unit,h.data))
  ) item from numbered g join public.delivery_return_records r on r.unit=p_unit and r.kind='REPORT' and r.row_key=g.row_key
 )
 select jsonb_build_object('rows',coalesce(jsonb_agg(item order by n) filter(where n<=p_offset+p_limit),'[]'::jsonb),
  'has_more',coalesce(bool_or(n>p_offset+p_limit),false),'at',now()) into result from items;
 return result;
end$$;

create function public.returns_insufficient_history(p_unit text,p_customer text,p_date date,p_map text,p_offset integer default 0,p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare result jsonb;begin
 if not public.returns_can(p_unit,'RETURNS_VIEW') then raise exception 'FORBIDDEN';end if;
 if nullif(btrim(p_customer),'') is null or p_date is null or p_map is null
  or p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then raise exception 'INVALID_PERIOD';end if;
 with grouped as (
  select r.operation_date,coalesce(r.data->>'map_number','') map_number,min(r.row_key) row_key
  from public.delivery_return_records r
  where r.unit=p_unit and r.kind='REPORT' and r.data->>'customer_code'=p_customer
   and (r.operation_date<p_date or (r.operation_date=p_date and coalesce(r.data->>'map_number','')<>p_map))
   and disb_private.return_is_insufficient(p_unit,r.data)
  group by r.operation_date,coalesce(r.data->>'map_number','')
 ), numbered as (
  select *,row_number() over(order by operation_date desc,map_number) n
  from grouped order by operation_date desc,map_number limit p_limit+1 offset p_offset
 ), items as (
  select g.n,public.returns_enrich(p_unit,r.data)||jsonb_build_object('operation_date',g.operation_date,'map_number',g.map_number) item
  from numbered g join public.delivery_return_records r on r.unit=p_unit and r.kind='REPORT' and r.row_key=g.row_key
 )
 select jsonb_build_object('rows',coalesce(jsonb_agg(item order by n) filter(where n<=p_offset+p_limit),'[]'::jsonb),
  'has_more',coalesce(bool_or(n>p_offset+p_limit),false)) into result from items;
 return result;
end$$;

revoke all on function disb_private.return_is_insufficient(text,jsonb) from public,anon,authenticated;
revoke all on function public.returns_insufficient_page(text,date,date,integer,integer),
 public.returns_insufficient_history(text,text,date,text,integer,integer) from public,anon;
grant execute on function public.returns_insufficient_page(text,date,date,integer,integer),
 public.returns_insufficient_history(text,text,date,text,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
