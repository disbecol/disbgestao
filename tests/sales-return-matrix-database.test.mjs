import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

test('matriz permite registro e edição autenticados, com revisão, histórico e vínculo autorizado',async()=>{
 const db=new PGlite(),user=randomUUID(),seller=randomUUID(),caseId=randomUUID(),id=randomUUID();
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
   create table profiles(id uuid primary key,active boolean);
   create table units(name text primary key);
   create table delivery_return_cases(id uuid primary key,unit text,operation_date date,customer_code text);
   create function public.returns_can(text,text) returns boolean language sql stable as $$select coalesce(current_setting('test.returns_access',true),'')='yes'$$;`);
  const q=(sql,args=[])=>db.query(sql,args);
  await q('insert into profiles values($1,true)',[user]);
  await q("insert into units values('Matriz Caicó'),('Filial Pau dos Ferros')");
  await db.exec(await readFile(new URL('../supabase/migrations/20261221150000_sales_return_matrix.sql',import.meta.url),'utf8'));
  await q("insert into sales_return_matrix_sellers(id,unit,sector,name) values($1,'Matriz Caicó','130','Teste')",[seller]);
  await q("insert into delivery_return_cases values($1,'Matriz Caicó',current_date,'42')",[caseId]);
  await q("select set_config('request.jwt.claim.sub',$1,false)",[user]);await q("select set_config('test.returns_access','yes',false)");await db.exec('set role authenticated');
  const data={seller_id:seller,occurrence_date:new Date().toISOString().slice(0,10),customer_code:'42',customer_name:'Cliente',justification:'Conferida',amount_cents:100,case_id:caseId};
  const save=async(revision,payload=data)=>(await q('select public.sales_return_matrix_save($1,$2,$3) v',[id,revision,JSON.stringify(payload)])).rows[0].v;
  const first=await save(0);assert.equal(first.revision,1);assert.deepEqual(await save(0),first);
  const second=await save(1,{...data,justification:'Corrigida'});assert.equal(second.revision,2);
  await assert.rejects(()=>save(1,{...data,justification:'Outra'}),/MATRIX_VERSION_CONFLICT/);
  assert.equal((await q('select count(*)::int n from sales_return_matrix_audit')).rows[0].n,2);
  const note=(await q('select public.sales_return_matrix_note($1,1,$2) v',[seller,'Observação'])).rows[0].v;
  assert.equal(note.observation,'Observação');assert.equal(note.revision,2);
  await assert.rejects(()=>q('select public.sales_return_matrix_note($1,1,$2)',[seller,'Outra']),/MATRIX_VERSION_CONFLICT/);
  assert.equal((await q('select count(*)::int n from sales_return_matrix_seller_audit')).rows[0].n,1);
  await q("select set_config('test.returns_access','no',false)");
  await assert.rejects(()=>save(2,{...data,justification:'Sem acesso'}),/INVALID_MATRIX_CASE/);
  const manual=await q('select public.sales_return_matrix_save($1,0,$2) v',[randomUUID(),JSON.stringify({...data,case_id:null})]);assert.equal(manual.rows[0].v.case_id,null);
  await assert.rejects(()=>q('delete from sales_return_matrix_events'),/permission denied/);
  await db.exec('reset role');await q('update profiles set active=false where id=$1',[user]);await db.exec('set role authenticated');
  assert.equal((await q('select count(*)::int n from sales_return_matrix_events')).rows[0].n,0);
  await assert.rejects(()=>save(2),/FORBIDDEN/);
  await db.exec('reset role;set role anon');
  await assert.rejects(()=>save(2),/permission denied/);
 }finally{await db.close();}
});
