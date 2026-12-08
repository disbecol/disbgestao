-- Garrafeira transparente de 600 ml: quantidade independente das verdes e marrons.
begin;
insert into public.rotating_asset_products(sap_code,asset_code,description,sort_order,active)
values(null,null,'GFA TRANSPARENTE 600ML',25,true)
on conflict(description) do update set active=true,sort_order=excluded.sort_order;

alter table public.container_conferences add column g600_clear integer not null default 0 check(g600_clear>=0);
alter table public.maps add column g600_clear integer check(g600_clear>=0);

create schema if not exists conference_private;
revoke all on schema conference_private from public,anon;
grant usage on schema conference_private to authenticated;
CREATE OR REPLACE FUNCTION conference_private.create_conference_v2(p_payload jsonb)
 RETURNS public.container_conferences
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_profile public.profiles%rowtype;
  v_now timestamp;
  v_numbers text[];
  v_number text;
  v_sales jsonb:=coalesce(p_payload->'sales','[]'::jsonb);
  v_sale jsonb;
  v_type text;
  v_mode text;
  v_quantity text;
  v_row public.container_conferences%rowtype;
begin
  if not public.has_permission('CONF_CREATE') then raise exception 'FORBIDDEN'; end if;
  select * into v_profile from public.profiles where id=auth.uid() and active=true;
  if v_profile.id is null then raise exception 'UNAUTHORIZED'; end if;
  if jsonb_typeof(p_payload->'map_numbers')<>'array' then raise exception 'CONFERENCIA_MAPA_INVALIDO'; end if;
  select array_agg(value order by ordinality) into v_numbers from jsonb_array_elements_text(p_payload->'map_numbers') with ordinality as input(value,ordinality);
  if cardinality(v_numbers) is null or cardinality(v_numbers)=0 then raise exception 'CONFERENCIA_MAPA_INVALIDO'; end if;
  if cardinality(v_numbers)<>(select count(distinct x) from unnest(v_numbers) x) then raise exception 'CONFERENCIA_MAPA_DUPLICADO'; end if;
  foreach v_number in array v_numbers loop
    if v_number !~ '^[0-9]{1,12}$' then raise exception 'CONFERENCIA_MAPA_INVALIDO'; end if;
  end loop;
  if cardinality(v_numbers)>1 then
    foreach v_number in array v_numbers loop
      if not exists(select 1 from public.maps where map_number=v_number) then raise exception 'CONFERENCIA_MAPA_SEM_BASE: %',v_number; end if;
    end loop;
  end if;
  if jsonb_typeof(v_sales)<>'array' then raise exception 'CONFERENCIA_VENDA_INVALIDA'; end if;
  for v_sale in select value from jsonb_array_elements(v_sales) loop
    v_type:=v_sale->>'type'; v_mode:=v_sale->>'mode'; v_quantity:=v_sale->>'quantity';
    if coalesce(v_type,'') not in ('g300','g600_green','g600_clear','g600_brown','g_litrao','keg30','keg50','chapatex','pbr1','pbr2')
       or v_quantity is null or v_quantity !~ '^[0-9]+$' or v_quantity::bigint<1 or v_quantity::bigint>2147483647
       or (v_type in ('g300','g600_green','g600_clear','g600_brown','g_litrao') and coalesce(v_mode,'') not in ('crate','bottle','both'))
       or (v_type in ('keg30','keg50','chapatex','pbr1','pbr2') and v_mode is distinct from 'item') then
      raise exception 'CONFERENCIA_VENDA_INVALIDA';
    end if;
  end loop;
  v_now:=timezone('America/Fortaleza',now());
  insert into public.container_conferences(conference_date,conference_time,checker_id,checker_username,checker_name,map_number,map_numbers,g300,g600_green,g600_clear,g600_brown,g_litrao,keg30,keg50,chapatex,pbr1,pbr2,sales)
  values(v_now::date,v_now::time,auth.uid(),v_profile.username,v_profile.name,v_numbers[1],v_numbers,
    (p_payload->>'g300')::integer,(p_payload->>'g600_green')::integer,coalesce((p_payload->>'g600_clear')::integer,0),(p_payload->>'g600_brown')::integer,
    (p_payload->>'g_litrao')::integer,(p_payload->>'keg30')::integer,(p_payload->>'keg50')::integer,
    (p_payload->>'chapatex')::integer,(p_payload->>'pbr1')::integer,(p_payload->>'pbr2')::integer,v_sales)
  returning * into v_row;
  if least(v_row.g300,v_row.g600_green,v_row.g600_clear,v_row.g600_brown,v_row.g_litrao,v_row.keg30,v_row.keg50,v_row.chapatex,v_row.pbr1,v_row.pbr2)<0 then raise exception 'CONFERENCIA_QUANTIDADE_INVALIDA'; end if;
  return v_row;
end;
$function$
;
revoke all on function conference_private.create_conference_v2(jsonb) from public,anon;
grant execute on function conference_private.create_conference_v2(jsonb) to authenticated;

create or replace function public.create_container_conference_v2(p_payload jsonb) returns public.container_conferences
language sql security invoker set search_path='' as $function$
 select conference_private.create_conference_v2(p_payload);
$function$;
revoke all on function public.create_container_conference_v2(jsonb) from public,anon;
grant execute on function public.create_container_conference_v2(jsonb) to authenticated;

-- Preserva a autenticação por segredo e os privilégios da integração existente.
CREATE OR REPLACE FUNCTION public.sync_maps_from_sheet(p_secret text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'extensions'
AS $function$
declare
  v_expected_hash text;
  v_received_hash text;
  v_row jsonb;
  v_map text;
  v_date date;
  v_existing boolean;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_received integer := 0;
begin
  if p_secret is null or length(p_secret) < 20 then
    raise exception 'TOKEN_INVALIDO';
  end if;

  select secret_hash
    into v_expected_hash
  from private.integration_secrets
  where integration_name = 'maps_google_sheets';

  if v_expected_hash is null then
    raise exception 'TOKEN_NAO_CONFIGURADO';
  end if;

  v_received_hash := encode(digest(p_secret, 'sha256'), 'hex');
  if v_received_hash <> v_expected_hash then
    raise exception 'TOKEN_INVALIDO';
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'PAYLOAD_INVALIDO';
  end if;

  if jsonb_array_length(p_rows) > 5000 then
    raise exception 'LIMITE_DE_5000_MAPAS_POR_SINCRONIZACAO';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows)
  loop
    v_received := v_received + 1;
    v_map := regexp_replace(coalesce(v_row->>'map_number',''), E'\\D', '', 'g');
    v_date := nullif(v_row->>'map_date','')::date;

    if v_map = '' or v_date is null then
      raise exception 'MAPA_OU_DATA_INVALIDO_NO_ITEM_%', v_received;
    end if;

    select exists(
      select 1 from public.maps m
      where m.map_number = v_map and m.map_date = v_date
    ) into v_existing;

    insert into public.maps(
      map_number, map_date, city, driver, helper1, helper2,
      g300, g600_green, g600_clear, g600_brown, g_litrao, keg30, keg50,
      updated_at, synced_at, sync_source
    ) values (
      v_map,
      v_date,
      btrim(coalesce(v_row->>'city','')),
      btrim(coalesce(v_row->>'driver','')),
      btrim(coalesce(v_row->>'helper1','')),
      btrim(coalesce(v_row->>'helper2','')),
      greatest(0, coalesce((v_row->>'g300')::integer,0)),
      greatest(0, coalesce((v_row->>'g600_green')::integer,0)),
      nullif(v_row->>'g600_clear','')::integer,
      greatest(0, coalesce((v_row->>'g600_brown')::integer,0)),
      greatest(0, coalesce((v_row->>'g_litrao')::integer,0)),
      greatest(0, coalesce((v_row->>'keg30')::integer,0)),
      greatest(0, coalesce((v_row->>'keg50')::integer,0)),
      now(), now(), 'GOOGLE_SHEETS'
    )
    on conflict (map_number, map_date) do update set
      city = excluded.city,
      driver = excluded.driver,
      helper1 = excluded.helper1,
      helper2 = excluded.helper2,
      g300 = excluded.g300,
      g600_green = excluded.g600_green,
      g600_clear = case when v_row ? 'g600_clear' then excluded.g600_clear else public.maps.g600_clear end,
      g600_brown = excluded.g600_brown,
      g_litrao = excluded.g_litrao,
      keg30 = excluded.keg30,
      keg50 = excluded.keg50,
      updated_at = now(),
      synced_at = now(),
      sync_source = 'GOOGLE_SHEETS';

    if v_existing then
      v_updated := v_updated + 1;
    else
      v_inserted := v_inserted + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'recebidos', v_received,
    'novos', v_inserted,
    'atualizados', v_updated,
    'sincronizado_em', now()
  );
end;
$function$
;
notify pgrst,'reload schema';
commit;
