begin;

alter table public.delivery_return_penalties drop constraint delivery_return_penalty_dates_check;
alter table public.delivery_return_penalties add constraint delivery_return_penalty_dates_check
 check(status='BLOQUEAR' or (blocked_at is not null and release_at is not null
  and (status in ('LIBERAR','LIBERADO') or (occurrence_count>=2 and penalty_days is not null))));

create or replace function public.returns_penalty_rules(p_unit text) returns jsonb
language plpgsql stable security definer set search_path=public as $$declare result jsonb;begin
 if not public.returns_can(p_unit,'RETURNS_VIEW') then raise exception 'FORBIDDEN';end if;
 select to_jsonb(s) into result from public.delivery_return_penalty_settings s where unit=p_unit;
 return coalesce(result,jsonb_build_object('unit',p_unit,'rules',disb_private.return_penalty_defaults(),'revision',0))
  ||jsonb_build_object('calculation','rolling_60_v1');
end$$;

create or replace function disb_private.refresh_return_penalties(p_unit text default null) returns integer
language plpgsql security definer set search_path=public as $$
declare
 u text; item record; old public.delivery_return_penalties%rowtype;
 updated public.delivery_return_penalties%rowtype; rules jsonb; enriched jsonb;
 days integer; start_date date; deadline timestamptz; next_status text; note text;
 d date=(now() at time zone 'America/Sao_Paulo')::date; changed integer=0;
begin
 for u in select name from public.units where active and (p_unit is null or name=p_unit) order by name loop
  perform pg_advisory_xact_lock(hashtextextended('returns-penalties:'||u,0));
  perform disb_private.discover_return_reasons(u);
  select coalesce((select s.rules from public.delivery_return_penalty_settings s where s.unit=u),disb_private.return_penalty_defaults()) into rules;
  for item in
   with eligible as (
    select data->>'customer_code' code,count(distinct (operation_date,data->>'map_number'))::integer occurrences,
     max(operation_date) last_date,(array_agg(data order by operation_date desc,row_key desc))[1] latest,
     jsonb_agg(jsonb_build_object('operation_date',operation_date,'customer_code',data->>'customer_code',
      'customer_name',data->>'customer_name','map_number',data->>'map_number','invoice_number',data->>'invoice_number',
      'invoice_series',data->>'invoice_series','amount_cents',data->'amount_cents','volume_hl',data->'volume_hl',
      'reason',data->>'reason','reason_code',data->>'reason_code','reasons',data->'reasons',
      'responsibles',disb_private.return_reason_owners(u,data)) order by operation_date desc,row_key) basis
    from public.delivery_return_records
    where unit=u and kind='REPORT' and operation_date between d-60 and d
     and coalesce(data->>'customer_code','')<>'' and disb_private.return_penalty_eligible(u,data)
    group by data->>'customer_code'
   )
   select coalesce(e.code,p.customer_code) code,coalesce(e.occurrences,0) occurrences,
    e.last_date,e.latest,coalesce(e.basis,'[]'::jsonb) basis
   from eligible e full join (select customer_code from public.delivery_return_penalties where unit=u) p on p.customer_code=e.code
  loop
   select * into old from public.delivery_return_penalties where unit=u and customer_code=item.code for update;
   if old.id is null and item.occurrences<2 then continue;end if;
   if old.status='LIBERADO' and (item.occurrences<2 or item.last_date<=(old.released_at at time zone 'America/Sao_Paulo')::date) then continue;end if;
   days=case when item.occurrences>=2 then (rules->>least(item.occurrences,7)::text)::integer else null end;
   if old.id is null then
    enriched=public.returns_enrich(u,item.latest);
    insert into public.delivery_return_penalties(unit,customer_code,customer_name,city,seller,occurrence_count,eligible_occurrence_count,penalty_days,window_from,window_to,basis)
    values(u,item.code,coalesce(enriched->>'customer_name',item.code),coalesce(enriched->>'city',''),coalesce(enriched->>'seller',''),item.occurrences,item.occurrences,days,d-60,d,item.basis);
    changed=changed+1;
    continue;
   end if;

   if old.status in ('BLOQUEAR','LIBERADO') then
    next_status='BLOQUEAR';start_date=null;deadline=null;note='';
   else
    start_date=case when days is not null then item.last_date+1 else null end;
    deadline=case when days is not null then (start_date+days)::timestamp at time zone 'America/Sao_Paulo'
     else least(old.release_at,now()) end;
    next_status=case when days is null or deadline<=now() then 'LIBERAR' else 'BLOQUEADO' end;
    note=case when days is null then 'Menos de duas ocorrências válidas de Mercado nos últimos 60 dias.' else '' end;
   end if;
   if item.latest is not null then enriched=public.returns_enrich(u,item.latest);else enriched=null;end if;
   if (old.status,old.occurrence_count,old.eligible_occurrence_count,old.penalty_days,old.window_from,old.window_to,
       old.basis,old.penalty_start_date,old.release_at,old.eligibility_note)
      is distinct from (next_status,item.occurrences,item.occurrences,days,d-60,d,item.basis,start_date,deadline,note) then
    update public.delivery_return_penalties set status=next_status,
     customer_name=coalesce(enriched->>'customer_name',old.customer_name),city=coalesce(enriched->>'city',old.city),
     seller=coalesce(enriched->>'seller',old.seller),occurrence_count=item.occurrences,eligible_occurrence_count=item.occurrences,
     penalty_days=days,window_from=d-60,window_to=d,basis=item.basis,penalty_start_date=start_date,release_at=deadline,
     blocked_at=case when next_status='BLOQUEAR' then null else old.blocked_at end,
     released_at=case when next_status='BLOQUEAR' then null else old.released_at end,
     eligibility_note=note,revision=revision+1,updated_by=null,updated_by_name='Sistema',updated_at=now()
    where id=old.id returning * into updated;
    if old.status=updated.status and
       (old.occurrence_count,old.penalty_days,old.penalty_start_date,old.release_at)
       is distinct from (updated.occurrence_count,updated.penalty_days,updated.penalty_start_date,updated.release_at) then
     insert into public.delivery_return_penalty_audit(penalty_id,unit,event,actor_id,actor_name,previous,next)
     values(old.id,u,'RECALCULO_PRAZO',null,'Sistema',to_jsonb(old),to_jsonb(updated));
    end if;
    changed=changed+1;
   end if;
  end loop;
 end loop;
 return changed;
end$$;

revoke all on function disb_private.refresh_return_penalties(text) from public,anon,authenticated;
select disb_private.refresh_return_penalties();
notify pgrst,'reload schema';
commit;
