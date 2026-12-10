-- Delivery-only manual roster. It is deliberately not part of escala_staff,
-- team composition, draft generation, weekly-rest targets or vacancy QLP.
create table escala_private.delivery_intermittents (
 id uuid primary key default gen_random_uuid(),
 unit text not null references public.units(name),
 name text not null check(length(btrim(name)) between 1 and 120),
 role text not null check(role in ('DRIVER','HELPER')),
 starts_on date not null,
 unique(unit,id), unique(unit,role,name)
);
create table escala_private.delivery_intermittent_days (
 unit text not null,
 person_id uuid not null,
 date date not null,
 mode text not null check(mode in ('ROUTE','REST','UNASSIGNED')),
 revision integer not null default 1,
 updated_at timestamptz not null default now(),
 updated_by uuid not null references public.profiles(id),
 primary key(unit,person_id,date),
 foreign key(unit,person_id) references escala_private.delivery_intermittents(unit,id)
);
create index delivery_intermittent_days_unit_date on escala_private.delivery_intermittent_days(unit,date);
alter table escala_private.delivery_intermittents enable row level security;
alter table escala_private.delivery_intermittent_days enable row level security;
revoke all on escala_private.delivery_intermittents,escala_private.delivery_intermittent_days from public,anon,authenticated;

create function escala_private.delivery_intermittent_state(p_unit text,p_month date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare first_date date; last_date date;
begin
 if not escala_private.has_access(p_unit) then raise exception 'FORBIDDEN';end if;
 if p_month is null or extract(day from p_month)<>1 or p_month not between '2020-01-01' and '2100-12-01' then raise exception 'ESCALA_MONTH_INVALID';end if;
 first_date:=p_month-interval '1 month';last_date:=p_month+interval '2 months';
 return jsonb_build_object(
  'people',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'role',i.role,'starts_on',i.starts_on) order by i.role,i.name) from escala_private.delivery_intermittents i where i.unit=p_unit and i.starts_on<last_date),'[]'::jsonb),
  'assignments',coalesce((select jsonb_agg(jsonb_build_object('person_id',d.person_id,'date',d.date,'mode',d.mode,'revision',d.revision) order by d.date,d.person_id) from escala_private.delivery_intermittent_days d where d.unit=p_unit and d.date>=first_date and d.date<last_date),'[]'::jsonb));
end;
$$;

create function escala_private.delivery_intermittent_save(p_unit text,p_date date,p_person uuid,p_mode text,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.escala_months%rowtype; old escala_private.delivery_intermittent_days%rowtype; saved escala_private.delivery_intermittent_days%rowtype;
begin
 if not escala_private.has_access(p_unit,'ESCALA_MANAGE') then raise exception 'FORBIDDEN'; end if;
 if p_date is null or p_date not between '2020-01-01' and '2100-12-31' or p_mode is null or p_mode not in ('ROUTE','REST','UNASSIGNED') or p_revision is null or p_revision<0 then raise exception 'ESCALA_INTERMIT_INVALID';end if;
 if not exists(select 1 from escala_private.delivery_intermittents i where i.unit=p_unit and i.id=p_person and i.starts_on<=p_date) then raise exception 'ESCALA_INTERMIT_INVALID';end if;
 select em.* into m from public.escala_months em where em.unit=p_unit and em.month=date_trunc('month',p_date)::date for update;
 if m.id is null then raise exception 'ESCALA_INTERMIT_SAVE_MONTH'; end if;
 if m.status<>'DRAFT' or m.planning_mode<>'INDIVIDUAL' then raise exception 'ESCALA_LOCKED';end if;
 if not exists(select 1 from public.escala_days d where d.unit=p_unit and d.month_id=m.id and d.date=p_date and not d.locked) then raise exception 'ESCALA_DAY_LOCKED';end if;
 if extract(dow from p_date)=0 or escala_private.operational_closed_date(p_unit,p_date)
   or exists(select 1 from public.escala_holidays h where h.unit=p_unit and h.date=p_date and h.enabled and h.kind<>'OPTIONAL' and not h.operates)
 then raise exception 'ESCALA_INTERMIT_CLOSED';end if;
 select d.* into old from escala_private.delivery_intermittent_days d where d.unit=p_unit and d.person_id=p_person and d.date=p_date for update;
 if old.mode=p_mode then saved:=old;
 elsif coalesce(old.revision,0)<>p_revision then raise exception 'ESCALA_VERSION_CONFLICT';
 else
  insert into escala_private.delivery_intermittent_days as iday(unit,person_id,date,mode,updated_by)
   values(p_unit,p_person,p_date,p_mode,auth.uid())
   on conflict(unit,person_id,date) do update set mode=excluded.mode,updated_by=excluded.updated_by,updated_at=now(),revision=iday.revision+1 returning * into saved;
 end if;
 return jsonb_build_object('person_id',saved.person_id,'date',saved.date,'mode',saved.mode,'revision',saved.revision);
end;
$$;

create function public.escala_intermitente_state(p_unit text,p_month date) returns jsonb
language sql stable security invoker set search_path='' as $$select escala_private.delivery_intermittent_state(p_unit,p_month)$$;
create function public.escala_intermitente_save(p_unit text,p_date date,p_person uuid,p_mode text,p_revision integer) returns jsonb
language sql security invoker set search_path='' as $$select escala_private.delivery_intermittent_save(p_unit,p_date,p_person,p_mode,p_revision)$$;
revoke all on function public.escala_intermitente_state(text,date),public.escala_intermitente_save(text,date,uuid,text,integer),escala_private.delivery_intermittent_state(text,date),escala_private.delivery_intermittent_save(text,date,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.escala_intermitente_state(text,date),public.escala_intermitente_save(text,date,uuid,text,integer),escala_private.delivery_intermittent_state(text,date),escala_private.delivery_intermittent_save(text,date,uuid,text,integer) to authenticated;
