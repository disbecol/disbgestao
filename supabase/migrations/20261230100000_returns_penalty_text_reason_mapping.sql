begin;

create or replace function disb_private.return_reason_key(p_unit text,p_code text,p_label text) returns text
language plpgsql stable set search_path=public as $$
declare
 code text=btrim(coalesce(p_code,''));
 key text=disb_private.return_reason_label_key(p_label);
 found_key text;
begin
 if code~'^[0-9]+$' then return 'C:'||coalesce(nullif(ltrim(code,'0'),''),'0');end if;
 if key='' then return 'T:nao informado';end if;

 select case when count(distinct responsible)=1 then min(reason_key) else null end into found_key
 from public.delivery_return_reason_owners
 where unit=p_unit and reason_key like 'C:%' and disb_private.return_reason_label_key(description)=key;
 if found_key is not null then return found_key;end if;

 return 'T:'||key;
end;
$$;

notify pgrst,'reload schema';
commit;
