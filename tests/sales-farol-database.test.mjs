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
 await db.exec(await readFile(new URL('../supabase/migrations/20261218204250_sales_farol.sql',import.meta.url),'utf8'));
});
after(()=>db.close());
async function rpc(panel,unit=A,op='READ',payload={},period=P){
 return (await q('select public.sales_farol($1,$2,$3,$4,$5) as data',[unit,panel,period,op,JSON.stringify(payload)]))[0].data;
}
const save=(board,metric,row,revision,side='month',unit=A)=>rpc(board,unit,'SAVE',{side,metric,row,revision});
test('permissão por painel, por unidade, sem acesso direto e sem acesso de RN',async()=>{
 await identity(manager); assert.equal((await rpc('commercial')).revision,0);
 await assert.rejects(()=>rpc('price'),/FORBIDDEN/); await assert.rejects(()=>rpc('commercial',B),/FORBIDDEN/);
 await assert.rejects(()=>save('commercial','cerveja-tt',{actual:42},0),/FORBIDDEN/);
 await assert.rejects(()=>q('select * from sales_farol_private.periods'),/permission denied/);
 await identity(nonSales);assert.equal((await rpc('price')).revision,0);
 await assert.rejects(()=>rpc('commercial'),/FORBIDDEN/);
 await identity(a);await assert.rejects(()=>rpc('price'),/FORBIDDEN/);
 await identity(null,'anon');await assert.rejects(()=>rpc('price'),/permission denied/);
});
test('lançamentos preservam mês, acumulado, painel e outra unidade; controle de revisão',async()=>{
 await identity(admin);
 assert.equal((await save('price','pilar-servico',{target:62,actual:0},0)).month['pilar-servico'].actual,0);
 const r=await save('price','pilar-servico',{target:62,actual:68},1,'year');
 assert.equal(r.month['pilar-servico'].actual,0);assert.equal(r.year['pilar-servico'].actual,68);
 await assert.rejects(()=>save('price','pilar-servico',{actual:70},1),/FAROL_CONFLICT/);
 assert.equal((await rpc('price',B)).revision,0);assert.equal((await rpc('commercial')).revision,0);
 assert.equal((await rpc('price',A,'READ',{},'2026-12-01')).revision,0);
 assert.equal((await save('price','nps-ambev',{points:15,note:'Exceção'},2)).month['nps-ambev'].points,15);
 assert.equal((await save('price','nps-ambev',{},3)).month['nps-ambev'],undefined);
});
test('validação no banco: ponto fora do peso, expurgo sem motivo, código e data inválidos',async()=>{
 await identity(admin);
 for(const [metric,row] of [['pilar-servico',{points:41,note:'Excesso'}],['pilar-servico',{expunged:true}],['pilar-servico',{expunged:true,actual:0,note:'Não realizado'}],['desconhecido',{actual:1}]])
  await assert.rejects(()=>save('price',metric,row,4),/FAROL_INVALID/);
 await assert.rejects(()=>rpc('price',A,'READ',{},'2026-11-02'),/FAROL_INVALID/);
 assert.equal((await rpc('price')).revision,4);
});
