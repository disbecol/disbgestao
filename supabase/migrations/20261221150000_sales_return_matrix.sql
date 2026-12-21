begin;

create table public.sales_return_matrix_sellers (
 id uuid primary key default gen_random_uuid(),
 unit text not null references public.units(name),
 sector text not null check(length(btrim(sector)) between 1 and 40),
 name text not null check(length(btrim(name)) between 1 and 160),
 observation text not null default '' check(length(observation)<=2000),
 revision integer not null default 1,
 unique(unit,sector)
);
create table public.sales_return_matrix_events (
 id uuid primary key default gen_random_uuid(),
 seller_id uuid not null references public.sales_return_matrix_sellers(id),
 occurrence_date date not null,
 customer_code text not null default '' check(length(customer_code)<=40),
 customer_name text not null check(length(btrim(customer_name)) between 1 and 200),
 justification text not null check(length(btrim(justification)) between 1 and 2000),
 amount_cents bigint check(amount_cents>=0),
 case_id uuid references public.delivery_return_cases(id),
 revision integer not null default 1,
 source text not null default 'MANUAL' check(source in ('MANUAL','IMPORTACAO')),
 created_by uuid references public.profiles(id),
 updated_by uuid references public.profiles(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index sales_return_matrix_case_unique on public.sales_return_matrix_events(case_id) where case_id is not null;
create table public.sales_return_matrix_audit (
 id bigint generated always as identity primary key,
 event_id uuid not null references public.sales_return_matrix_events(id),
 actor_id uuid references public.profiles(id),
 previous jsonb,
 next jsonb not null,
 created_at timestamptz not null default now()
);
create table public.sales_return_matrix_seller_audit (
 id bigint generated always as identity primary key,
 seller_id uuid not null references public.sales_return_matrix_sellers(id),
 actor_id uuid not null references public.profiles(id),
 previous jsonb not null,
 next jsonb not null,
 created_at timestamptz not null default now()
);

create function public.sales_return_matrix_allowed() returns boolean
language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles where id=auth.uid() and active)
$$;
alter table public.sales_return_matrix_sellers enable row level security;
alter table public.sales_return_matrix_events enable row level security;
alter table public.sales_return_matrix_audit enable row level security;
alter table public.sales_return_matrix_seller_audit enable row level security;
revoke all on public.sales_return_matrix_sellers,public.sales_return_matrix_events,public.sales_return_matrix_audit,public.sales_return_matrix_seller_audit from public,anon,authenticated;
grant select on public.sales_return_matrix_sellers,public.sales_return_matrix_events,public.sales_return_matrix_audit,public.sales_return_matrix_seller_audit to authenticated;
create policy sales_matrix_read on public.sales_return_matrix_sellers for select to authenticated using(public.sales_return_matrix_allowed());
create policy sales_matrix_read on public.sales_return_matrix_events for select to authenticated using(public.sales_return_matrix_allowed());
create policy sales_matrix_read on public.sales_return_matrix_audit for select to authenticated using(public.sales_return_matrix_allowed());
create policy sales_matrix_read on public.sales_return_matrix_seller_audit for select to authenticated using(public.sales_return_matrix_allowed());

create function public.sales_return_matrix_today() returns date
language plpgsql stable security definer set search_path=public as $$begin
 if not public.sales_return_matrix_allowed() then raise exception 'FORBIDDEN';end if;
 return (now() at time zone 'America/Sao_Paulo')::date;
end$$;

create function public.sales_return_matrix_note(p_id uuid,p_revision integer,p_note text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare old public.sales_return_matrix_sellers%rowtype;v public.sales_return_matrix_sellers%rowtype;begin
 if not public.sales_return_matrix_allowed() then raise exception 'FORBIDDEN';end if;
 if p_id is null or p_revision is null or p_note is null or length(p_note)>2000 then raise exception 'INVALID_MATRIX_NOTE';end if;
 select * into old from public.sales_return_matrix_sellers where id=p_id for update;
 if old.id is null then raise exception 'MATRIX_SELLER_NOT_FOUND';end if;
 if old.revision<>p_revision then raise exception 'MATRIX_VERSION_CONFLICT';end if;
 update public.sales_return_matrix_sellers set observation=btrim(p_note),revision=revision+1 where id=p_id returning * into v;
 insert into public.sales_return_matrix_seller_audit(seller_id,actor_id,previous,next) values(p_id,auth.uid(),to_jsonb(old),to_jsonb(v));
 return to_jsonb(v);
end$$;

create function public.sales_return_matrix_save(p_id uuid,p_revision integer,p_data jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare old public.sales_return_matrix_events%rowtype;v public.sales_return_matrix_events%rowtype;
 seller public.sales_return_matrix_sellers%rowtype;linked public.delivery_return_cases%rowtype;
 occurrence date;v_code text;v_name text;v_justification text;amount bigint;v_case_id uuid;begin
 if not public.sales_return_matrix_allowed() then raise exception 'FORBIDDEN';end if;
 if p_id is null or p_revision is null or p_revision<0 or jsonb_typeof(p_data)<>'object' then raise exception 'INVALID_MATRIX_EVENT';end if;
 occurrence=(p_data->>'occurrence_date')::date;
 v_code=btrim(coalesce(p_data->>'customer_code',''));v_name=btrim(coalesce(p_data->>'customer_name',''));
 v_justification=btrim(coalesce(p_data->>'justification',''));
 amount=nullif(p_data->>'amount_cents','')::bigint;v_case_id=nullif(p_data->>'case_id','')::uuid;
 select * into seller from public.sales_return_matrix_sellers where id=(p_data->>'seller_id')::uuid;
 if seller.id is null or occurrence is null or occurrence>(now() at time zone 'America/Sao_Paulo')::date
  or length(v_code)>40 or length(v_name) not between 1 and 200
  or length(v_justification) not between 1 and 2000 or amount<0 then raise exception 'INVALID_MATRIX_EVENT';end if;
 if v_case_id is not null then
  select * into linked from public.delivery_return_cases where id=v_case_id;
  if linked.id is null or linked.unit<>seller.unit or not public.returns_can(linked.unit,'RETURNS_VIEW')
   or linked.operation_date<>occurrence or linked.customer_code<>v_code then raise exception 'INVALID_MATRIX_CASE';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('sales-return-matrix:'||p_id,0));
 select * into old from public.sales_return_matrix_events where id=p_id for update;
 if old.id is not null and old.revision=p_revision+1 and old.updated_by=auth.uid()
  and (old.seller_id,old.occurrence_date,old.customer_code,old.customer_name,old.justification,old.amount_cents,old.case_id)
   is not distinct from (seller.id,occurrence,v_code,v_name,v_justification,amount,v_case_id) then return to_jsonb(old);end if;
 if (old.id is null and p_revision<>0) or (old.id is not null and old.revision<>p_revision) then raise exception 'MATRIX_VERSION_CONFLICT';end if;
 if old.id is null then
  insert into public.sales_return_matrix_events(id,seller_id,occurrence_date,customer_code,customer_name,justification,amount_cents,case_id,created_by,updated_by)
  values(p_id,seller.id,occurrence,v_code,v_name,v_justification,amount,v_case_id,auth.uid(),auth.uid()) returning * into v;
 else
  update public.sales_return_matrix_events set seller_id=seller.id,occurrence_date=occurrence,customer_code=v_code,
   customer_name=v_name,justification=v_justification,amount_cents=amount,case_id=v_case_id,
   revision=revision+1,updated_by=auth.uid(),updated_at=now() where id=p_id returning * into v;
 end if;
 insert into public.sales_return_matrix_audit(event_id,actor_id,previous,next)
 values(v.id,auth.uid(),case when old.id is null then null else to_jsonb(old) end,to_jsonb(v));
 return to_jsonb(v);
end$$;

revoke all on function public.sales_return_matrix_allowed(),public.sales_return_matrix_today(),public.sales_return_matrix_note(uuid,integer,text),public.sales_return_matrix_save(uuid,integer,jsonb) from public,anon;
grant execute on function public.sales_return_matrix_allowed(),public.sales_return_matrix_today(),public.sales_return_matrix_note(uuid,integer,text),public.sales_return_matrix_save(uuid,integer,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
