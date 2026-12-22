import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite(), A='Matriz Caicó', B='Filial Pau dos Ferros', P='2026-11-01';
const a=randomUUID(), b=randomUUID(), c=randomUUID(), admin=randomUUID(), manager=randomUUID(), nonSales=randomUUID();
const q=async(s,p=[])=>(await db.query(s,p)).rows;
async function identity(id,role='authenticated'){
 await db.exec('reset role');
 await q("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);
 await db.exec('set role '+role);
}
before(async()=>{
 await db.exec(`create role anon; create role authenticated; create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;
 create table profiles(id uuid primary key,name text,username text,role text,active boolean default true);
 create table units(name text primary key,active boolean default true);
 create table user_units(user_id uuid,unit_name text);
 create table permissions(code text primary key,module text,name text,description text,sort_order int,active boolean);
 create table role_permissions(role text,permission_code text,primary key(role,permission_code));
 create table user_permissions(user_id uuid,permission_code text,allowed boolean,primary key(user_id,permission_code));`);
 for(const [file,fn] of [['18_v1_4_0_permissoes_avarias_vendas.sql','has_permission'],['26_v1_6_0_unidades_por_usuario.sql','user_has_unit']]){
  const s=await readFile(new URL('../supabase/'+file,import.meta.url),'utf8');await db.exec(s.match(new RegExp('create or replace function public\\.'+fn+'\\([\\s\\S]*?\\$\\$;'))[0]);
 }
 await q('insert into units values($1,true),($2,true)',[A,B]);
 for(const [id,name,role,units] of [[a,'RN A','VENDEDOR',[A,B]],[b,'RN B','VENDEDOR',[A]],[c,'RN C','VENDEDOR',[B]],[admin,'Admin','ADMIN',[A,B]],[manager,'Gestor','GERENTE_VENDAS',[A]],[nonSales,'Avulso','GERENTE_PRECOS',[A]]]){
   await q('insert into profiles(id,name,username,role) values($1,$2,$2,$3)',[id,name,role]);
   for(const unit of units)await q('insert into user_units values($1,$2)',[id,unit]);
 }
 await db.exec(await readFile(new URL('../supabase/migrations/20261222181500_sales_pnr.sql',import.meta.url),'utf8'));
});
after(()=>db.close());
const rpc=async(unit=A,year=2026,edit=null)=>(await q('select public.sales_pnr($1,$2,$3) as result',[unit,year,edit==null?null:JSON.stringify(edit)]))[0].result;
const edit=(period,metric,row,revision=0)=>({period,metric,row,revision});
test('view, unit and editor enforced; no direct or anonymous access',async()=>{
 await identity(manager);
 assert.equal((await rpc()).revision,0);
 await assert.rejects(rpc.bind(null,B),/PNR_FORBIDDEN/);
 await assert.rejects(()=>rpc(A,2026,edit('score','rgb',{points:1})),/PNR_FORBIDDEN/);
 await assert.rejects(()=>q('select * from sales_pnr_private.snapshots'),/permission denied/);
 await identity(a);await assert.rejects(()=>rpc(),/PNR_FORBIDDEN/);
 await identity(null,'anon');await assert.rejects(()=>rpc(),/permission denied/);
});
test('manual result, zero and points are independent across period, unit and year',async()=>{
 await identity(admin);
 assert.deepEqual((await rpc(A,2026,edit('01','rgb',{target:100,actual:0}))).cells['01:rgb'],{target:100,actual:0});
 const result=await rpc(A,2026,edit('score','rgb',{points:0},1));
 assert.equal(result.cells['score:rgb'].points,0);
 assert.equal(result.cells['01:rgb'].actual,0);
 assert.equal((await rpc(B)).revision,0);
 assert.equal((await rpc(A,2027)).revision,0);
 const ytd=await rpc(A,2026,edit('ytd','rgb',{actual:78},2));
 assert.equal(ytd.cells['01:rgb'].actual,0);
 assert.equal(ytd.cells['ytd:rgb'].actual,78);
 assert.equal(ytd.cells['mt:rgb'],undefined);
});
test('stale revision, invalid score/edit fields, unknown indicator and year',async()=>{
 await identity(admin);
 await assert.rejects(()=>rpc(A,2026,edit('01','rgb',{actual:80},2)),/PNR_CONFLICT/);
 for(const e of [edit('score','rgb',{points:51},3),edit('score','rgb',{points:-1},3),edit('13','rgb',{actual:1},3),edit('01','rgb',{points:1},3),edit('score','rgb',{actual:0},3),edit('score','pnr-ficticio',{points:1},3),edit('01','rgb',{actual:'100'},3)])
  await assert.rejects(()=>rpc(A,2026,e),/PNR_INVALID/);
 await assert.rejects(()=>rpc(A,2025),/PNR_INVALID/);
 assert.equal((await rpc()).revision,3);
 assert.equal((await rpc(A,2026,edit('score','rgb',{},3))).cells['score:rgb'],undefined);
});
