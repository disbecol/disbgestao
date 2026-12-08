import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite(),A='Matriz Caicó',B='Filial Pau dos Ferros',admin=randomUUID(),editor=randomUUID(),viewer=randomUUID();
const migration=await readFile(new URL('../supabase/87_delivery_returns.sql',import.meta.url),'utf8');
const moduleNamesFix=await readFile(new URL('../supabase/migrations/20261123105236_module_settings_names_compatibility.sql',import.meta.url),'utf8');
const monitoringMigration=await readFile(new URL('../supabase/90_returns_driver_monitoring.sql',import.meta.url),'utf8');
const monitoringOrderFile=(await readdir(new URL('../supabase/migrations/',import.meta.url))).find(f=>f.endsWith('_returns_monitoring_order_amount.sql'));
const monitoringOrderMigration=await readFile(new URL('../supabase/migrations/'+monitoringOrderFile,import.meta.url),'utf8');
const monitoringStatusMigration=await readFile(new URL('../supabase/migrations/20261208110636_returns_monitoring_manual_status.sql',import.meta.url),'utf8');
const prioritiesMigration=await readFile(new URL('../supabase/91_returns_priorities.sql',import.meta.url),'utf8');
const priorityRoutesMigration=await readFile(new URL('../supabase/92_returns_priority_routes.sql',import.meta.url),'utf8');
const googlePrioritiesMigration=await readFile(new URL('../supabase/93_returns_google_priorities.sql',import.meta.url),'utf8');
const googleMigration=await readFile(new URL('../supabase/88_returns_google_sources.sql',import.meta.url),'utf8');
const cityMigration=await readFile(new URL('../supabase/migrations/20261117170852_returns_city_names.sql',import.meta.url),'utf8');
const partialMigration=await readFile(new URL('../supabase/migrations/20261117181315_returns_partial_status.sql',import.meta.url),'utf8');
const customerMigration=await readFile(new URL('../supabase/migrations/20261117203259_customer_catalog_csv.sql',import.meta.url),'utf8');
const migrationDirectory=new URL('../supabase/migrations/',import.meta.url);
const cityRestoreFile=(await readdir(migrationDirectory)).find(name=>name.endsWith('_returns_city_names_restore.sql'));
assert.ok(cityRestoreFile,'Migração de restauração de cidades presente');
const cityRestore=await readFile(new URL(cityRestoreFile,migrationDirectory),'utf8');
async function as(id=admin){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
const query=async(s,a=[])=> (await db.query(s,a)).rows;
const rpc=async(n,a)=> (await query(`select public.${n}(${a.map((_,i)=>'$'+(i+1)).join(',')}) as v`,a))[0].v;
before(async()=>{
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;
 create table profiles(id uuid primary key,name text,role text,active boolean default true);
 create table units(name text primary key,active boolean default true);
 create table user_units(user_id uuid,unit_name text);
 create table permissions(code text primary key,module text,name text,description text,sort_order int,active boolean);
 create table role_permissions(role text,permission_code text,primary key(role,permission_code));
 create table user_permissions(user_id uuid,permission_code text,allowed boolean);
 create table module_settings(module_name text primary key,active boolean default true);
 insert into module_settings values('Pedidos',false);
 create table customers(id uuid primary key default gen_random_uuid(),code text,name text,city text,branch text);
 create table maps(id uuid primary key default gen_random_uuid(),map_number text,map_date date,driver text,helper1 text,helper2 text);
 create function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$select coalesce((select role='ADMIN' and active from profiles where id=auth.uid()),false)$$;`);
 for(const [file,fn] of [['18_v1_4_0_permissoes_avarias_vendas.sql','has_permission'],['26_v1_6_0_unidades_por_usuario.sql','user_has_unit']]){
  const s=await readFile(new URL('../supabase/'+file,import.meta.url),'utf8');await db.exec(s.match(new RegExp('create or replace function public\\.'+fn+'\\([\\s\\S]*?\\$\\$;'))[0]);
 }
 await query('insert into units(name) values($1),($2)',[A,B]);
 for(const [id,name,role] of [[admin,'Admin','ADMIN'],[editor,'Analista','CONFERENTE'],[viewer,'Leitura','CONFERENTE']]){await query('insert into profiles(id,name,role) values($1,$2,$3)',[id,name,role]);await query('insert into user_units values($1,$2)',[id,A]);}
 try{await db.exec(migration);}catch(e){throw Error(`${e.message}; linha ${migration.slice(0,Number(e.position||1)).split('\n').length}; ${e.where||''}`);}
 try{await db.exec(monitoringMigration);}catch(e){throw Error(`${e.message}; linha ${monitoringMigration.slice(0,Number(e.position||1)).split('\n').length}; ${e.where||''}`);}
 try{await db.exec(prioritiesMigration);}catch(e){throw Error(`${e.message}; linha ${prioritiesMigration.slice(0,Number(e.position||1)).split('\n').length}; ${e.where||''}`);}
 try{await db.exec(priorityRoutesMigration);}catch(e){throw Error(`${e.message}; linha ${priorityRoutesMigration.slice(0,Number(e.position||1)).split('\n').length}; ${e.where||''}`);}
 try{await db.exec(googleMigration);}catch(e){throw Error(`${e.message}; linha ${googleMigration.slice(0,Number(e.position||1)).split('\n').length}; ${e.where||''}`);}
 try{await db.exec(googlePrioritiesMigration);}catch(e){throw Error(`${e.message}; linha ${googlePrioritiesMigration.slice(0,Number(e.position||1)).split('\n').length}; ${e.where||''}`);}
 await db.exec(monitoringStatusMigration);
 await db.exec(monitoringOrderMigration);
 for(const code of ['RETURNS_VIEW','RETURNS_EDIT','RETURNS_IMPORT'])await query('insert into user_permissions values($1,$2,true)',[editor,code]);
 await query("insert into user_permissions values($1,'RETURNS_VIEW',true)",[viewer]);
});
after(()=>db.close());
const row=(over={})=>({row_key:'2026-11-01~1',operation_date:'2026-11-01',return_date:'2026-11-01',customer_code:'42',customer_name:'Cliente exemplo',map_number:'1',invoice_number:'11',amount_cents:4200,volume_hl:1.5,reason:'Recusa',...over});
async function start(kind='REPORT',count=1){const id=randomUUID();await rpc('returns_begin_import',[id,A,kind,'exemplo.csv','a'.repeat(64),count]);return id;}
async function publish(kind,rows){const id=await start(kind,rows.length);await rpc('returns_stage_import',[id,JSON.stringify(rows)]);await rpc('returns_finish_import',[id]);return id;}
const caseData=(over={})=>({operation_date:'2026-11-01',customer_code:'42',map_number:'1',customer_name:'Cliente exemplo',driver_reason:'Recusa',driver_treatment:'Retorno solicitado',client_reason:'Preço',client_statement:'Cliente explicou o motivo',status:'AGUARDANDO_REPASSE',order_amount_cents:4200,...over});
const save=(id,rev,data,op=randomUUID(),unit=A)=>rpc('returns_save_case',[id,unit,rev,op,JSON.stringify(data)]);

test('instalação de Devoluções aceita Pedidos existente e preserva seu estado',async()=>{
 await db.exec('reset role');
 assert.equal((await query("select active from module_settings where module_name='Pedidos'"))[0].active,false);
 await assert.rejects(()=>query("insert into module_settings values('Modulo inexistente',true)"),/module_settings_name_valid/);
});

test('reexecutar a instalação inicial é bloqueado antes de sobrescrever funções atualizadas',async()=>{
 await db.exec('reset role');
 const before=(await query("select md5(prosrc) hash from pg_proc where oid='public.returns_priority_routes(text,date)'::regprocedure"))[0].hash;
 try{await assert.rejects(()=>db.exec(migration),/DEVOLUCOES_JA_INSTALADO/);}finally{await db.exec('rollback');}
 assert.equal((await query("select md5(prosrc) hash from pg_proc where oid='public.returns_priority_routes(text,date)'::regprocedure"))[0].hash,before);
 assert.equal((await query("select active from module_settings where module_name='Pedidos'"))[0].active,false);
});
const monitoringData=(over={})=>({operation_date:'2026-11-01',customer_code:'42',map_number:'1',branch:'MATRIZ',customer_name:'Cliente exemplo',city:'Caicó',seller:'Vendedor',driver:'Motorista',driver_reason:'PDV fechado',driver_treatment:'Cliente ausente',status:'EM_TRATAMENTO',...over});
const saveMonitoring=(id,rev,data,op=randomUUID(),unit=A)=>rpc('returns_save_monitoring',[id,unit,rev,op,JSON.stringify(data)]);
const setMonitoringStatus=(id,rev,status,op=randomUUID(),unit=A)=>rpc('returns_set_monitoring_status',[id,unit,rev,op,status]);

const priorityData=(over={})=>({priority_date:'2026-11-21',customer_code:'900',customer_name:'Cliente prioridade',city:'Caicó',seller:'Valter',order_amount_cents:12345,visit_day:'Sexta-feira',off_route:true,focus_client:true,reason:'Acompanhar devolução',...over});
const savePriority=(id,rev,data,op=randomUUID(),unit=A)=>rpc('returns_save_priority',[id,unit,rev,op,JSON.stringify(data)]);
const priorityRecord=(over={})=>{const p=priorityData(over),operation_date=p.priority_date;return {row_key:`${operation_date}~${p.customer_code}`,operation_date,priority_date:operation_date,customer_code:p.customer_code,customer_name:p.customer_name,city:p.city,seller:p.seller,order_amount_cents:p.order_amount_cents,visit_day:p.visit_day,off_route:p.off_route,focus_client:p.focus_client,reason:p.reason};};

test('RLS e RPC recusam outra unidade inclusive para admin; anon não consulta',async()=>{
 await as();await publish('REPORT',[row()]);
 await assert.rejects(()=>rpc('returns_snapshot',[B,'2026-11-01','2026-11-30']),/FORBIDDEN/);
 await db.exec('reset role');await db.exec('set role anon');await assert.rejects(()=>query('select * from delivery_return_cases'),/permission denied/);
 await as(viewer);await assert.rejects(()=>start(),/FORBIDDEN/);await assert.rejects(()=>save(randomUUID(),0,caseData()),/FORBIDDEN/);
});
test('monitoramento mantém apontamentos separados e indica quando a devolução chega pela planilha',async()=>{
 await as(editor);await publish('REPORT',[row()]);
 const id=randomUUID(),operation=randomUUID(),created=await saveMonitoring(id,0,monitoringData(),operation);
 assert.equal(created.id,id);assert.equal(created.driver_reason,'PDV fechado');assert.deepEqual(await saveMonitoring(id,0,monitoringData(),operation),created);
 const snapshot=await rpc('returns_monitoring_snapshot',[A,'2026-11-01','2026-11-30']);
 assert.equal(snapshot.monitoring.length,1);assert.equal(snapshot.monitoring[0].found_in_report,true);
 await assert.rejects(()=>saveMonitoring(randomUUID(),0,monitoringData(),randomUUID(),B),/FORBIDDEN/);
 await as(viewer);assert.equal((await rpc('returns_monitoring_snapshot',[A,'2026-11-01','2026-11-30'])).monitoring.length,1);
 await assert.rejects(()=>saveMonitoring(randomUUID(),0,monitoringData()),/FORBIDDEN/);
 await db.exec('reset role');await db.exec('set role anon');await assert.rejects(()=>query('select * from delivery_return_monitoring'),/permission denied/);
});
test('prioridades importadas da planilha são isoladas por unidade, data e código',async()=>{
 await as(editor);const id=randomUUID(),operation=randomUUID(),data=priorityData(),first=await savePriority(id,0,data,operation);
 assert.equal(first.id,id);assert.equal(first.order_amount_cents,12345);assert.equal(first.off_route,true);assert.deepEqual(await savePriority(id,0,data,operation),first);
 await assert.rejects(()=>savePriority(id,0,priorityData({reason:'Outra justificativa'})),/PRIORITY_VERSION_CONFLICT/);
 const second=await savePriority(id,1,priorityData({reason:'Justificativa atualizada'}));assert.equal(second.revision,2);
 assert.equal(await rpc('returns_priority_lookup',[A,'2026-11-21','900']),null);
 assert.equal((await rpc('returns_priority_snapshot',[A,'2026-11-21','2026-11-21'])).priorities.length,0);
 await publish('PRIORITIES',[priorityRecord({reason:'Da planilha'})]);
 const imported=await rpc('returns_priority_lookup',[A,'2026-11-21','900']);assert.equal(imported.reason,'Da planilha');assert.equal(imported.priority_date,'2026-11-21');
 assert.equal((await rpc('returns_priority_snapshot',[A,'2026-11-21','2026-11-21'])).priorities.length,1);
 await assert.rejects(()=>savePriority(randomUUID(),0,data,randomUUID(),B),/FORBIDDEN/);
 await as(viewer);assert.equal((await rpc('returns_priority_lookup',[A,'2026-11-21','900'])).reason,'Da planilha');
 await assert.rejects(()=>savePriority(randomUUID(),0,data),/FORBIDDEN/);
 await db.exec('reset role');await db.exec('set role anon');await assert.rejects(()=>query('select * from delivery_return_priorities'),/permission denied/);
});
test('consulta em lote cruza todas as prioridades da data com pedidos e jornadas da unidade',async()=>{
 await as(editor);
 const day='2026-11-22';
 await publish('PRIORITIES',[priorityRecord({priority_date:day,customer_code:'990'}),priorityRecord({priority_date:day,customer_code:'991',customer_name:'Cliente sem rota'})]);
 await publish('ORDERS',[{row_key:'priority-order',operation_date:day,map_number:'9',customer_code:'990',customer_name:'Cliente prioridade',order_amount_cents:12000}]);
 await publish('JOURNEYS',[{row_key:day+'~9',operation_date:day,map_number:'9',driver:'Motorista confirmado',helper1:'Ajudante'}]);
 const rows=await rpc('returns_priority_routes',[A,day]);
 assert.equal(rows.length,2);
 const assigned=rows.find(row=>row.priority.customer_code==='990');assert.equal(assigned.routes.length,1);assert.equal(assigned.routes[0].map_number,'9');assert.equal(assigned.routes[0].driver,'Motorista confirmado');
 const pending=rows.find(row=>row.priority.customer_code==='991');assert.equal(pending.routes[0].map_number,'');assert.equal(pending.routes[0].driver,'');
 await assert.rejects(()=>rpc('returns_priority_routes',[B,day]),/FORBIDDEN/);
 await as(viewer);assert.equal((await rpc('returns_priority_routes',[A,day])).length,2);
 await db.exec('reset role');await db.exec('set role anon');await assert.rejects(()=>rpc('returns_priority_routes',[A,day]),/permission denied/);
});
test('prévia parcial não aparece; publicação e repetição são atômicas e não duplicam',async()=>{
 await as(editor);const id=await start('REPORT',2);
 await rpc('returns_stage_import',[id,JSON.stringify([row({row_key:'stage-a'})])]);
 await assert.rejects(()=>rpc('returns_finish_import',[id]),/IMPORT_INCOMPLETE/);
 assert.equal((await query("select * from delivery_return_records where row_key='stage-a'")).length,0);
 await rpc('returns_stage_import',[id,JSON.stringify([row({row_key:'stage-a'}),row({row_key:'stage-b',invoice_number:'12'})])]);
 assert.equal(await rpc('returns_finish_import',[id]),2);assert.equal(await rpc('returns_finish_import',[id]),2);
 assert.equal((await query('select * from delivery_return_records where import_id=$1',[id])).length,2);
});
test('linhas inválidas, conflito de lote e escrita direta são bloqueados',async()=>{
 await as(editor);const id=await start();await assert.rejects(()=>rpc('returns_stage_import',[id,JSON.stringify([row({amount_cents:-1})])]),/INVALID_REPORT/);
 await rpc('returns_stage_import',[id,JSON.stringify([row()])]);await assert.rejects(()=>rpc('returns_stage_import',[id,JSON.stringify([row({amount_cents:999})])]),/IMPORT_ROW_CONFLICT/);
 await assert.rejects(()=>query("insert into delivery_return_records values('x','x','x',null,'{}',null,now())"),/permission denied/);
 await assert.rejects(()=>query("select public.returns_enrich($1,'{}')",[B]),/permission denied/);
});
test('edição mantém histórico e autoria; revisão impede sobrescrita; retry não duplica',async()=>{
 await as(editor);const id=randomUUID(),op=randomUUID(),data=caseData();const first=await save(id,0,data,op);
 assert.equal(first.revision,1);assert.equal((await save(id,0,data,op)).revision,1);
 await assert.rejects(()=>save(id,0,caseData({status:'REVERTIDO'})),/RETURN_VERSION_CONFLICT/);
 const second=await save(id,1,caseData({status:'REVERTIDO',created_by:admin,unit:B}));assert.equal(second.revision,2);assert.equal(second.created_by,editor);assert.equal(second.unit,A);
 assert.equal((await query('select * from delivery_return_audit where case_id=$1',[id])).length,2);
 await assert.rejects(()=>save(id,1,caseData(),op),/OPERATION_CONFLICT/);
});
test('consulta associa pedido e equipe da data exata, nunca altera MAPAS',async()=>{
 await as(editor);
 await publish('ORDERS',[{row_key:'order1',operation_date:'2026-11-04',map_number:'9',customer_code:'44',customer_name:'Loja',order_amount_cents:10000},{row_key:'order2',operation_date:'2026-11-04',map_number:'10',customer_code:'44',customer_name:'Loja',order_amount_cents:20000}]);
 await db.exec('reset role');await query('insert into maps(map_number,map_date,driver,helper1) values($1,$2,$3,$4)',['9','2026-11-04','Motorista','Ajudante']);await as(editor);
 const matches=await rpc('returns_lookup',[A,'44','2026-11-04']);assert.equal(matches.length,2);assert.equal(matches.find(r=>r.map_number==='9').driver,'Motorista');
 await db.exec('reset role');assert.equal((await query('select * from maps')).length,1);assert.equal((await query('select driver from maps'))[0].driver,'Motorista');await as(editor);
 const other=await rpc('returns_lookup',[A,'44','2026-11-05']);assert.equal(other[0].order_amount_cents,null);assert.equal(other[0].driver,'');
 const snap=await rpc('returns_snapshot',[A,'2026-11-01','2026-11-30']);assert.ok(Array.isArray(snap.reports));assert.ok(Array.isArray(snap.cases));
});
test('cadastro compartilhado distingue o mesmo PDV entre revendas',async()=>{
 await db.exec('reset role');await query("insert into customers(code,name,city,branch) values('66','Loja Matriz','Caicó','Caicó'),('66','Loja Filial','Pau dos Ferros','Pau dos Ferros')");await as(editor);
 const found=await rpc('returns_lookup',[A,'66','2026-11-06']);assert.equal(found[0].customer_name,'Loja Matriz');assert.equal(found[0].city,'Caicó');
});
test('classificação DROP editada na auditoria aparece na análise das notas correspondentes',async()=>{
 await as(editor);const c=(await query("select * from delivery_return_cases where customer_code='42' and map_number='1' limit 1"))[0];
 await save(c.id,c.revision,caseData({is_drop:true}));const s=await rpc('returns_snapshot',[A,'2026-11-01','2026-11-30']);assert.ok(s.reports.filter(r=>r.customer_code==='42'&&r.map_number==='1').every(r=>r.is_drop===true));
});
test('mapa compartilhado com colisão entre unidades não fornece equipe ambígua',async()=>{
 await as(editor);await publish('ORDERS',[{row_key:'collision-a',operation_date:'2026-11-07',map_number:'99',customer_code:'66',customer_name:'Loja',order_amount_cents:10000}]);
 await db.exec('reset role');await query("insert into maps(map_number,map_date,driver) values('99','2026-11-07','Equipe sem unidade')");
 await query("insert into delivery_return_records(unit,kind,row_key,operation_date,data,import_id) select $1,'ORDERS','collision-b','2026-11-07',$2::jsonb,id from delivery_return_imports limit 1",[B,JSON.stringify({map_number:'99',customer_code:'66'})]);
 await as(editor);const found=await rpc('returns_lookup',[A,'66','2026-11-07']);assert.equal(found[0].driver,'');
 await publish('JOURNEYS',[{row_key:'2026-11-07~99',operation_date:'2026-11-07',map_number:'99',driver:'Equipe confirmada',helper1:'A'}]);
 assert.equal((await rpc('returns_lookup',[A,'66','2026-11-07']))[0].driver,'Equipe confirmada');
});
test('módulo inativo revoga consultas e mutações, sem apagar dados',async()=>{
 await db.exec('reset role');await db.exec("update module_settings set active=false where module_name='Devoluções'");await as(editor);
 assert.equal((await query('select * from delivery_return_cases')).length,0);await assert.rejects(()=>rpc('returns_snapshot',[A,'2026-11-01','2026-11-30']),/FORBIDDEN/);
 await db.exec('reset role');await db.exec("update module_settings set active=true where module_name='Devoluções'");await db.exec(moduleNamesFix);
 assert.ok((await query('select * from delivery_return_cases')).length>0);
});

async function stageGoogle(kind,rows,filename,count=rows.length){const id=randomUUID();await rpc('returns_begin_import',[id,A,kind,filename,'c'.repeat(64),count]);await rpc('returns_stage_import',[id,JSON.stringify(rows)]);return id;}
const sync=(id,action,ids=[],result={})=>rpc('returns_google_sync',[A,id,action,ids,JSON.stringify(result)]);
test('migração Google preserva os registros existentes e limita concorrência por unidade/autor',async()=>{
 await as(editor);const id=randomUUID();assert.equal((await sync(id,'START')).acquired,true);
 await as(admin);assert.equal((await sync(randomUUID(),'START')).acquired,false);await assert.rejects(()=>sync(id,'COMMIT'),/SYNC_LEASE_CONFLICT/);
 await as(viewer);await assert.rejects(()=>sync(randomUUID(),'START'),/FORBIDDEN/);await as(editor);await sync(id,'FAIL',[],{error:'Leitura interrompida'});
 assert.ok((await query('select * from delivery_return_cases')).length>0);await assert.rejects(()=>query("update delivery_return_google_sync set last_error=''"),/permission denied/);
});
test('bases Google são publicadas juntas, sem dados parciais após falha',async()=>{
 await as(editor);const id=randomUUID();await sync(id,'START');const report=await stageGoogle('REPORT',[row({row_key:'atomic-g-report'})],'Google Planilhas / REPORT / atomic');
 const orders=await stageGoogle('ORDERS',[{row_key:'atomic-order-1',operation_date:'2026-11-01',customer_code:'42',map_number:'1',order_amount_cents:1000}],'Google Planilhas / ORDERS / atomic',2);
 await assert.rejects(()=>sync(id,'COMMIT',[report,orders],{sources:{REPORT:{state:'OK',count:1}}}),/IMPORT_INCOMPLETE/);
 assert.equal((await query("select * from delivery_return_records where row_key='atomic-g-report'")).length,0);
 await rpc('returns_stage_import',[orders,JSON.stringify([{row_key:'atomic-order-2',operation_date:'2026-11-01',customer_code:'43',map_number:'1',order_amount_cents:1000}])]);
 const cases=(await query('select count(*)::int as n from delivery_return_cases'))[0].n;const state=await sync(id,'COMMIT',[report,orders],{sources:{REPORT:{state:'OK',count:1},ORDERS:{state:'OK',count:2}}});assert.ok(state.last_synced_at);
 assert.equal((await query("select * from delivery_return_records where row_key='atomic-g-report'")).length,1);assert.equal((await query('select count(*)::int as n from delivery_return_cases'))[0].n,cases);
});
test('sincronização publica seis origens da Matriz incluindo prioridade e cadastro de clientes',async()=>{
 await as(editor);const lease=randomUUID();await sync(lease,'START');
 const ids=[
  await stageGoogle('REPORT',[row({row_key:'six-report'})],'Google Planilhas / REPORT / six'),
  await stageGoogle('ORDERS',[{row_key:'six-order',operation_date:'2026-11-01',customer_code:'42',map_number:'1',order_amount_cents:1000}],'Google Planilhas / ORDERS / six'),
  await stageGoogle('CUSTOMERS',[{row_key:'six-customer',customer_code:'42',customer_name:'Cliente',city:'Caicó'}],'Google Planilhas / CUSTOMERS / six'),
  await stageGoogle('JOURNEYS',[{row_key:'six-journey',operation_date:'2026-11-01',map_number:'1',driver:'Motorista'}],'Google Planilhas / JOURNEYS / six'),
  await stageGoogle('ROUTES',[{row_key:'six-route',operation_date:'2026-11-01',planned_outlets:1,planned_hl:2}],'Google Planilhas / ROUTES / six'),
  await stageGoogle('PRIORITIES',[priorityRecord({priority_date:'2026-11-01'})],'Google Planilhas / PRIORITIES / six')
 ];
 const state=await sync(lease,'COMMIT',ids,{sources:{PRIORITIES:{state:'OK',count:1}}});
 assert.ok(state.last_synced_at);assert.equal((await query("select count(*)::int n from delivery_return_records where unit=$1 and kind='PRIORITIES' and row_key='2026-11-01~900'",[A]))[0].n,1);
 assert.equal((await query('select count(*)::int n from delivery_return_imports where id=any($1::uuid[]) and status=\'COMPLETED\'',[ids]))[0].n,6);
});
test('edição da planilha substitui apenas a versão da mesma origem Google',async()=>{
 await as(editor);const filename='Google Planilhas / REPORT / snapshot';const first=await stageGoogle('REPORT',[row({row_key:'snapshot-old'}),row({row_key:'snapshot-keep'})],filename);await rpc('returns_finish_import',[first]);
 await publish('REPORT',[row({row_key:'manual-preserved'})]);const next=await stageGoogle('REPORT',[row({row_key:'snapshot-keep',amount_cents:1500})],filename);await rpc('returns_finish_import',[next]);
 assert.equal((await query("select * from delivery_return_records where row_key='snapshot-old'")).length,0);assert.equal((await query("select (data->>'amount_cents')::int as v from delivery_return_records where row_key='snapshot-keep'"))[0].v,1500);assert.equal((await query("select * from delivery_return_records where row_key='manual-preserved'")).length,1);
});
test('lease expirada não publica e não pode encerrar a atualização de outro operador',async()=>{
 await as(editor);const old=randomUUID();await sync(old,'START');await db.exec('reset role');await query('update delivery_return_google_sync set lease_until=now()-interval \'1 second\' where unit=$1',[A]);await as(editor);await assert.rejects(()=>sync(old,'COMMIT'),/SYNC_LEASE_EXPIRED/);
 await as(admin);const next=randomUUID();assert.equal((await sync(next,'START')).acquired,true);await as(editor);await assert.rejects(()=>sync(old,'FAIL',[],{error:'atrasada'}),/SYNC_LEASE_CONFLICT/);await as(admin);await sync(next,'COMMIT',[],{sources:{REPORT:{state:'EMPTY'}}});
 await as(viewer);assert.equal((await query('select unit from delivery_return_google_sync')).length,1);
});
test('metadados dos pedidos complementam cidade existente sem apagar o cadastro compartilhado',async()=>{
 await as(editor);await publish('CUSTOMERS',[{row_key:'66',customer_code:'66',customer_name:'Loja Matriz',city:'',seller:'Vendedor Google',branch:A}]);const found=await rpc('returns_lookup',[A,'66','2026-11-06']);assert.equal(found[0].city,'Caicó');assert.equal(found[0].seller,'Vendedor Google');
});
test('troca de mês da planilha preserva os períodos anteriores',async()=>{
 await as(editor);const filename='Google Planilhas / REPORT / monthly';const oct=await stageGoogle('REPORT',[row({row_key:'archive-oct',operation_date:'2026-10-31',return_date:'2026-10-31'})],filename);await rpc('returns_finish_import',[oct]);const nov=await stageGoogle('REPORT',[row({row_key:'archive-nov'})],filename);await rpc('returns_finish_import',[nov]);assert.equal((await query("select * from delivery_return_records where row_key='archive-oct'")).length,1);
});
test('vendedor do relatório acompanha o pedido da nota/data, sem trocar pelo cadastro mais recente',async()=>{
 await as(editor);await publish('ORDERS',[{row_key:'historic-seller',operation_date:'2026-11-09',customer_code:'66',map_number:'100',invoice_number:'900',order_amount_cents:2000,city:'Caicó',seller:'Vendedor da nota'}]);await publish('REPORT',[row({row_key:'historic-note',operation_date:'2026-11-09',customer_code:'66',map_number:'100',invoice_number:'900',invoice_series:''})]);const snapshot=await rpc('returns_snapshot',[A,'2026-11-01','2026-11-30']);assert.equal(snapshot.reports.find(r=>r.row_key==='historic-note').seller,'Vendedor da nota');
});
test('código de cidade no pedido não prevalece sobre nome do cadastro; leitura não modifica os dados',async()=>{
 await db.exec('reset role');await db.exec(cityMigration);await as(editor);await publish('ORDERS',[{row_key:'coded-city',operation_date:'2026-11-10',customer_code:'66',map_number:'200',invoice_number:'901',order_amount_cents:2000,city:'RN00007148',seller:'Vendedor da nota'}]);const found=await rpc('returns_lookup',[A,'66','2026-11-10']);assert.equal(found[0].city,'Caicó');assert.equal(found[0].seller,'Vendedor da nota');const stored=await query("select data->>'city' city from delivery_return_records where row_key='coded-city'");assert.equal(stored[0].city,'RN00007148');
});
test('cidade de PDV sem cadastro é associada somente por código inequívoco da mesma unidade',async()=>{
 await db.exec('reset role');await query("insert into customers(code,name,city,branch) values('880','Referência','Santa Cruz','Caicó'),('881','Referência filial','Natal','Pau dos Ferros')");await as(editor);await publish('CUSTOMERS',[{row_key:'880',customer_code:'880',customer_name:'Referência',city:'RN00007254'},{row_key:'889',customer_code:'889',customer_name:'Sem cadastro',city:'RN00007254'}]);let found=await rpc('returns_lookup',[A,'889','2026-11-10']);assert.equal(found[0].city,'Santa Cruz');
 await db.exec('reset role');await query("insert into customers(code,name,city,branch) values('882','Conflito','Natal','Caicó')");await as(editor);await publish('CUSTOMERS',[{row_key:'882',customer_code:'882',customer_name:'Conflito',city:'RN00007254'}]);found=await rpc('returns_lookup',[A,'889','2026-11-10']);assert.equal(found[0].city,'');
});
test('helper de nomes não é exposto aos clientes nem ao acesso anônimo',async()=>{
 await db.exec('reset role');const privileges=(await query("select has_function_privilege('anon','public.returns_city_value(text[])','EXECUTE') anon,has_function_privilege('authenticated','public.returns_city_value(text[])','EXECUTE') client"))[0];assert.equal(privileges.anon,false);assert.equal(privileges.client,false);await as(viewer);assert.equal((await rpc('returns_lookup',[A,'66','2026-11-10']))[0].city,'Caicó');await assert.rejects(()=>query('select returns_city_value(array[\'RN00007148\',\'Caicó\'])'),/permission denied/);
});
test('devolução parcial salva com histórico e revisão sem ampliar o acesso de consulta',async()=>{
 await db.exec('reset role');await db.exec(partialMigration);await as(editor);const id=randomUUID(),data=caseData({customer_code:'partial-test',map_number:'partial-map',status:'PARCIAL'});const first=await save(id,0,data);assert.equal(first.status,'PARCIAL');const audit=(await query('select * from delivery_return_audit where case_id=$1',[id]))[0];assert.equal(audit.next.status,'PARCIAL');assert.equal(audit.actor_id,editor);await as(viewer);await assert.rejects(()=>save(id,first.revision,{...data,status:'DEVOLVIDO'}),/FORBIDDEN/);await as(editor);await assert.rejects(()=>save(id,0,{...data,status:'DEVOLVIDO'}),/RETURN_VERSION_CONFLICT/);await assert.rejects(()=>save(id,first.revision,{...data,status:'INVENTADO'}),/INVALID_CASE/);
});
test('importação do catálogo atualiza cadastro por filial, preserva ID, GPS e contatos e é idempotente',async()=>{
 await db.exec('reset role');await query("insert into permissions(code,module,name,description,sort_order,active) values('ADMIN_BASES','Administração','Bases','',10,true)");await query("insert into role_permissions values('ADMIN','ADMIN_BASES')");await query('insert into user_units values($1,$2)',[admin,B]);await db.exec('grant select on customers to authenticated');
 await db.exec('reset role');await db.exec('alter table customers add column latitude double precision;alter table customers add column longitude double precision;alter table customers add column updated_at timestamptz default now();create table test_contacts(id int primary key,customer_id uuid references customers(id));');await query("update customers set latitude=-6.4,longitude=-37.1 where code='66' and branch='Caicó'");await query("insert into test_contacts select 1,id from customers where code='66' and branch='Caicó'");const old=(await query("select id from customers where code='66' and branch='Caicó'"))[0].id;await db.exec(customerMigration);await as(admin);
 await db.exec('reset role');await db.exec('grant select on test_contacts to authenticated');await as(admin);
 const data=[{code:'66',name:'Nome atualizado',city:'Caicó',branch:'Caicó',registration_date:'2026-10-01'},{code:'9991',name:'Novo da filial',city:'Pau dos Ferros',branch:'Pau dos Ferros',registration_date:'2026-10-01'}];const result=await rpc('import_customer_catalog',[JSON.stringify(data)]);assert.equal(result.updated,1);assert.equal(result.inserted,1);const saved=(await query("select * from customers where code='66' and branch='Caicó'"))[0];assert.equal(saved.id,old);assert.equal(saved.latitude,-6.4);assert.equal(saved.longitude,-37.1);assert.equal((await query('select customer_id from test_contacts'))[0].customer_id,old);assert.equal((await rpc('import_customer_catalog',[JSON.stringify(data)])).unchanged,2);const found=await rpc('returns_lookup',[A,'66','2026-11-10']);assert.equal(found[0].registration_date,'2026-10-01');
});
test('catálogo recusa lote inválido sem alteração parcial e mantém autorização e unidade',async()=>{
 await as(admin);const before=(await query("select name from customers where code='66' and branch='Caicó'"))[0].name;await assert.rejects(()=>rpc('import_customer_catalog',[JSON.stringify([{code:'66',name:'Não deve gravar',city:'Caicó',branch:'Caicó'},{code:'9992',name:'Inválido',city:'Cidade',branch:'2'}])]),/CUSTOMER_IMPORT_INVALID/);assert.equal((await query("select name from customers where code='66' and branch='Caicó'"))[0].name,before);await as(viewer);await assert.rejects(()=>rpc('import_customer_catalog',[JSON.stringify([{code:'9992',name:'Bloqueado',city:'Cidade',branch:'Caicó'}])]),/FORBIDDEN/);await db.exec('reset role');await query("insert into user_permissions values($1,'ADMIN_BASES',true)",[editor]);await as(editor);await assert.rejects(()=>rpc('import_customer_catalog',[JSON.stringify([{code:'9992',name:'Outra unidade',city:'Cidade',branch:'Pau dos Ferros'}])]),/CUSTOMER_IMPORT_UNIT_FORBIDDEN/);
});

test('restaura nomes na consulta auditada após função legada priorizar código de cidade',async()=>{
 await as(editor);await publish('ORDERS',[{row_key:'restore-city-order',operation_date:'2026-11-11',customer_code:'66',map_number:'300',invoice_number:'930',order_amount_cents:2100,city:'RN00007148'}]);
 await publish('REPORT',[row({row_key:'restore-city-report',operation_date:'2026-11-11',customer_code:'66',map_number:'300',invoice_number:'930'})]);
 await db.exec('reset role');
 const legacy=googleMigration.match(/create or replace function public\.returns_enrich\([\s\S]*?\$\$;/)[0];await db.exec(legacy);
 await as(viewer);let snapshot=await rpc('returns_snapshot',[A,'2026-11-01','2026-11-30']);assert.equal(snapshot.reports.find(r=>r.row_key==='restore-city-report').city,'RN00007148');
 await db.exec('reset role');
 const before=(await query("select md5(string_agg(to_jsonb(r)::text,',' order by unit,kind,row_key)) hash from delivery_return_records r"))[0].hash;
 const audit=(await query("select md5(string_agg(to_jsonb(r)::text,',' order by id)) hash from delivery_return_audit r"))[0].hash;
 await db.exec(cityRestore);await as(viewer);snapshot=await rpc('returns_snapshot',[A,'2026-11-01','2026-11-30']);const restored=snapshot.reports.find(r=>r.row_key==='restore-city-report');assert.equal(restored.city,'Caicó');assert.equal(restored.registration_date,'2026-10-01');
 assert.equal((await rpc('returns_lookup',[A,'66','2026-11-11']))[0].city,'Caicó');
 await db.exec('reset role');assert.equal((await query("select md5(string_agg(to_jsonb(r)::text,',' order by unit,kind,row_key)) hash from delivery_return_records r"))[0].hash,before);assert.equal((await query("select md5(string_agg(to_jsonb(r)::text,',' order by id)) hash from delivery_return_audit r"))[0].hash,audit);
 await db.exec(cityRestore);await as(viewer);assert.equal((await rpc('returns_lookup',[A,'66','2026-11-11']))[0].city,'Caicó');await assert.rejects(()=>rpc('returns_lookup',[B,'66','2026-11-11']),/FORBIDDEN/);
});

test('repetir SQL 88 é bloqueado antes de remover a correção de cidades e data de cadastro',async()=>{
 await db.exec('reset role');const hash=(await query("select md5(prosrc) hash from pg_proc where oid='public.returns_enrich(text,jsonb)'::regprocedure"))[0].hash;
 try{await assert.rejects(()=>db.exec(googleMigration),/DEVOLUCOES_GOOGLE_JA_INSTALADO/);}finally{await db.exec('rollback');}
 assert.equal((await query("select md5(prosrc) hash from pg_proc where oid='public.returns_enrich(text,jsonb)'::regprocedure"))[0].hash,hash);
 const grants=(await query("select has_function_privilege('anon','public.returns_enrich(text,jsonb)','EXECUTE') anon,has_function_privilege('authenticated','public.returns_enrich(text,jsonb)','EXECUTE') client"))[0];assert.deepEqual(grants,{anon:false,client:false});
});

test('correção de cidades recusa uma função modificada sem sobrescrevê-la',async()=>{
 await db.exec('reset role');const before=(await query("select md5(prosrc) hash from pg_proc where oid='public.returns_enrich(text,jsonb)'::regprocedure"))[0].hash;
 await db.exec("begin;create or replace function public.returns_enrich(p_unit text,p_data jsonb) returns jsonb language sql as $$select p_data||jsonb_build_object('city','Customizada')$$;");
 try{await assert.rejects(()=>db.exec(cityRestore),/RETURNS_CITY_SOURCE_CHANGED/);}finally{await db.exec('rollback');}
 assert.equal((await query("select md5(prosrc) hash from pg_proc where oid='public.returns_enrich(text,jsonb)'::regprocedure"))[0].hash,before);
});

test('Monitoramento exige uma escolha manual válida e mantém os cinco status ao salvar',async()=>{
 await as();for(const status of ['',null,'UNKNOWN',5])await assert.rejects(()=>saveMonitoring(randomUUID(),0,monitoringData({customer_code:randomUUID(),status})),/INVALID_MONITORING_STATUS/);
 const missing=monitoringData({customer_code:randomUUID()});delete missing.status;await assert.rejects(()=>saveMonitoring(randomUUID(),0,missing),/INVALID_MONITORING_STATUS/);
 for(const status of ['EM_TRATAMENTO','AGUARDANDO_REPASSE','DEVOLVIDO','PARCIAL','REVERTIDO']){const saved=await saveMonitoring(randomUUID(),0,monitoringData({customer_code:randomUUID(),status}));assert.equal(saved.status,status);}
});
test('trocar somente o status preserva campos, autoria e auditoria, sem criar devolução auditada',async()=>{
 await as(editor);const id=randomUUID(),created=await saveMonitoring(id,0,monitoringData({customer_code:randomUUID()})),casesBefore=(await query('select count(*)::int n from delivery_return_cases'))[0].n;
 const changed=await setMonitoringStatus(id,created.revision,'PARCIAL');assert.equal(changed.status,'PARCIAL');assert.equal(changed.revision,created.revision+1);assert.equal(changed.updated_by,editor);assert.equal(changed.updated_by_name,'Analista');
 for(const field of ['operation_date','customer_code','map_number','branch','customer_name','city','seller','driver','driver_reason','driver_treatment','created_by','created_at'])assert.equal(changed[field],created[field],field);
 const audit=(await query('select previous,next from delivery_return_monitoring_audit where monitoring_id=$1 order by id desc limit 1',[id]))[0];assert.equal(audit.previous.data.status,'EM_TRATAMENTO');assert.equal(audit.next.data.status,'PARCIAL');assert.equal((await query('select count(*)::int n from delivery_return_cases'))[0].n,casesBefore);
});
test('status direto respeita revisão e reenvio idempotente, inclusive após outra atualização',async()=>{
 await as();const id=randomUUID(),created=await saveMonitoring(id,0,monitoringData({customer_code:randomUUID()})),op=randomUUID(),first=await setMonitoringStatus(id,created.revision,'DEVOLVIDO',op);
 assert.deepEqual(await setMonitoringStatus(id,created.revision,'DEVOLVIDO',op),first);
 await assert.rejects(()=>setMonitoringStatus(id,created.revision,'REVERTIDO',op),/MONITORING_OPERATION_CONFLICT/);
 await assert.rejects(()=>setMonitoringStatus(id,created.revision,'REVERTIDO'),/MONITORING_VERSION_CONFLICT/);
 const second=await saveMonitoring(id,first.revision,monitoringData({customer_code:created.customer_code,status:'DEVOLVIDO',driver_treatment:'Nova tratativa'}));assert.deepEqual(await setMonitoringStatus(id,created.revision,'DEVOLVIDO',op),first);
 const snapshot=await rpc('returns_monitoring_snapshot',[A,'2026-11-01','2026-11-30']);assert.equal(snapshot.monitoring.find(r=>r.id===id).revision,second.revision);assert.equal(snapshot.monitoring.find(r=>r.id===id).driver_treatment,'Nova tratativa');
});
test('status direto não concede gravação a consulta, anônimo ou outra unidade e rejeita valores inválidos',async()=>{
 await as();const id=randomUUID(),created=await saveMonitoring(id,0,monitoringData({customer_code:randomUUID()}));
 for(const status of ['',null,'INVALID'])await assert.rejects(()=>setMonitoringStatus(id,created.revision,status),/INVALID_MONITORING_STATUS/);
 await assert.rejects(()=>setMonitoringStatus(randomUUID(),1,'REVERTIDO'),/MONITORING_NOT_FOUND/);
 await assert.rejects(()=>setMonitoringStatus(id,created.revision,'REVERTIDO',randomUUID(),B),/FORBIDDEN/);
 await as(viewer);await assert.rejects(()=>setMonitoringStatus(id,created.revision,'REVERTIDO'),/FORBIDDEN/);
 await db.exec('reset role;set role anon');await assert.rejects(()=>setMonitoringStatus(id,created.revision,'REVERTIDO'),/permission denied/);await as();
});
test('registro legado sem status pode receber classificação e continua separado da correspondência no relatório',async()=>{
 await as();const id=randomUUID(),created=await saveMonitoring(id,0,monitoringData({customer_code:randomUUID()}));await db.exec('reset role');await query("update delivery_return_monitoring set data=data-'status' where id=$1",[id]);await as();
 const before=await rpc('returns_monitoring_snapshot',[A,'2026-11-01','2026-11-30']);assert.equal(before.monitoring.find(r=>r.id===id).status,undefined);
 const changed=await setMonitoringStatus(id,created.revision,'EM_TRATAMENTO');assert.equal(changed.status,'EM_TRATAMENTO');
 const after=await rpc('returns_monitoring_snapshot',[A,'2026-11-01','2026-11-30']);assert.equal(after.monitoring.find(r=>r.id===id).found_in_report,false);
});

test('monitoramento soma o pedido completo e cruza unidade, data, cliente e mapa sem usar o valor devolvido',async()=>{await as(editor);const id=randomUUID(),base={operation_date:'2026-11-26',customer_code:'order-monitor-test',map_number:'700',customer_name:'Cliente pedido'};await publish('ORDERS',[{...base,row_key:'order-monitor-a',order_amount_cents:12500},{...base,row_key:'order-monitor-b',order_amount_cents:2500},{...base,row_key:'order-monitor-other-map',map_number:'701',order_amount_cents:90000},{...base,row_key:'order-monitor-other-day',operation_date:'2026-11-27',order_amount_cents:80000},{...base,row_key:'order-monitor-other-customer',customer_code:'another',order_amount_cents:70000}]);await publish('REPORT',[row({...base,row_key:'return-monitor-test',amount_cents:111})]);await db.exec('reset role');await query("insert into delivery_return_records(unit,kind,row_key,operation_date,data,import_id) select $1,kind,'foreign-monitor-order',operation_date,jsonb_set(data,'{order_amount_cents}','999999'::jsonb),import_id from delivery_return_records where unit=$2 and kind='ORDERS' and row_key='order-monitor-a'",[B,A]);await as(editor);const saved=await saveMonitoring(id,0,monitoringData(base));const snapshot=await rpc('returns_monitoring_snapshot',[A,'2026-11-26','2026-11-26']),entry=snapshot.monitoring.find(r=>r.id===id);assert.equal(entry.order_amount_cents,15000);assert.equal(entry.found_in_report,true);assert.equal(entry.revision,saved.revision);const stored=(await query('select data from delivery_return_monitoring where id=$1',[id]))[0].data;assert.equal(stored.order_amount_cents,undefined);});
test('valor zero é válido, pedido ausente ou mapa não informado ficam nulos mesmo com valor devolvido',async()=>{await as(editor);const day='2026-11-28',zero=randomUUID(),missing=randomUUID(),noMap=randomUUID();await publish('ORDERS',[{row_key:'monitor-zero',operation_date:day,customer_code:'monitor-zero',map_number:'1',order_amount_cents:0},{row_key:'monitor-unknown-map',operation_date:day,customer_code:'monitor-unknown-map',map_number:'2',order_amount_cents:99900}]);await publish('REPORT',[row({row_key:'monitor-only-report',operation_date:day,customer_code:'monitor-missing',map_number:'1',amount_cents:50000})]);await saveMonitoring(zero,0,monitoringData({operation_date:day,customer_code:'monitor-zero'}));await saveMonitoring(missing,0,monitoringData({operation_date:day,customer_code:'monitor-missing'}));await saveMonitoring(noMap,0,monitoringData({operation_date:day,customer_code:'monitor-unknown-map',map_number:''}));const data=await rpc('returns_monitoring_snapshot',[A,day,day]);assert.equal(data.monitoring.find(r=>r.id===zero).order_amount_cents,0);assert.equal(data.monitoring.find(r=>r.id===missing).order_amount_cents,null);assert.equal(data.monitoring.find(r=>r.id===missing).found_in_report,true);assert.equal(data.monitoring.find(r=>r.id===noMap).order_amount_cents,null);});
test('atualização da base muda o valor consultado sem alterar o apontamento ou sua revisão',async()=>{await as(editor);const id=randomUUID(),base={operation_date:'2026-11-29',customer_code:'monitor-live-value',map_number:'9'};await saveMonitoring(id,0,monitoringData(base));await publish('ORDERS',[{...base,row_key:'monitor-live',order_amount_cents:5000}]);let found=(await rpc('returns_monitoring_snapshot',[A,base.operation_date,base.operation_date])).monitoring.find(r=>r.id===id);assert.equal(found.order_amount_cents,5000);const revision=found.revision;await publish('ORDERS',[{...base,row_key:'monitor-live',order_amount_cents:7500}]);found=(await rpc('returns_monitoring_snapshot',[A,base.operation_date,base.operation_date])).monitoring.find(r=>r.id===id);assert.equal(found.order_amount_cents,7500);assert.equal(found.revision,revision);await as(viewer);assert.equal((await rpc('returns_monitoring_snapshot',[A,base.operation_date,base.operation_date])).monitoring.find(r=>r.id===id).order_amount_cents,7500);await assert.rejects(()=>rpc('returns_monitoring_snapshot',[B,base.operation_date,base.operation_date]),/FORBIDDEN/);await db.exec('reset role;set role anon');await assert.rejects(()=>rpc('returns_monitoring_snapshot',[A,base.operation_date,base.operation_date]),/permission denied/);await as();assert.equal((await query("select prosecdef from pg_proc where oid='public.returns_monitoring_snapshot(text,date,date)'::regprocedure"))[0].prosecdef,false);});
