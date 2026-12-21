begin;

alter table public.delivery_return_penalties add column penalty_start_date date;

create function disb_private.return_penalty_start(p_unit text,p_basis jsonb) returns date
language plpgsql stable set search_path=public as $$
declare latest date;begin
 select max((item->>'operation_date')::date) into latest
 from jsonb_array_elements(p_basis) item where disb_private.return_penalty_eligible(p_unit,item);
 if latest is null then raise exception 'PENALTY_BASIS_DATE_MISSING';end if;
 return latest+1;
end$$;

do $$declare constraint_name text;begin
 select conname into constraint_name from pg_constraint
 where conrelid='public.delivery_return_penalties'::regclass
 and contype='c' and pg_get_constraintdef(oid) like '%release_at > blocked_at%';
 if constraint_name is null then raise exception 'PENALTY_DATE_CONSTRAINT_MISSING';end if;
 execute format('alter table public.delivery_return_penalties drop constraint %I',constraint_name);
end$$;
alter table public.delivery_return_penalties add constraint delivery_return_penalty_dates_check
 check(status='BLOQUEAR' or (occurrence_count>=2 and penalty_days is not null and blocked_at is not null and release_at is not null));

do $$declare body text;needle text;begin
 body=pg_get_functiondef('public.returns_set_penalty_status(text,uuid,integer,uuid,text)'::regprocedure);
 needle='release_at=case when p_status=''BLOQUEADO'' then now()+make_interval(days=>penalty_days) else release_at end,';
 if strpos(body,needle)=0 then raise exception 'PENALTY_SETTER_SOURCE_CHANGED';end if;
 body=replace(body,needle,
  'penalty_start_date=case when p_status=''BLOQUEADO'' then disb_private.return_penalty_start(unit,basis) else penalty_start_date end,'||
  'release_at=case when p_status=''BLOQUEADO'' then (disb_private.return_penalty_start(unit,basis)+penalty_days)::timestamp at time zone ''America/Sao_Paulo'' else release_at end,');
 execute body;

 body=pg_get_functiondef('disb_private.refresh_return_penalties(text)'::regprocedure);
 needle='blocked_at=null,release_at=null,released_at=null,';
 if strpos(body,needle)=0 then raise exception 'PENALTY_REFRESH_SOURCE_CHANGED';end if;
 body=replace(body,needle,'blocked_at=null,penalty_start_date=null,release_at=null,released_at=null,');
 needle='greatest(blocked_at+interval ''1 microsecond'',least(release_at,now()))';
 if strpos(body,needle)=0 then raise exception 'PENALTY_ELIGIBILITY_SOURCE_CHANGED';end if;
 body=replace(body,needle,'least(release_at,now())');
 needle='if old.eligible_occurrence_count is distinct from days or (days<2 and old.status=''BLOQUEADO'') then';
 if strpos(body,needle)=0 then raise exception 'PENALTY_REVIEW_SOURCE_CHANGED';end if;
 body=replace(body,needle,E'   if days>=2 and old.status=''BLOQUEADO'' and old.penalty_start_date is distinct from disb_private.return_penalty_start(u,old.basis) then\n'||
  E'    update public.delivery_return_penalties set penalty_start_date=disb_private.return_penalty_start(u,old.basis),\n'||
  E'     release_at=(disb_private.return_penalty_start(u,old.basis)+old.penalty_days)::timestamp at time zone ''America/Sao_Paulo'',\n'||
  E'     status=case when (disb_private.return_penalty_start(u,old.basis)+old.penalty_days)::timestamp at time zone ''America/Sao_Paulo''<=now() then ''LIBERAR'' else status end,\n'||
  E'     revision=revision+1,updated_by=null,updated_by_name=''Sistema'',updated_at=now() where id=old.id;\n'||
  E'    insert into public.delivery_return_penalty_audit(penalty_id,unit,event,actor_id,actor_name,previous,next)\n'||
  E'     select old.id,u,''RECALCULO_PRAZO'',null,''Sistema'',to_jsonb(old),to_jsonb(p) from public.delivery_return_penalties p where p.id=old.id;\n'||
  E'   end if;\n   '||needle);
 execute body;
end$$;

do $$declare old public.delivery_return_penalties%rowtype;updated public.delivery_return_penalties%rowtype;start_date date;deadline timestamptz;valid_count integer;begin
 for old in select * from public.delivery_return_penalties where status='BLOQUEADO' for update loop
  select count(distinct (b->>'operation_date',b->>'map_number')) into valid_count
  from jsonb_array_elements(old.basis) b where disb_private.return_penalty_eligible(old.unit,b);
  start_date=case when valid_count>=2 then disb_private.return_penalty_start(old.unit,old.basis) else null end;
  deadline=case when start_date is not null then (start_date+old.penalty_days)::timestamp at time zone 'America/Sao_Paulo' else least(old.release_at,now()) end;
  update public.delivery_return_penalties set penalty_start_date=start_date,release_at=deadline,eligible_occurrence_count=valid_count,
   eligibility_note=case when valid_count<2 then 'Menos de duas ocorrências válidas de Mercado após classificação ou descarte.' else '' end,
   status=case when valid_count<2 or deadline<=now() then 'LIBERAR' else 'BLOQUEADO' end,
   revision=revision+1,updated_by=null,updated_by_name='Sistema',updated_at=now()
  where id=old.id returning * into updated;
  insert into public.delivery_return_penalty_audit(penalty_id,unit,event,actor_id,actor_name,previous,next)
  values(old.id,old.unit,'RECALCULO_PRAZO',null,'Sistema',to_jsonb(old),to_jsonb(updated));
 end loop;
end$$;

revoke all on function disb_private.return_penalty_start(text,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
