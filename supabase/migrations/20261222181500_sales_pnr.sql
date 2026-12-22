insert into public.permissions(code,module,name,description,sort_order,active) values
 ('SALES_PNR_VIEW','PNR','Consultar PNR','Consultar o quadro e os resultados do PNR nas unidades autorizadas.',10,true),
 ('SALES_PNR_MANAGE','PNR','Editar PNR','Lançar metas, realizados e pontos do PNR nas unidades autorizadas.',20,true)
on conflict(code) do nothing;
insert into public.role_permissions(role,permission_code) values ('GERENTE_VENDAS','SALES_PNR_VIEW')
on conflict do nothing;

create schema sales_pnr_private;
revoke all on schema sales_pnr_private from public,anon,authenticated;
create table sales_pnr_private.snapshots(
 unit text not null references public.units(name),
 year integer not null check(year between 2026 and 2100),
 cells jsonb not null default '{}',
 revision integer not null default 0,
 updated_at timestamptz not null default now(),
 updated_by uuid references public.profiles(id) on delete set null,
 primary key(unit,year)
);
alter table sales_pnr_private.snapshots enable row level security;
revoke all on sales_pnr_private.snapshots from public,anon,authenticated;

create function public.sales_pnr(p_unit text,p_year integer,p_edit jsonb default null)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid(); v_manage boolean:=coalesce(public.has_permission('SALES_PNR_MANAGE'),false);
 s sales_pnr_private.snapshots%rowtype; v_metric text; v_period text; v_row jsonb; v_max integer;
 k text; val jsonb; v_key text;
begin
 if v_user is null or not coalesce(public.user_has_unit(p_unit),false)
 or not (v_manage or coalesce(public.has_permission('SALES_PNR_VIEW'),false))
 then raise exception 'PNR_FORBIDDEN' using errcode='42501'; end if;
 if p_year is null or p_year not between 2026 and 2100 then raise exception 'PNR_INVALID'; end if;
 if p_edit is null then
  select * into s from sales_pnr_private.snapshots where unit=p_unit and year=p_year;
  return jsonb_build_object('cells',coalesce(s.cells,'{}'),'revision',coalesce(s.revision,0));
 end if;
 if not v_manage then raise exception 'PNR_FORBIDDEN' using errcode='42501'; end if;
 if jsonb_typeof(p_edit) is distinct from 'object' or octet_length(p_edit::text)>2048
 or jsonb_typeof(p_edit->'revision') is distinct from 'number'
 or (p_edit->>'revision') !~ '^[0-9]{1,9}$'
 then raise exception 'PNR_INVALID'; end if;
 v_metric:=p_edit->>'metric'; v_period:=p_edit->>'period'; v_row:=p_edit->'row';
 v_max:=case
  when v_metric in ('pagv','stockout','nps','sem-alcool','match') then 30
  when v_metric in ('toos','nab') then 40
  when v_metric in ('expansao','refri-zero','marketplace','ze-delivery','dist-rgb','dist-foco') then 20
  when v_metric in ('cerveja-tt','rgb','high-end') then 50 end;
 if v_max is null or v_period is null or v_period !~ '^(score|mt|ytd|0[1-9]|1[0-2])$'
 or jsonb_typeof(v_row) is distinct from 'object'
 then raise exception 'PNR_INVALID'; end if;
 for k,val in select key,value from jsonb_each(v_row) loop
  if jsonb_typeof(val)<>'number' or (v_period='score' and k<>'points')
   or (v_period<>'score' and k not in ('target','actual'))
  then raise exception 'PNR_INVALID'; end if;
  if abs(val::numeric)>1000000000000 or (k='points' and val::numeric not between 0 and v_max)
  then raise exception 'PNR_INVALID'; end if;
 end loop;
 v_key:=v_period||':'||v_metric;
 insert into sales_pnr_private.snapshots(unit,year,updated_by) values(p_unit,p_year,v_user) on conflict do nothing;
 select * into s from sales_pnr_private.snapshots where unit=p_unit and year=p_year for update;
 if s.revision<>(p_edit->>'revision')::int then raise exception 'PNR_CONFLICT'; end if;
 update sales_pnr_private.snapshots
 set cells=case when v_row='{}'::jsonb then s.cells-v_key else jsonb_set(s.cells,array[v_key],v_row,true) end,
 revision=s.revision+1,updated_by=v_user,updated_at=now()
 where unit=p_unit and year=p_year returning * into s;
 return jsonb_build_object('cells',s.cells,'revision',s.revision);
end $$;
revoke all on function public.sales_pnr(text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.sales_pnr(text,integer,jsonb) to authenticated;
