import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite(),user=randomUUID(),secret='clear600-test-secret-'.repeat(3);
const query=async(sql,args=[])=>(await db.query(sql,args)).rows;
const payload=number=>({map_numbers:[number],g300:0,g600_green:0,g600_brown:0,g_litrao:0,keg30:0,keg50:0,chapatex:0,pbr1:0,pbr2:0,sales:[]});
const create=async value=>(await query('select to_jsonb(public.create_container_conference_v2($1)) as row',[JSON.stringify(value)]))[0].row;
const sync=async(rows,token=secret)=>(await query('select public.sync_maps_from_sheet($1,$2) as result',[token,JSON.stringify(rows)]))[0].result;
async function authenticated(allowed=true){await db.exec('reset role');await query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await query("select set_config('qa.conf.manage',$1,false)",[allowed?'true':'false']);await db.exec('set role authenticated');}
before(async()=>{
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema private;create schema extensions;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
 create function public.has_permission(text) returns boolean language sql stable as $$select coalesce(current_setting('qa.conf.manage',true),'false')='true'$$;
 create table public.profiles(id uuid primary key,username text,name text,active boolean default true);
 create table public.rotating_asset_products(id uuid primary key default gen_random_uuid(),sap_code text,asset_code text,description text unique not null,sort_order integer not null,active boolean not null);
 create table public.container_conferences(id uuid primary key default gen_random_uuid(),conference_date date not null,conference_time time not null,checker_id uuid,checker_username text,checker_name text,map_number text,g300 integer not null default 0,g600_green integer not null default 0,g600_brown integer not null default 0,g_litrao integer not null default 0,keg30 integer not null default 0,keg50 integer not null default 0);
 create table public.maps(id uuid primary key default gen_random_uuid(),map_number text,map_date date,city text,driver text,helper1 text,helper2 text,g300 integer,g600_green integer,g600_brown integer,g_litrao integer,keg30 integer,keg50 integer,updated_at timestamptz,synced_at timestamptz,sync_source text,unique(map_number,map_date));
 create table private.integration_secrets(integration_name text primary key,secret_hash text);
 create function extensions.digest(text,text) returns bytea language sql immutable as $$select sha256(convert_to($1,'UTF8'))$$;
 grant select on public.container_conferences,public.maps,public.rotating_asset_products to authenticated;
 insert into public.rotating_asset_products(sap_code,asset_code,description,sort_order,active) values('786238','30491','GFA VERDE 600ML',20,true);`);
 await query('insert into public.profiles(id,username,name) values($1,$2,$3)',[user,'test-conference','Conferente de teste']);
 await query("insert into private.integration_secrets values('maps_google_sheets',encode(sha256(convert_to($1,'UTF8')),'hex'))",[secret]);
 await db.exec(await readFile(new URL('../supabase/78_conferencia_multimapas_vendas.sql',import.meta.url),'utf8'));
 const directory=new URL('../supabase/migrations/',import.meta.url),file=(await readdir(directory)).find(f=>f.endsWith('_clear_600ml_asset_and_conference.sql'));
 assert.ok(file);await db.exec(await readFile(new URL(file,directory),'utf8'));await authenticated();
});
after(async()=>db.close());

test('novo ativo fica separado e não altera códigos do verde',async()=>{
 const rows=await query('select description,sap_code,asset_code,sort_order,active from public.rotating_asset_products order by sort_order');
 assert.equal(rows.length,2);assert.equal(rows[0].sap_code,'786238');assert.equal(rows[0].asset_code,'30491');
 assert.deepEqual(rows[1],{description:'GFA TRANSPARENTE 600ML',sap_code:null,asset_code:null,sort_order:25,active:true});
});
test('conferência persiste transparentes, vendas e compartilhamento sem misturar verde e marrom',async()=>{
 const value={...payload('600001'),g600_clear:4,g600_green:2,g600_brown:3,sales:[{type:'g600_clear',mode:'bottle',quantity:2}]},row=await create(value);
 assert.equal(row.g600_clear,4);assert.equal(row.g600_green,2);assert.equal(row.g600_brown,3);assert.deepEqual(row.sales,value.sales);
 const shared=(await query('select public.get_container_conference_share($1) as result',[row.id]))[0].result;assert.equal(shared.conference.g600_clear,4);
});
test('cliente antigo continua registrando e não perde proteção contra mapa duplicado',async()=>{
 const row=await create(payload('600002'));assert.equal(row.g600_clear,0);await assert.rejects(()=>create(payload('600002')),/CONFERENCIA_MAPA_DUPLICADO/);
});
test('quantidade negativa e modos inválidos de venda são rejeitados',async()=>{
 await assert.rejects(()=>create({...payload('600003'),g600_clear:-1}),/check constraint|QUANTIDADE_INVALIDA/);
 await assert.rejects(()=>create({...payload('600004'),sales:[{type:'g600_clear',mode:'item',quantity:1}]}),/CONFERENCIA_VENDA_INVALIDA/);
});
test('sincronização reconhece a nova coluna e uma integração antiga não apaga seu saldo',async()=>{
 await db.exec('reset role;set role anon');await assert.rejects(()=>sync([{map_number:'600005',map_date:'2026-12-08'}],'invalid'),/TOKEN_INVALIDO/);
 await sync([{map_number:'600005',map_date:'2026-12-08',g600_clear:7}]);await sync([{map_number:'600005',map_date:'2026-12-08',city:'Atualizada'}]);
 await authenticated();let [row]=await query("select g600_clear,city from public.maps where map_number='600005'");assert.equal(row.g600_clear,7);assert.equal(row.city,'Atualizada');
 await sync([{map_number:'600005',map_date:'2026-12-08',g600_clear:0}]);[row]=await query("select g600_clear from public.maps where map_number='600005'");assert.equal(row.g600_clear,0);
 await sync([{map_number:'600006',map_date:'2026-12-08'}]);[row]=await query("select g600_clear from public.maps where map_number='600006'");assert.equal(row.g600_clear,null);
});
test('criação mantém permissão obrigatória, fachada invoker e bloqueio de anônimos',async()=>{
 await authenticated(false);await assert.rejects(()=>create({...payload('600007'),g600_clear:1}),/FORBIDDEN/);
 await db.exec('reset role;set role anon');await assert.rejects(()=>create(payload('600008')),/permission denied/);
 await authenticated();const [fn]=await query("select prosecdef from pg_proc where oid='public.create_container_conference_v2(jsonb)'::regprocedure");assert.equal(fn.prosecdef,false);
});
