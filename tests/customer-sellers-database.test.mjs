import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read=name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
const migration=read('20261204140835_customer_seller_catalog.sql');
const previous=read('20261117203259_customer_catalog_csv.sql');
const restored=read('20261123111612_returns_city_names_restore.sql');
test('migração preserva clientes e cidades, importa VDE, isola filiais e mantém permissões',async()=>{
 const db=new PGlite();try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
   create function public.has_permission(text) returns boolean language sql stable as $$select coalesce(current_setting('test.allowed',true),'true')='true'$$;
   create function public.user_has_unit(text) returns boolean language sql stable as $$select $1=coalesce(nullif(current_setting('test.unit',true),''),$1)$$;
   create table profiles(id uuid,active boolean);
   insert into profiles values('00000000-0000-0000-0000-000000000001',true);
   select set_config('test.user','00000000-0000-0000-0000-000000000001',false);
   create table customers(code text,branch text,id uuid default gen_random_uuid(),name text,city text,registration_date date,latitude double precision,updated_at timestamptz default now(),primary key(code,branch));
   create table delivery_return_records(unit text,kind text,row_key text,operation_date date,data jsonb);
   create table delivery_return_cases(unit text,operation_date date,customer_code text,map_number text,data jsonb);
   create table maps(map_number text,map_date date,driver text);
   insert into customers(code,branch,name,city,latitude) values('42','Caicó','Matriz','Caicó',-6.4),('42','Pau dos Ferros','Filial','Pau dos Ferros',-6.1);
  `);
  await db.exec(previous.match(/create or replace function public\.import_customer_catalog\([\s\S]*?\$\$;/)[0]);
  await db.exec(restored.match(/create or replace function public\.returns_city_value\([\s\S]*?\$\$;/)[0]);
  await db.exec(restored.match(/create or replace function public\.returns_enrich\([\s\S]*?\$\$;/)[0]);
  const before=(await db.query('select code,branch,id,latitude from customers order by branch')).rows;
  await db.exec(migration);
  const rows=[{code:'42',branch:'Caicó',name:'Matriz',city:'Caicó',seller_code:'130'},{code:'42',branch:'Pau dos Ferros',name:'Filial',city:'Pau dos Ferros',seller_code:'301'}];
  const save=async value=>(await db.query('select import_customer_catalog($1::jsonb) value',[JSON.stringify(value)])).rows[0].value;
  assert.equal((await save(rows)).updated,2);assert.equal((await save(rows)).unchanged,2);
  assert.deepEqual((await db.query('select code,branch,id,latitude from customers order by branch')).rows,before);
  const old=rows.map(({seller_code,...row})=>row);await save(old);assert.deepEqual((await db.query('select seller_code from customers order by branch')).rows.map(r=>r.seller_code),['130','301']);
  const data={operation_date:'2026-12-01',customer_code:'42',map_number:'10'};
  for(const [unit,expected] of [['Matriz Caicó','130'],['Filial Pau dos Ferros','301']]){const enriched=(await db.query('select returns_enrich($1,$2::jsonb) value',[unit,JSON.stringify(data)])).rows[0].value;assert.equal(enriched.seller_code,expected);assert.equal(enriched.seller,expected);assert.ok(enriched.city);}
  await assert.rejects(()=>save([{...rows[0],name:'Não gravar'}, {...rows[1],seller_code:'invalid'}]),/CUSTOMER_IMPORT_INVALID/);assert.equal((await db.query("select name from customers where branch='Caicó'")).rows[0].name,'Matriz');
  await db.exec("select set_config('test.unit','Matriz Caicó',false)");await assert.rejects(()=>save([rows[1]]),/CUSTOMER_IMPORT_UNIT_FORBIDDEN/);
  await db.exec("select set_config('test.allowed','false',false)");await assert.rejects(()=>save([rows[0]]),/FORBIDDEN/);
  const rights=(await db.query("select has_function_privilege('anon','import_customer_catalog(jsonb)','execute') anonymous,has_function_privilege('authenticated','import_customer_catalog(jsonb)','execute') importer,has_function_privilege('authenticated','returns_enrich(text,jsonb)','execute') private_helper")).rows[0];assert.deepEqual(rights,{anonymous:false,importer:true,private_helper:false});
 }finally{await db.close();}
});
