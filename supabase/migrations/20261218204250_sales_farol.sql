insert into public.permissions(code,module,name,description,sort_order,active) values
 ('SALES_FAROL_COMMERCIAL','Farol de Metas','Consultar Farol Comercial','Consultar o painel comercial nas próprias unidades.',10,true),
 ('SALES_FAROL_PRICE','Farol de Metas','Consultar Farol de Preço','Consultar o painel de preço nas próprias unidades.',20,true),
 ('SALES_FAROL_MANAGE','Farol de Metas','Gerenciar lançamentos','Editar metas e resultados dos faróis nas próprias unidades.',30,true)
on conflict(code) do nothing;
insert into public.role_permissions(role,permission_code) values
 ('GERENTE_VENDAS','SALES_FAROL_COMMERCIAL'),('GERENTE_PRECOS','SALES_FAROL_PRICE')
on conflict do nothing;

create schema sales_farol_private;
revoke all on schema sales_farol_private from public,anon,authenticated;
grant usage on schema sales_farol_private to authenticated;
create table sales_farol_private.periods(
 unit text not null references public.units(name),
 board text not null check(board in('commercial','price')),
 period date not null check(period between date '2020-01-01' and date '2100-12-01' and extract(day from period)=1),
 data jsonb not null default '{"month":{},"year":{}}',
 revision int not null default 0 check(revision>=0),
 updated_at timestamptz not null default now(),
 updated_by uuid references public.profiles(id) on delete set null,
 primary key(unit,board,period)
);
alter table sales_farol_private.periods enable row level security;
revoke all on sales_farol_private.periods from public,anon,authenticated;

create function sales_farol_private.access(p_unit text,p_board text,p_period date,p_op text,p_payload jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid(); v_manage boolean:=public.has_permission('SALES_FAROL_MANAGE');
 v_snapshot sales_farol_private.periods%rowtype; v_side text; v_metric text; v_row jsonb; v_weight int; v_rev int;
 v_key text; v_value jsonb; v_data jsonb; v_blank constant jsonb:='{"month":{},"year":{}}';
begin
 if v_user is null or not coalesce(public.user_has_unit(p_unit),false)
  or p_board is null or p_board not in ('commercial','price')
  or not (coalesce(v_manage,false) or coalesce(public.has_permission(case p_board when 'commercial' then 'SALES_FAROL_COMMERCIAL' else 'SALES_FAROL_PRICE' end),false))
 then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_period is null or p_period not between date '2020-01-01' and date '2100-12-01' or extract(day from p_period)<>1
 then raise exception 'FAROL_INVALID'; end if;
 if p_op='READ' then
  select * into v_snapshot from sales_farol_private.periods where unit=p_unit and board=p_board and period=p_period;
  return coalesce(v_snapshot.data,v_blank)||jsonb_build_object('revision',coalesce(v_snapshot.revision,0));
 end if;
 if not coalesce(v_manage,false) then raise exception 'FORBIDDEN' using errcode='42501'; end if;
 if p_op is distinct from 'SAVE' or jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>10000
 then raise exception 'FAROL_INVALID'; end if;
 v_side:=p_payload->>'side'; v_metric:=p_payload->>'metric'; v_row:=p_payload->'row';
 if v_side is null or v_side not in ('month','year') or jsonb_typeof(v_row) is distinct from 'object'
  or jsonb_typeof(p_payload->'revision') is distinct from 'number' or (p_payload->>'revision')!~'^[0-9]{1,9}$'
 then raise exception 'FAROL_INVALID'; end if;
 v_rev:=(p_payload->>'revision')::int;
 if p_board='commercial' then
  v_weight:=case
   when v_metric in ('cerveja-tt','high-end') then 10
   when v_metric in ('rgb','zero','nab','market-total','market-sem-rdb','atendimento','35-20','gv-nota-30','pdv-sem-falha','base-aderida','nps-disbecol','nps-ambev','falta-teorica','otif','pilar-comercial','pilar-servico') then 5
   when v_metric in ('agua','cachaca','destilados','vinho','outros') then 0
  end;
 else
  v_weight:=case when v_metric='pilar-servico' then 40 when v_metric='base-ad-task' then 30 when v_metric in ('nps-disbecol','nps-ambev') then 15 end;
 end if;
 if v_weight is null then raise exception 'FAROL_INVALID'; end if;
 for v_key,v_value in select key,value from jsonb_each(v_row) loop
  case
   when v_key in ('target','actual','attainment','points') then
    if jsonb_typeof(v_value) <> 'number' then raise exception 'FAROL_INVALID'; end if;
    if abs(v_value::numeric)>1000000000000
       or (v_key='points' and (v_weight=0 or v_value::numeric not between 0 and v_weight))
    then raise exception 'FAROL_INVALID'; end if;
   when v_key='note' then
    if jsonb_typeof(v_value)<>'string' or length(v_row->>'note')>240 then raise exception 'FAROL_INVALID'; end if;
   when v_key='expunged' then
    if jsonb_typeof(v_value)<>'boolean' then raise exception 'FAROL_INVALID'; end if;
   else raise exception 'FAROL_INVALID';
  end case;
 end loop;
 if (v_row?'points' or v_row->'expunged'='true'::jsonb) and nullif(btrim(v_row->>'note'),'') is null then raise exception 'FAROL_INVALID'; end if;
 if v_row->'expunged'='true'::jsonb and v_row?|array['target','actual','attainment','points'] then raise exception 'FAROL_INVALID'; end if;
 insert into sales_farol_private.periods(unit,board,period,updated_by) values(p_unit,p_board,p_period,v_user) on conflict do nothing;
 select * into v_snapshot from sales_farol_private.periods where unit=p_unit and board=p_board and period=p_period for update;
 if v_snapshot.revision<>v_rev then raise exception 'FAROL_CONFLICT'; end if;
 v_data:=case when v_row='{}'::jsonb then v_snapshot.data #- array[v_side,v_metric]
              else jsonb_set(v_snapshot.data,array[v_side,v_metric],v_row,true) end;
 update sales_farol_private.periods set data=v_data,revision=revision+1,updated_at=now(),updated_by=v_user
   where unit=p_unit and board=p_board and period=p_period returning * into v_snapshot;
 return v_snapshot.data||jsonb_build_object('revision',v_snapshot.revision);
end $$;
create function public.sales_farol(p_unit text,p_board text,p_period date,p_op text,p_payload jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
 select sales_farol_private.access(p_unit,p_board,p_period,p_op,p_payload)
$$;
revoke all on function public.sales_farol(text,text,date,text,jsonb),sales_farol_private.access(text,text,date,text,jsonb) from public,anon,authenticated;
grant execute on function public.sales_farol(text,text,date,text,jsonb),sales_farol_private.access(text,text,date,text,jsonb) to authenticated;
