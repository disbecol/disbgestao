import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {PGlite} from '@electric-sql/pglite';
const R=createRequire(import.meta.url)('../src/devolucoes/returns.js');
const db=new PGlite(),A='Matriz Caicó',B='Filial Pau dos Ferros',editor=randomUUID(),viewer=randomUUID();
const q=async(s,a=[])=>(await db.query(s,a)).rows;
const rpc=async(n,a)=>(await q(`select public.${n}(${a.map((_,i)=>'$'+(i+1)).join(',')}) v`,a))[0].v;
async function as(id=editor){await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
let today;
const shift=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
const baseRules={'2':7,'3':10,'4':20,'5':30,'6':35,'7':40};
before(async()=>{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;
 create table profiles(id uuid primary key,name text,role text,active boolean default true);
 create table units(name text primary key,active boolean default true);create table user_units(user_id uuid,unit_name text);
 create table permissions(code text primary key,module text,name text,description text,sort_order int,active boolean);
 create table role_permissions(role text,permission_code text,primary key(role,permission_code));
 create table user_permissions(user_id uuid,permission_code text,allowed boolean);
 create table module_settings(module_name text primary key,active boolean default true);
 create table customers(id uuid primary key default gen_random_uuid(),code text,name text,city text,branch text);
 create table maps(id uuid primary key default gen_random_uuid(),map_number text,map_date date,driver text,helper1 text,helper2 text);
 create table drivers(name text primary key,active boolean default true);
 create function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$select false$$;`);
 for(const [file,fn] of [['18_v1_4_0_permissoes_avarias_vendas.sql','has_permission'],['26_v1_6_0_unidades_por_usuario.sql','user_has_unit']]){
  const s=await readFile(new URL('../supabase/'+file,import.meta.url),'utf8');await db.exec(s.match(new RegExp('create or replace function public\\.'+fn+'\\([\\s\\S]*?\\$\\$;'))[0]);
 }
 await q('insert into units(name) values($1),($2)',[A,B]);
 for(const [id,name] of [[editor,'Analista'],[viewer,'Consulta']]){await q("insert into profiles(id,name,role) values($1,$2,'CONFERENTE')",[id,name]);await q('insert into user_units values($1,$2)',[id,A]);}
 await db.exec(await readFile(new URL('../supabase/87_delivery_returns.sql',import.meta.url),'utf8'));
 await db.exec(`create table delivery_return_monitoring(id uuid primary key,unit text,operation_date date,customer_code text,map_number text,data jsonb);
 create table delivery_return_monitoring_audit(id bigint generated always as identity primary key,monitoring_id uuid,unit text,actor_name text,previous jsonb,next jsonb,created_at timestamptz default now());`);
 for(const p of ['RETURNS_VIEW','RETURNS_EDIT'])await q('insert into user_permissions values($1,$2,true)',[editor,p]);
 await q("insert into user_permissions values($1,'RETURNS_VIEW',true)",[viewer]);
 await db.exec(await readFile(new URL('../supabase/migrations/20261118115342_returns_recurrence_penalties.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20261118130424_returns_reason_owners_and_exclusions.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20261208112457_returns_penalty_period_snapshot.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20261221133000_returns_corrected_reason.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20261221160000_returns_insufficient_time.sql',import.meta.url),'utf8'));
 await db.exec(await readFile(new URL('../supabase/migrations/20261230100000_returns_penalty_text_reason_mapping.sql',import.meta.url),'utf8'));
 today=(await q("select (now() at time zone 'America/Sao_Paulo')::date::text d"))[0].d;
 await seed('legado-ativo',2,{start:shift(today,-3)});await set(await row('legado-ativo'),'BLOQUEADO');
 await seed('legado-vencido',2,{start:shift(today,-15)});await set(await row('legado-vencido'),'BLOQUEADO');
 await seed('legado-reabre',2,{start:shift(today,-15)});await set(await row('legado-reabre'),'BLOQUEADO');
 await db.exec('reset role');
 await db.exec(await readFile(new URL('../supabase/migrations/20261221140000_returns_penalty_next_day.sql',import.meta.url),'utf8'));
 await seed('legado-reabre',1,{start:shift(today,-1)});
 await db.exec('reset role');
 await db.exec(await readFile(new URL('../supabase/migrations/20261230103000_returns_penalty_rolling_window.sql',import.meta.url),'utf8'));
 await as();
});
after(()=>db.close());
async function seed(code,occurrences,{notes=1,start=today,unit=A,reasonCode='70',reason='Cliente cancelou'}={}){
 await db.exec('reset role');const id=randomUUID();
 await q("insert into delivery_return_imports(id,unit,kind,filename,file_hash,expected_rows,status,created_by) values($1,$2,'REPORT','fixture.csv',$3,$4,'COMPLETED',$5)",[id,unit,'a'.repeat(64),occurrences*notes,editor]);
 for(let i=0;i<occurrences;i++)for(let j=0;j<notes;j++){
  const data={operation_date:shift(start,-i),customer_code:code,customer_name:'Cliente '+code,map_number:'map-'+i,invoice_number:'nf-'+i+'-'+j,amount_cents:100,volume_hl:.1,reason_code:reasonCode,reason};
  await q("insert into delivery_return_records(unit,kind,row_key,operation_date,data,import_id) values($1,'REPORT',$2,$3,$4,$5)",[unit,randomUUID(),data.operation_date,JSON.stringify(data),id]);
 }
 await as();
}
const snapshot=()=>rpc('returns_penalty_snapshot',[A]);
const row=async code=>(await snapshot()).penalties.find(r=>r.customer_code===code);
const set=(r,status,op=randomUUID())=>rpc('returns_set_penalty_status',[A,r.id,r.revision,op,status]);
test('tempo insuficiente agrupa notas e consulta todo o histórico disponível da mesma unidade',async()=>{
 await seed('tempo-historico',1,{notes:2,reasonCode:'45',reason:'Tempo Insuficiente.'});
 await seed('tempo-historico',1,{start:shift(today,-800),notes:2,reasonCode:'87',reason:'TEMPO INSUFICIENTE'});
 await seed('tempo-historico',1,{start:shift(today,-900),unit:B,reasonCode:'87',reason:'TEMPO INSUFICIENTE'});
 await seed('tempo-primeira',1,{reasonCode:'87',reason:'TEMPO INSUFICIENTE'});
 await seed('tempo-legado',1,{reasonCode:'',reason:'Tempo Insuficiente.'});
 await db.exec('reset role');
 await q(`insert into delivery_return_records(unit,kind,row_key,operation_date,data,import_id)
  select unit,kind,gen_random_uuid()::text,operation_date,jsonb_set(data,'{map_number}','"outro-mapa"'),import_id
  from delivery_return_records where unit=$1 and data->>'customer_code'='tempo-historico' and operation_date=$2 limit 1`,[A,today]);
 await as();
 const page=await rpc('returns_insufficient_page',[A,today,today,0,50]);
 const row=page.rows.find(r=>r.customer_code==='tempo-historico'&&r.map_number==='map-0');
 assert.equal(page.rows.filter(r=>r.customer_code==='tempo-historico').length,2);assert.equal(Number(row.previous_count),2);
 assert.equal(Number(page.rows.find(r=>r.customer_code==='tempo-primeira').previous_count),0);
 assert.ok(page.rows.some(r=>r.customer_code==='tempo-legado'));
 const history=await rpc('returns_insufficient_history',[A,'tempo-historico',today,'map-0',0,50]);
 assert.equal(history.rows.length,2);assert.equal(history.rows[0].operation_date,today);assert.equal(history.rows[1].operation_date,shift(today,-800));assert.equal(history.has_more,false);
 const first=await rpc('returns_insufficient_page',[A,today,today,0,1]),second=await rpc('returns_insufficient_page',[A,today,today,1,1]);
 assert.equal(first.rows.length,1);assert.equal(first.has_more,true);assert.notDeepEqual(first.rows[0],second.rows[0]);
 await assert.rejects(()=>rpc('returns_insufficient_page',[B,today,today,0,50]),/FORBIDDEN/);
 await assert.rejects(()=>rpc('returns_insufficient_history',[B,'tempo-historico',today,'map-0',0,50]),/FORBIDDEN/);
 await db.exec('reset role;set role anon');await assert.rejects(()=>rpc('returns_insufficient_page',[A,today,today,0,50]),/permission denied/);await as();
});
test('tempo insuficiente acompanha correções de motivo e pagina o histórico sem limite de datas',async()=>{
 await seed('tempo-corrigido',1,{reasonCode:'70',reason:'Cliente cancelou'});
 await seed('tempo-removido',1,{reasonCode:'87',reason:'Tempo insuficiente'});
 await seed('tempo-paginas',1,{reasonCode:'45',reason:'Tempo insuficiente'});
 await seed('tempo-paginas',53,{start:shift(today,-500),reasonCode:'87',reason:'Tempo insuficiente'});
 const ids=[randomUUID(),randomUUID()];await db.exec('reset role');
 for(const [id,code] of [[ids[0],'tempo-corrigido'],[ids[1],'tempo-removido']])await q(`insert into delivery_return_cases(id,unit,operation_date,customer_code,map_number,data,status,created_by,updated_by,updated_by_name)
  values($1,$2,$3,$4,'map-0','{}','DEVOLVIDO',$5,$5,'Analista')`,[id,A,today,code,editor]);
 await as();await rpc('returns_correct_reason',[A,ids[0],0,'87',randomUUID()]);await rpc('returns_correct_reason',[A,ids[1],0,'70',randomUUID()]);
 const page=await rpc('returns_insufficient_page',[A,today,today,0,50]);
 assert.ok(page.rows.some(r=>r.customer_code==='tempo-corrigido'));assert.ok(!page.rows.some(r=>r.customer_code==='tempo-removido'));
 assert.equal(Number(page.rows.find(r=>r.customer_code==='tempo-paginas').previous_count),53);
 const first=await rpc('returns_insufficient_history',[A,'tempo-paginas',today,'map-0',0,50]),second=await rpc('returns_insufficient_history',[A,'tempo-paginas',today,'map-0',50,50]);
 assert.equal(first.rows.length,50);assert.equal(first.has_more,true);assert.equal(second.rows.length,3);assert.equal(second.has_more,false);
 assert.equal(new Set([...first.rows,...second.rows].map(r=>r.operation_date+'|'+r.map_number)).size,53);
});
test('correção vale para a ocorrência auditada, preserva a base e recalcula a responsabilidade',async()=>{
 await seed('correcao',2,{notes:2});
 const id=randomUUID(),operation=randomUUID();
 await db.exec('reset role');
 await q(`insert into delivery_return_cases(id,unit,operation_date,customer_code,map_number,data,status,created_by,updated_by,updated_by_name)
  values($1,$2,$3,'correcao','map-0','{}','DEVOLVIDO',$4,$4,'Analista')`,[id,A,today,editor]);
 await as();
 const before=await row('correcao');assert.equal(before.occurrence_count,2);
 const first=await rpc('returns_correct_reason',[A,id,0,'50',operation]);
 assert.equal(first.reason_code,'50');assert.equal(first.revision,1);
 assert.deepEqual(await rpc('returns_correct_reason',[A,id,0,'50',operation]),first);
 await assert.rejects(()=>rpc('returns_correct_reason',[A,id,0,'60',randomUUID()]),/REASON_CORRECTION_CONFLICT/);
 const period=await rpc('returns_penalty_period_snapshot',[A,shift(today,-1),today]);
 const notes=period.rows.filter(r=>r.customer_code==='correcao'&&r.map_number==='map-0');
 assert.equal(notes.length,2);
 for(const note of notes){assert.equal(note.original_reason,'Cliente cancelou');assert.equal(note.original_reason_code,'70');assert.equal(note.reason_code,'50');assert.equal(note.reason,'CARGA ERRADA ARMAZEM');assert.deepEqual(note.responsibles,['LOGISTICA']);assert.equal(note.penalty_eligible,false);}
 const other=period.rows.find(r=>r.customer_code==='correcao'&&r.map_number==='map-1');assert.equal(other.reason_code,'70');assert.equal(other.penalty_eligible,true);
 const reports=await rpc('returns_snapshot',[A,shift(today,-1),today]);
 const analysis=R.analytics(reports,{from:shift(today,-1),to:today,reason:'CARGA ERRADA ARMAZEM'});
 assert.equal(analysis.rows.filter(r=>r.customer_code==='correcao').length,2);
 assert.equal(analysis.audits.filter(r=>r.customer_code==='correcao').length,1);
 const rlp=R.rlpAnalysis(reports,shift(today,-1),today);
 const corrected=rlp.reasons.find(r=>r.label==='CARGA ERRADA ARMAZEM');
 assert.equal(corrected.rows.filter(r=>r.customer_code==='correcao').length,1);
 assert.equal(corrected.rows.find(r=>r.customer_code==='correcao').note_count,2);
 const details=await rpc('returns_customer_occurrences',[A,before.id]);
 assert.ok(details.rows.filter(r=>r.customer_code==='correcao'&&r.map_number==='map-0').every(r=>r.reason_code==='50'));
 assert.equal(await row('correcao'),undefined);
 assert.equal((await q("select occurrence_count from delivery_return_penalties where customer_code='correcao'"))[0].occurrence_count,1);
 assert.equal((await q("select count(*)::int n from delivery_return_correction_audit where customer_code='correcao'"))[0].n,1);
 await db.exec('reset role');
 assert.equal((await q("select count(*)::int n from delivery_return_records where data->>'customer_code'='correcao' and data->>'reason_code'='70'"))[0].n,4);
 await as(viewer);await assert.rejects(()=>rpc('returns_correct_reason',[A,id,1,'60',randomUUID()]),/FORBIDDEN/);
 await as();await assert.rejects(()=>rpc('returns_correct_reason',[A,id,1,'999',randomUUID()]),/INVALID_CORRECTED_REASON/);
 await rpc('returns_correct_reason',[A,id,1,'70',randomUUID()]);assert.equal((await row('correcao')).occurrence_count,2);
});
test('correção de motivo reavalia bloqueio já confirmado sem apagar seu histórico',async()=>{
 await seed('correcao-bloqueada',2);
 const penalty=await set(await row('correcao-bloqueada'),'BLOQUEADO'),id=randomUUID();
 await db.exec('reset role');
 await q(`insert into delivery_return_cases(id,unit,operation_date,customer_code,map_number,data,status,created_by,updated_by,updated_by_name)
  values($1,$2,$3,'correcao-bloqueada','map-0','{}','DEVOLVIDO',$4,$4,'Analista')`,[id,A,today,editor]);
 await as();await rpc('returns_correct_reason',[A,id,0,'50',randomUUID()]);
 const updated=await row('correcao-bloqueada');assert.equal(updated.status,'LIBERAR');assert.equal(updated.eligible_occurrence_count,1);
 assert.ok((await q('select count(*)::int n from delivery_return_penalty_audit where penalty_id=$1',[penalty.id]))[0].n>0);
});
test('corrigir a devolução mais recente recalcula a data de início quando ainda há reincidência válida',async()=>{
 await seed('correcao-data',3);const penalty=await set(await row('correcao-data'),'BLOQUEADO'),id=randomUUID();
 assert.equal(penalty.penalty_start_date,shift(today,1));
 await db.exec('reset role');
 await q(`insert into delivery_return_cases(id,unit,operation_date,customer_code,map_number,data,status,created_by,updated_by,updated_by_name)
  values($1,$2,$3,'correcao-data','map-0','{}','DEVOLVIDO',$4,$4,'Analista')`,[id,A,today,editor]);
 await as();await rpc('returns_correct_reason',[A,id,0,'50',randomUUID()]);
 const updated=await row('correcao-data');assert.equal(updated.status,'BLOQUEADO');assert.equal(updated.eligible_occurrence_count,2);assert.equal(updated.penalty_start_date,today);
 assert.equal(updated.penalty_days,7);
 assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::date::text d from delivery_return_penalties where id=$1",[penalty.id]))[0].d,shift(today,7));
 assert.equal((await q("select count(*)::int n from delivery_return_penalty_audit where penalty_id=$1 and event='RECALCULO_PRAZO'",[penalty.id]))[0].n,1);
});
test('dez notas no mesmo mapa e dia contam como uma ocorrência; outras rotas contam separadamente',async()=>{
 await seed('10-notas',1,{notes:10});assert.equal(await row('10-notas'),undefined);
 await seed('duas',2,{notes:10});const r=await row('duas');assert.equal(r.occurrence_count,2);assert.equal(r.penalty_days,7);assert.equal(r.status,'BLOQUEAR');assert.equal(r.basis.length,20);
 await db.exec('reset role');await q("update delivery_return_records set operation_date=$1::text::date,data=jsonb_set(data,'{operation_date}',to_jsonb($1::text)) where data->>'customer_code'='duas'",[today]);await as();assert.equal((await row('duas')).occurrence_count,2);
});
test('a janela inclui ocorrências de até 60 dias atrás e a tabela de penalidade limita em 40 a partir de sete',async()=>{
 await seed('fora-60',2,{start:shift(today,-60)});assert.equal(await row('fora-60'),undefined);
 for(const [count,days] of [[3,10],[4,20],[5,30],[6,35],[7,40],[9,40]]){const code='faixa-'+count;await seed(code,count);assert.equal((await row(code)).penalty_days,days);}
});
test('a consulta personalizada encontra reincidências antigas e devolve tratativas preservadas sem recalcular penalidades',async()=>{
 const from=shift(today,-100),to=shift(today,-90);await seed('periodo-antigo',3,{start:to});
 const reportDate=to,map='map-0',caseId=randomUUID(),old='Tratativa histórica original',current='Tratativa atual';
 await db.exec('reset role');
 await q(`insert into delivery_return_cases(id,unit,operation_date,customer_code,map_number,data,status,created_by,updated_by,updated_by_name)
  values($1,$2,$3,'periodo-antigo',$4,$5,'DEVOLVIDO',$6,$6,'Analista')`,
  [caseId,A,reportDate,map,JSON.stringify({driver_treatment:current}),editor]);
 await q(`insert into delivery_return_audit(case_id,unit,actor_id,actor_name,previous,next)
  values($1,$2,$3,'Analista',$4,$5)`,
  [caseId,A,editor,JSON.stringify({data:{driver_treatment:old}}),JSON.stringify({data:{driver_treatment:current}})]);
 await as();
 const result=await rpc('returns_penalty_period_snapshot',[A,from,to]);
 assert.equal(result.rows.length,3);assert.equal(result.rows.find(r=>r.map_number===map).driver_treatment,current);
 assert.deepEqual(result.rows.find(r=>r.map_number===map).treatment_history.map(r=>r.treatment).sort(),[current,old].sort());
 assert.equal(await row('periodo-antigo'),undefined);
 await assert.rejects(()=>rpc('returns_penalty_period_snapshot',[A,shift(today,-500),today]),/INVALID_PERIOD/);
});
test('o limite de 60 dias da planilha inclui o dia do limite e descarta o dia anterior',async()=>{
 await seed('limite-60',2);await db.exec('reset role');await q("update delivery_return_records set operation_date=$1::text::date,data=jsonb_set(data,'{operation_date}',to_jsonb($1::text)) where data->>'customer_code'='limite-60' and data->>'map_number'='map-1'",[shift(today,-60)]);await as();assert.equal((await row('limite-60')).occurrence_count,2);
 await db.exec('reset role');await q("update delivery_return_records set operation_date=$1::text::date,data=jsonb_set(data,'{operation_date}',to_jsonb($1::text)) where data->>'customer_code'='limite-60' and data->>'map_number'='map-1'",[shift(today,-61)]);await as();assert.equal(await row('limite-60'),undefined);
});
test('prazos existentes são recalculados e vencidos aguardam liberação',async()=>{
 const active=await row('legado-ativo'),expired=await row('legado-vencido');
 assert.equal(active.penalty_start_date,shift(today,-2));assert.equal(active.status,'BLOQUEADO');
 assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::date::text d from delivery_return_penalties where id=$1",[active.id]))[0].d,shift(today,5));
 assert.equal(expired.penalty_start_date,shift(today,-14));assert.equal(expired.status,'LIBERAR');
 assert.equal((await q("select count(*)::int n from delivery_return_penalty_audit where penalty_id=$1 and event='RECALCULO_PRAZO'",[expired.id]))[0].n,1);
 const reopened=await row('legado-reabre');assert.equal(reopened.status,'BLOQUEADO');assert.equal(reopened.occurrence_count,3);assert.equal(reopened.penalty_days,10);assert.equal(reopened.penalty_start_date,today);
 assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::date::text d from delivery_return_penalties where id=$1",[reopened.id]))[0].d,shift(today,10));
});
test('novas devoluções e saída da janela recalculam bloqueio, prazo e histórico',async()=>{
 await seed('janela-movel',2,{start:shift(today,-2)});let p=await set(await row('janela-movel'),'BLOQUEADO');
 await seed('janela-movel',1);p=await row('janela-movel');
 assert.equal(p.status,'BLOQUEADO');assert.equal(p.occurrence_count,3);assert.equal(p.penalty_days,10);assert.equal(p.penalty_start_date,shift(today,1));
 assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::date::text d from delivery_return_penalties where id=$1",[p.id]))[0].d,shift(today,11));
 await db.exec('reset role');
 await q("update delivery_return_records set operation_date=$1::date,data=jsonb_set(data,'{operation_date}',to_jsonb($1::text)) where data->>'customer_code'='janela-movel' and operation_date=$2::date",[shift(today,-61),shift(today,-3)]);await as();
 p=await row('janela-movel');assert.equal(p.occurrence_count,2);assert.equal(p.penalty_days,7);assert.equal(p.status,'BLOQUEADO');
 assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::date::text d from delivery_return_penalties where id=$1",[p.id]))[0].d,shift(today,8));
 await db.exec('reset role');
 await q("update delivery_return_records set operation_date=$1::date,data=jsonb_set(data,'{operation_date}',to_jsonb($1::text)) where data->>'customer_code'='janela-movel' and operation_date=$2::date",[shift(today,-61),shift(today,-2)]);await as();
 p=await row('janela-movel');assert.equal(p.status,'LIBERAR');assert.equal(p.occurrence_count,1);assert.equal(p.penalty_days,null);
 const history=await q("select event,next from delivery_return_penalty_audit where penalty_id=$1 order by id",[p.id]);
 assert.ok(history.some(h=>h.event==='RECALCULO_PRAZO'&&h.next.occurrence_count===3));assert.ok(history.some(h=>h.event==='RECALCULO_PRAZO'&&h.next.occurrence_count===2));assert.equal(history.at(-1).event,'LIBERAR');
 const revision=p.revision;assert.equal((await row('janela-movel')).revision,revision);
});
test('devolução nova antes da confirmação de liberação reativa o bloqueio',async()=>{
 await seed('volta-bloqueado',2,{start:shift(today,-15)});let p=await set(await row('volta-bloqueado'),'BLOQUEADO');
 p=await row('volta-bloqueado');assert.equal(p.status,'LIBERAR');
 await seed('volta-bloqueado',1);p=await row('volta-bloqueado');
 assert.equal(p.status,'BLOQUEADO');assert.equal(p.occurrence_count,3);assert.equal(p.penalty_days,10);assert.equal(p.penalty_start_date,shift(today,1));
 assert.equal((await q("select event from delivery_return_penalty_audit where penalty_id=$1 order by id desc limit 1",[p.id]))[0].event,'BLOQUEADO');
});
test('exemplo de três devoluções recalcula dez dias desde a última devolução',async()=>{
 await seed('exemplo-pdv',1,{start:shift(today,-42)});await seed('exemplo-pdv',1,{start:shift(today,-11)});
 let p=await set(await row('exemplo-pdv'),'BLOQUEADO');assert.equal((await row('exemplo-pdv')).status,'LIBERAR');
 await seed('exemplo-pdv',1,{start:shift(today,-4)});p=await row('exemplo-pdv');
 assert.equal(p.status,'BLOQUEADO');assert.equal(p.occurrence_count,3);assert.equal(p.penalty_days,10);assert.equal(p.penalty_start_date,shift(today,-3));
 assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::date::text d from delivery_return_penalties where id=$1",[p.id]))[0].d,shift(today,7));
});
test('saída de ocorrência da janela libera quando o novo prazo já venceu',async()=>{
 await seed('janela-encurta',3,{start:shift(today,-8)});let p=await set(await row('janela-encurta'),'BLOQUEADO');
 assert.equal((await row('janela-encurta')).status,'BLOQUEADO');
 await db.exec('reset role');
 await q("update delivery_return_records set operation_date=$1::date,data=jsonb_set(data,'{operation_date}',to_jsonb($1::text)) where data->>'customer_code'='janela-encurta' and operation_date=$2::date",[shift(today,-61),shift(today,-10)]);await as();
 p=await row('janela-encurta');assert.equal(p.occurrence_count,2);assert.equal(p.penalty_days,7);assert.equal(p.status,'LIBERAR');
 assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::date::text d from delivery_return_penalties where id=$1",[p.id]))[0].d,today);
});
test('após liberação confirmada, devolução posterior inicia novo ciclo com toda a janela',async()=>{
 await seed('novo-ciclo',2,{start:shift(today,-15)});let p=await set(await row('novo-ciclo'),'BLOQUEADO');
 p=await row('novo-ciclo');assert.equal(p.status,'LIBERAR');p=await set(p,'LIBERADO');
 assert.equal((await row('novo-ciclo')).status,'LIBERADO');
 await db.exec('reset role');await q("update delivery_return_penalties set released_at=now()-interval '1 day' where id=$1",[p.id]);await as();
 await seed('novo-ciclo',1);p=await row('novo-ciclo');
 assert.equal(p.status,'BLOQUEAR');assert.equal(p.occurrence_count,3);assert.equal(p.penalty_days,10);assert.equal(p.blocked_at,null);
});
test('sem ocorrências válidas na janela o bloqueio permanece disponível para confirmar a liberação',async()=>{
 await seed('sem-ocorrencias',2);let p=await set(await row('sem-ocorrencias'),'BLOQUEADO');
 await db.exec('reset role');await q("update delivery_return_records set operation_date=operation_date-61,data=jsonb_set(data,'{operation_date}',to_jsonb((operation_date-61)::text)) where data->>'customer_code'='sem-ocorrencias'");await as();
 p=await row('sem-ocorrencias');assert.equal(p.status,'LIBERAR');assert.equal(p.occurrence_count,0);assert.equal(p.penalty_days,null);assert.equal(p.penalty_start_date,null);
 p=await set(p,'LIBERADO');assert.equal(p.status,'LIBERADO');
});
test('o prazo começa no dia seguinte à devolução, não permite liberar antes e retry é idempotente',async()=>{
 let r=await row('duas');const op=randomUUID(),before=Date.now();r=await set(r,'BLOQUEADO',op);assert.equal(r.status,'BLOQUEADO');assert.ok(Math.abs(Date.parse(r.blocked_at)-before)<15000);assert.equal(r.penalty_start_date,shift(today,1));
 assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::text d from delivery_return_penalties where id=$1",[r.id]))[0].d,shift(today,8)+' 00:00:00');
 const retry=await rpc('returns_set_penalty_status',[A,r.id,r.revision-1,op,'BLOQUEADO']);assert.equal(retry.revision,r.revision);
 await assert.rejects(()=>set(r,'LIBERADO'),/INVALID_PENALTY_TRANSITION/);
 await assert.rejects(()=>rpc('returns_set_penalty_status',[A,r.id,r.revision,op,'LIBERADO']),/OPERATION_CONFLICT/);
 await assert.rejects(()=>rpc('returns_set_penalty_status',[A,r.id,r.revision-1,randomUUID(),'BLOQUEADO']),/PENALTY_VERSION_CONFLICT/);
});
test('confirmação tardia não reinicia o prazo e prazo vencido passa a liberar',async()=>{
 await seed('confirmacao-tardia',2,{start:shift(today,-3)});let p=await set(await row('confirmacao-tardia'),'BLOQUEADO');
 assert.equal(p.penalty_start_date,shift(today,-2));assert.equal((await q("select (release_at at time zone 'America/Sao_Paulo')::date::text d from delivery_return_penalties where id=$1",[p.id]))[0].d,shift(today,5));
 await seed('confirmacao-vencida',2,{start:shift(today,-15)});p=await set(await row('confirmacao-vencida'),'BLOQUEADO');assert.ok(Date.parse(p.release_at)<Date.parse(p.blocked_at));assert.equal((await row('confirmacao-vencida')).status,'LIBERAR');
});
test('o servidor muda para Liberar ao vencer o prazo e preserva o histórico até a confirmação final',async()=>{
 await db.exec('reset role');await q("update delivery_return_records set operation_date=operation_date-15,data=jsonb_set(data,'{operation_date}',to_jsonb((operation_date-15)::text)) where data->>'customer_code'='duas'");await as();
 let r=await row('duas');assert.equal(r.status,'LIBERAR');const count=(await q('select count(*)::int n from delivery_return_penalty_audit where penalty_id=$1',[r.id]))[0].n;
 await snapshot();assert.equal((await q('select count(*)::int n from delivery_return_penalty_audit where penalty_id=$1',[r.id]))[0].n,count);
 r=await set(r,'LIBERADO');assert.equal(r.status,'LIBERADO');assert.ok(r.released_at);
 assert.equal((await row('duas')).status,'LIBERADO');
 const history=await q('select event,actor_name from delivery_return_penalty_audit where penalty_id=$1 order by id',[r.id]);assert.deepEqual(history.map(x=>x.event),['BLOQUEAR','BLOQUEADO','LIBERAR','LIBERADO']);assert.equal(history[2].actor_name,'Sistema');
});
test('editar as regras recalcula bloqueios existentes e protege contra edição concorrente',async()=>{
 let active=await row('faixa-3');active=await set(active,'BLOQUEADO');const deadline=active.release_at;
 let rules=await rpc('returns_penalty_rules',[A]);assert.deepEqual(rules.rules,baseRules);assert.equal(rules.revision,0);
 const changed={...baseRules,'2':9,'3':12,'7':42};rules=await rpc('returns_save_penalty_rules',[A,0,JSON.stringify(changed)]);assert.equal(rules.revision,1);
 assert.notEqual((await row('faixa-3')).release_at,deadline);assert.equal((await row('faixa-3')).penalty_days,12);assert.equal((await row('faixa-9')).penalty_days,42);
 await assert.rejects(()=>rpc('returns_save_penalty_rules',[A,0,JSON.stringify(changed)]),/PENALTY_VERSION_CONFLICT/);
 for(const invalid of [{...baseRules,'2':0},{...baseRules,'7':3651},{...baseRules,'3':2.5},{'2':7}, {...baseRules,'9':12}])await assert.rejects(()=>rpc('returns_save_penalty_rules',[A,1,JSON.stringify(invalid)]),/INVALID_PENALTY_RULES/);
});
test('uma regra da outra unidade não vaza e consulta não altera status nem tabelas diretamente',async()=>{
 await seed('unidade-b',3,{unit:B});await assert.rejects(()=>rpc('returns_penalty_snapshot',[B]),/FORBIDDEN/);await assert.rejects(()=>rpc('returns_penalty_period_snapshot',[B,today,today]),/FORBIDDEN/);await assert.rejects(()=>rpc('returns_penalty_rules',[B]),/FORBIDDEN/);
 await as(viewer);const r=await row('faixa-4');await assert.rejects(()=>set(r,'BLOQUEADO'),/FORBIDDEN/);await assert.rejects(()=>rpc('returns_save_penalty_rules',[A,1,JSON.stringify(baseRules)]),/FORBIDDEN/);
 await assert.rejects(()=>q("update delivery_return_penalties set status='LIBERADO'"),/permission denied/);await assert.rejects(()=>q('select disb_private.refresh_return_penalties()'),/permission denied/);
 await db.exec('reset role;set role anon');await assert.rejects(()=>rpc('returns_penalty_snapshot',[A]),/permission denied/);
 await as();await db.exec('reset role');await q('update profiles set active=false where id=$1',[editor]);await as();await assert.rejects(()=>snapshot(),/FORBIDDEN/);await db.exec('reset role');await q('update profiles set active=true where id=$1',[editor]);await as();
});
test('motorista em coluna de ajudante só é recuperado com nome conhecido e sem ambiguidade',async()=>{
 await seed('crew-helper',2);await db.exec('reset role');await q("insert into drivers(name) values('Condutor conhecido'),('Segundo condutor')");
 const data={operation_date:today,customer_code:'crew-helper',map_number:'map-0'};
 let crew=(await q('select disb_private.resolve_return_crew($1,$2,$3) v',[A,JSON.stringify(data),JSON.stringify({driver:'0',helper1:'Condutor conhecido',helper2:'Auxiliar'})]))[0].v;assert.equal(crew.driver,'Condutor conhecido');assert.equal(crew.helper1,'Auxiliar');assert.equal(crew.helper2,'');
 crew=(await q('select disb_private.resolve_return_crew($1,$2,$3) v',[A,JSON.stringify(data),JSON.stringify({driver:'',helper1:'Condutor conhecido',helper2:'Segundo condutor'})]))[0].v;assert.equal(crew.driver,'');assert.equal(crew.helper1,'Condutor conhecido');
 crew=(await q('select disb_private.resolve_return_crew($1,$2,$3) v',[A,JSON.stringify(data),JSON.stringify({driver:'',helper1:'Auxiliar desconhecido'})]))[0].v;assert.equal(crew.driver,'');await as();
});
test('referência completa do mesmo mapa/data supre jornada parcial e não cruza unidades ou datas',async()=>{
 await seed('crew-map',2);await db.exec('reset role');await q("update delivery_return_records set data=jsonb_set(data,'{map_number}','\"crew-ref-0\"') where data->>'customer_code'='crew-map'");await q('insert into maps(map_number,map_date,driver,helper1,helper2) values($1,$2,$3,$4,$5)',['crew-ref-0',today,'Motorista da referência','Auxiliar um','Auxiliar dois']);
 const data={operation_date:today,customer_code:'crew-map',map_number:'crew-ref-0'},partial={driver:'',helper1:'Auxiliar um'};
 let crew=(await q('select disb_private.resolve_return_crew($1,$2,$3) v',[A,JSON.stringify(data),JSON.stringify(partial)]))[0].v;assert.equal(crew.driver,'Motorista da referência');assert.equal(crew.helper2,'Auxiliar dois');
 crew=(await q('select disb_private.resolve_return_crew($1,$2,$3) v',[A,JSON.stringify({...data,operation_date:shift(today,-1)}),JSON.stringify(partial)]))[0].v;assert.equal(crew.driver,'');
 await seed('collision',1,{unit:B});await db.exec('reset role');await q("update delivery_return_records set data=jsonb_set(data,'{map_number}','\"crew-ref-0\"') where data->>'customer_code'='collision'");crew=(await q('select disb_private.resolve_return_crew($1,$2,$3) v',[A,JSON.stringify(data),JSON.stringify(partial)]))[0].v;assert.equal(crew.driver,'');await as();
});

const catalog=()=>rpc('returns_reason_catalog',[A]);
const owner=async code=>(await catalog()).find(r=>r.reason_key==='C:'+code);
const changeOwner=(r,value,op=randomUUID())=>rpc('returns_set_reason_owner',[A,r.reason_key,r.revision,value,op]);
test('catálogo mantém códigos de mesmo nome com responsáveis diferentes e desconhecidos começam sem responsável',async()=>{
 const list=await catalog();assert.equal(list.filter(r=>r.reason_code).length,41);assert.equal((await owner('33')).responsible,'VENDAS');assert.equal((await owner('65')).responsible,'MERCADO');
 await seed('motivo-novo',2,{reasonCode:'999',reason:'CLIENTE CANCELOU'});assert.equal(await row('motivo-novo'),undefined);const unknown=await owner('999');assert.equal(unknown.responsible,'SEM_RESPONSAVEL');assert.equal(unknown.description,'CLIENTE CANCELOU');
 await seed('nao-pediu-vendas',2,{reasonCode:'33',reason:'Nao Fez Pedido'});assert.equal(await row('nao-pediu-vendas'),undefined);
 await seed('nao-pediu-mercado',2,{reasonCode:'65',reason:'NÃO FEZ PEDIDO'});assert.equal((await row('nao-pediu-mercado')).occurrence_count,2);
});
test('Sem Vasilhame sem código conta mesmo quando já existe um rótulo legado sem responsável',async()=>{
 await db.exec('reset role');
 await q("insert into delivery_return_reason_owners(unit,reason_key,description,responsible) values($1,'T:sem vasilhame','Sem Vasilhame','SEM_RESPONSAVEL')",[A]);
 await as();
 await seed('sem-vasilhame-legado',2,{reasonCode:'',reason:'Sem Vasilhame.'});
 assert.equal((await row('sem-vasilhame-legado')).occurrence_count,2);
 const period=await rpc('returns_penalty_period_snapshot',[A,today,today]);
 const rows=period.rows.filter(r=>r.customer_code==='sem-vasilhame-legado');
 assert.equal(rows.length,2);
 assert.ok(rows.every(r=>r.penalty_eligible&&r.responsibles.includes('MERCADO')));
});
test('só Mercado penaliza; reclassificação tem histórico, revisão e retry sem duplicar',async()=>{
 await seed('responsavel-editavel',2,{reasonCode:'88',reason:'Refugo de vasilhame'});let r=await owner('88');assert.ok(await row('responsavel-editavel'));const op=randomUUID(),saved=await changeOwner(r,'LOGISTICA',op);assert.equal(saved.responsible,'LOGISTICA');assert.equal(await row('responsavel-editavel'),undefined);
 const replay=await changeOwner(r,'LOGISTICA',op);assert.equal(replay.revision,saved.revision);
 await assert.rejects(()=>changeOwner(r,'VENDAS'),/REASON_VERSION_CONFLICT/);
 assert.equal((await q('select count(*)::int n from delivery_return_reason_audit where reason_key=$1',['C:88']))[0].n,1);
 assert.equal((await owner('88')).responsible,'LOGISTICA');await catalog();assert.equal((await owner('88')).responsible,'LOGISTICA');
});
test('descartar exige justificativa, exclui todas as notas da ocorrência e mantém a base fiscal e autoria',async()=>{
 await seed('descartavel',2,{notes:10});let p=await row('descartavel');const initial=(await q("select count(*)::int n from delivery_return_records where data->>'customer_code'='descartavel'"))[0].n;
 await assert.rejects(()=>rpc('returns_discard_occurrence',[A,today,'descartavel','map-0',' ',randomUUID()]),/JUSTIFICATION_REQUIRED/);
 const op=randomUUID(),args=[A,today,'descartavel','map-0','Cliente apresentou evidência de falha da entrega',op];const result=await rpc('returns_discard_occurrence',args);assert.equal(result.created_by,editor);assert.equal(result.justification,args[4]);assert.equal((await rpc('returns_discard_occurrence',args)).id,result.id);
 assert.equal(await row('descartavel'),undefined);assert.equal((await q("select count(*)::int n from delivery_return_records where data->>'customer_code'='descartavel'"))[0].n,initial);
 const details=await rpc('returns_customer_occurrences',[A,p.id]);assert.equal(details.rows.length,20);assert.equal(details.rows.filter(r=>r.exclusion).length,10);assert.equal(details.rows.filter(r=>r.penalty_eligible).length,10);
 await assert.rejects(()=>rpc('returns_discard_occurrence',[A,today,'inexistente','map-x','Justificativa',randomUUID()]),/OCCURRENCE_NOT_FOUND/);
});
test('perder a reincidência válida coloca bloqueio em Liberar sem apagar o histórico',async()=>{
 await seed('bloqueado-descartado',2);let p=await row('bloqueado-descartado');p=await set(p,'BLOQUEADO');const deadline=p.release_at;
 await rpc('returns_discard_occurrence',[A,today,'bloqueado-descartado','map-0','Reclassificação confirmada pela auditoria',randomUUID()]);p=await row('bloqueado-descartado');assert.equal(p.status,'LIBERAR');assert.equal(p.eligible_occurrence_count,1);assert.match(p.eligibility_note,/Menos de duas/);assert.ok(Date.parse(p.release_at)<Date.parse(deadline));assert.equal(p.occurrence_count,1);
 const events=await q('select event from delivery_return_penalty_audit where penalty_id=$1 order by id',[p.id]);assert.deepEqual(events.map(x=>x.event),['BLOQUEAR','BLOQUEADO','LIBERAR']);
});
test('responsáveis e descartes respeitam perfil, unidade e vedam escrita direta',async()=>{
 await as(viewer);const r=await owner('70');await assert.rejects(()=>changeOwner(r,'LOGISTICA'),/FORBIDDEN/);await assert.rejects(()=>rpc('returns_discard_occurrence',[A,today,'duas','map-0','Justificativa',randomUUID()]),/FORBIDDEN/);
 await assert.rejects(()=>q("update delivery_return_reason_owners set responsible='MERCADO'"),/permission denied/);await assert.rejects(()=>q('delete from delivery_return_exclusions'),/permission denied/);
 await assert.rejects(()=>rpc('returns_reason_catalog',[B]),/FORBIDDEN/);await as();
});

test('consulta de reincidências tem fachada invoker, autorização por unidade e execução anônima negada',async()=>{
 await as();assert.equal((await q("select prosecdef from pg_proc where oid='public.returns_penalty_period_snapshot(text,date,date)'::regprocedure"))[0].prosecdef,false);
 await as(viewer);assert.ok(Array.isArray((await rpc('returns_penalty_period_snapshot',[A,today,today])).rows));await assert.rejects(()=>rpc('returns_penalty_period_snapshot',[B,today,today]),/FORBIDDEN/);
 await db.exec('reset role;set role anon');await assert.rejects(()=>rpc('returns_penalty_period_snapshot',[A,today,today]),/permission denied/);await as();
});
