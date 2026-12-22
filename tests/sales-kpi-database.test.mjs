import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite(), A='Matriz Caicó', B='Filial Pau dos Ferros', P='2027-01-01';
const a=randomUUID(), b=randomUUID(), c=randomUUID(), admin=randomUUID(), manager=randomUUID(), nonSales=randomUUID();
const q=async(s,p=[])=>(await db.query(s,p)).rows;
async function identity(id,role='authenticated'){
 await db.exec('reset role');
 await q("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);
 await db.exec('set role '+role);
}
const state=async(unit=A,profile=null,manage=false,period=P,frequency='MONTH')=>(await q('select public.sales_kpi_state($1,$2,$3,$4,$5) as data',[unit,period,profile,manage,frequency]))[0].data;
const command=(op,data,unit=A)=>q('select public.sales_kpi_command($1,$2,$3)',[unit,op,JSON.stringify(data)]);
const link=(id,unit=A)=>command('LINK',{profile_id:id},unit);
const metric=(name='Volume', format='NUMBER',direction='HIGHER',unit=A)=>command('CREATE_METRIC',{name,format,direction},unit);
let v,w,z;
const save=(person,definition,value,extra={},unit=A)=>command('SAVE_RESULT',{profile_id:person,metric_id:definition,period:P,target:'100',actual:value,revision:0,...extra},unit);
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
 for(const [id,name,role,units] of [[a,'RN A','VENDEDOR',[A,B]],[b,'RN B','VENDEDOR',[A]],[c,'RN C','VENDEDOR',[B]],[admin,'Admin','ADMIN',[A,B]],[manager,'Gestor','GERENTE_VENDAS',[A]],[nonSales,'Avulso','CONTROLADOR_ENTREGA',[A]]]){
   await q('insert into profiles(id,name,username,role) values($1,$2,$2,$3)',[id,name,role]);
   for(const unit of units)await q('insert into user_units values($1,$2)',[id,unit]);
 }
 const files=new URL('../supabase/migrations/',import.meta.url), migration=(await readdir(files)).find(x=>x.endsWith('_sales_indicator_panel.sql'));
 await db.exec(await readFile(new URL(migration,files),'utf8'));
 const bulk=(await readdir(files)).find(x=>x.endsWith('_sales_indicator_bulk.sql'));
 await db.exec(await readFile(new URL(bulk,files),'utf8'));
 const navigation=(await readdir(files)).find(x=>x.endsWith('_sales_kpi_spo_catalog.sql'));
 await db.exec(await readFile(new URL(navigation,files),'utf8'));
 const unlink=(await readdir(files)).find(x=>x.endsWith('_sales_kpi_unlink_rn.sql'));
 await db.exec(await readFile(new URL(unlink,files),'utf8'));
 const dailyGoal=(await readdir(files)).find(x=>x.endsWith('_sales_kpi_daily_target.sql'));
 await db.exec(await readFile(new URL(dailyGoal,files),'utf8'));
 const pc=(await readdir(files)).find(x=>x.endsWith('_sales_spo_pc.sql'));
 await db.exec(await readFile(new URL(pc,files),'utf8'));
 await db.exec(await readFile(new URL('20261222203000_sales_spo_metric_archive.sql',files),'utf8'));
 await q("insert into user_permissions values($1,'SALES_KPI_MANAGE',true)",[manager]);
 await identity(admin);
 await link(a);await link(b);await link(a,B);
 await metric();await metric('Devolução','PERCENT','LOWER');await metric('Volume','NUMBER','HIGHER',B);
 [w,v]=(await state(A,null,true)).metrics.map(m=>m.id);
 z=(await state(B,null,true)).metrics[0].id;
 await save(a,v,'81');await save(b,v,'93');await save(a,w,'4.25',{target:'3.50'});
 await save(a,z,'70',{},B);
 await save(a,v,'80',{period:'2026-12-01'});await save(a,v,'50',{period:'2026-07-01'});
});
after(()=>db.close());
test('RN vê apenas seus dados e nenhuma conta, mesmo enviando outro perfil',async()=>{
 await identity(a);
 const own=await state(A,b);
 assert.deepEqual(own.accounts,[]);
 assert.equal(own.linked,true);
 assert.deepEqual(own.results.filter(r=>r.metric_id===v).map(r=>r.actual),[80,81]);
 assert.equal((await state(B)).results[0].actual,70);
 await assert.rejects(()=>state(A,b,true),/FORBIDDEN/);
});
test('RN não lança dados; perfil sem vínculo, pessoa inativa e falta de permissão ficam separados',async()=>{
 await identity(b);
 assert.deepEqual((await state(A)).results.map(r=>r.actual),[93]);
 await assert.rejects(()=>state(B),/FORBIDDEN/);
 await assert.rejects(()=>save(b,v,'90'),/FORBIDDEN/);
 await assert.rejects(()=>q('select * from sales_kpi_private.results'),/permission denied/);
 await identity(c);
 assert.deepEqual(await state(B),{linked:false,accounts:[],metrics:[],results:[],daily_targets:[]});
 await identity(nonSales);await assert.rejects(()=>state(),/FORBIDDEN/);
 await identity(null,'anon');await assert.rejects(()=>state(),/permission denied/);
});
test('gestor habilitado gerencia só a sua unidade e não vincula login indisponível',async()=>{
 await identity(manager);
 const s=await state(A,a,true);
 assert.deepEqual(new Set(s.accounts.map(x=>x.id)),new Set([a,b,admin]));
 await assert.rejects(()=>state(B,a,true),/FORBIDDEN/);
 await assert.rejects(()=>link(c),/KPI_PROFILE_UNAVAILABLE/);
 await assert.rejects(()=>link(nonSales),/KPI_PROFILE_UNAVAILABLE/);
 await assert.rejects(()=>save(a,z,'66'),/KPI_INVALID_METRIC/);
 await assert.rejects(()=>metric('volume'),/duplicate key/);
});
test('correção tem revisão, trilha e validação; conflito não sobrescreve o original',async()=>{
 await identity(manager);
 await assert.rejects(()=>save(a,v,'85',{period:'2027-01-02'}),/KPI_INVALID/);
 await assert.rejects(()=>save(a,v,'NaN',{revision:1}),/KPI_INVALID/);
 await assert.rejects(()=>save(a,w,'4.255',{revision:1}),/KPI_INVALID/);
 await assert.rejects(()=>save(a,v,'85'),/KPI_REVISION_CONFLICT/);
 await save(a,v,'85',{revision:1});
 await assert.rejects(()=>save(a,v,'92',{revision:1}),/KPI_REVISION_CONFLICT/);
 await save(a,v,'85',{revision:2}); // Correção idêntica não duplica a trilha.
 const updated=(await state(A,a,true)).results.find(r=>r.metric_id===v&&r.period===P);
 assert.equal(updated.actual,85);assert.equal(updated.revision,2);
 await db.exec('reset role');
 const log=await q("select actor,change from sales_kpi_private.result_history where unit=$1 and profile_id=$2 and metric_id=$3 and period=$4 order by id",[A,a,v,P]);
 assert.equal(log.length,2);assert.equal(log[1].actor,manager);assert.equal(log[1].change.before.actual,81);assert.equal(log[1].change.after.actual,85);
});
const bulkCall=async(rows,apply=false,unit=A,frequency='MONTH')=>(await q('select public.sales_kpi_import_actuals($1,$2,$3,$4) as data',[unit,JSON.stringify(rows),apply,frequency]))[0].data;
const importRow=(person,id,value,period=P,revision)=>({profile_id:person,metric_id:id,period,actual:value,revision});
test('lote: prévia não grava, confirmação mantém a meta e cria realizado com zero sem meta',async()=>{
 await identity(manager);
 const requests=[importRow(a,w,'3.5'),importRow(b,w,'0')];
 const preview=await bulkCall(requests);
 assert.deepEqual([preview.new,preview.changed,preview.unchanged],[1,1,0]);
 const existing=preview.rows.find(r=>r.profile_id===a);
 assert.equal(existing.target,3.5);assert.equal(existing.before,4.25);
 assert.equal((await state(A,a,true)).results.find(r=>r.metric_id===w).actual,4.25);
 const apply=requests.map(entry=>({...entry,revision:preview.rows.find(r=>r.profile_id===entry.profile_id).revision}));
 assert.equal((await bulkCall(apply,true)).changed,1);
 await identity(b);
 const own=(await state()).results.find(r=>r.metric_id===w);
 assert.equal(own.actual,0);assert.equal(own.target,null);
 await assert.rejects(()=>bulkCall(requests),/FORBIDDEN/);
 await identity(manager);
 assert.equal((await state(A,a,true)).results.find(r=>r.metric_id===w).target,3.5);
 assert.equal((await bulkCall(requests)).unchanged,2);
 await db.exec('reset role');
 assert.equal((await q('select actor from sales_kpi_private.result_history where unit=$1 and profile_id=$2 and metric_id=$3',[A,b,w]))[0].actor,manager);
});
test('lote: duplicatas, outra unidade, perfil não vinculado, mudanças concorrentes e acesso anônimo',async()=>{
 await identity(manager);
 const row=importRow(a,v,'67','2027-02-01',0);
 await assert.rejects(()=>bulkCall([row,row],true),/KPI_INVALID_BATCH_DUPLICATE/);
 await assert.rejects(()=>bulkCall([row],true,B),/FORBIDDEN/);
 await assert.rejects(()=>bulkCall([importRow(c,v,'0')]),/KPI_PROFILE_UNAVAILABLE/);
 await assert.rejects(()=>bulkCall([importRow(a,z,'0')]),/KPI_INVALID_METRIC/);
 await assert.rejects(()=>bulkCall([importRow(a,w,'3.333')]),/KPI_INVALID_METRIC/);
 const ordered=[a,b].sort();
 const request=[importRow(ordered[0],v,20,'2027-03-01',0),importRow(ordered[1],v,21,'2027-03-01',0)];
 await bulkCall([request[1]],true); // Second row changed after preview.
 await assert.rejects(()=>bulkCall(request,true),/KPI_REVISION_CONFLICT/);
 assert.equal((await state(A,ordered[0],true,'2027-03-01')).results.some(r=>r.period==='2027-03-01'),false);
 await identity(null,'anon');
 await assert.rejects(()=>bulkCall([row]),/permission denied/);
});
test('diário: lançamento e lote preservam mensal no dia 1, leem sete dias e não revelam outro RN',async()=>{
 await identity(manager);
 await save(a,v,'11',{frequency:'DAY',period:P,target:'10'});
 const requests=[importRow(a,v,'12','2027-01-02'),importRow(a,v,'13','2027-01-03'),importRow(b,v,'99','2027-01-03')];
 const preview=await bulkCall(requests,false,A,'DAY');
 assert.equal(preview.new,3);
 await bulkCall(requests.map(r=>({...r,revision:0})),true,A,'DAY');
 await assert.rejects(()=>bulkCall(requests,false,A,'MONTH'),/KPI_INVALID_BATCH_VALUE/);
 await identity(a);
 assert.deepEqual((await state(A,b,false,'2027-01-03','DAY')).results.map(r=>r.actual),[11,12,13]);
 assert.deepEqual((await state(A,null,false,'2027-01-09','DAY')).results.map(r=>r.actual),[13]);
 assert.equal((await state(A,null,false,P)).results.find(r=>r.period===P&&r.metric_id===v).actual,85);
 assert.equal((await state(B,null,false,'2027-01-03','DAY')).results.length,0);
 await assert.rejects(()=>bulkCall(requests,false,A,'DAY'),/FORBIDDEN/);
});
test('catálogo do SPO aparece sem lançamento e é estável por frequência e unidade',async()=>{
 await identity(manager);await metric('Navegador');
 await identity(b);
 const daily=await state(A,a,false,'2027-01-17','DAY'), monthly=await state();
 assert.deepEqual(daily.metrics,monthly.metrics);
 assert.deepEqual(daily.metrics.map(m=>m.name),['Devolução','Navegador','Volume']);
 assert.deepEqual(daily.results,[]);
 assert.deepEqual(daily.accounts,[]);
 assert.deepEqual(monthly.results.filter(r=>r.period===P).map(r=>r.actual).sort((x,y)=>x-y),[0,93]);
 await identity(a);
 assert.deepEqual((await state(B,null,false,'2027-01-17','DAY')).metrics.map(m=>m.name),['Volume']);
 await identity(c);
 assert.deepEqual((await state(B,null,false,'2027-01-17','DAY')).metrics,[]);
});

test('desvincular só remove acesso nesta unidade; revincular recupera histórico e revisões',async()=>{
 await identity(b); await assert.rejects(()=>command('UNLINK',{profile_id:a}),/FORBIDDEN/);
 await identity(manager); await assert.rejects(()=>command('UNLINK',{profile_id:a},B),/FORBIDDEN/);
 const beforeMonth=await state(A,a,true);
 const beforeDay=await state(A,a,true,'2027-01-03','DAY');
 assert.ok(beforeMonth.results.length>0&&beforeDay.results.length>0);
 await command('UNLINK',{profile_id:a});
 assert.equal((await state(A,a,true)).accounts.find(p=>p.id===a).linked,false);
 await assert.rejects(()=>save(a,v,'99'),/KPI_PROFILE_UNAVAILABLE/);
 const rows=[{profile_id:a,metric_id:v,period:P,actual:99,revision:0}];
 for(const apply of [false,true])
   await assert.rejects(()=>q('select public.sales_kpi_import_actuals($1,$2,$3)',[A,JSON.stringify(rows),apply]),/KPI_PROFILE_UNAVAILABLE/);
 await identity(a);
 assert.deepEqual(await state(),{linked:false,accounts:[],metrics:[],results:[],daily_targets:[]});
 assert.equal((await state(B)).results[0].actual,70);
 await identity(manager); await link(a);
 assert.deepEqual(await state(A,a,true),beforeMonth);
 assert.deepEqual(await state(A,a,true,'2027-01-03','DAY'),beforeDay);
});

test('meta padrão por mês é independente do realizado, da meta mensal e do outro RN',async()=>{
 const payload={profile_id:a,metric_id:v,period:'2027-01-01',target:'77',revision:0};
 const fixed=(o={},unit=A)=>command('SET_DAILY_TARGET',{...payload,...o},unit);
 await identity(b); await assert.rejects(()=>fixed(),/FORBIDDEN/);
 await identity(manager); await assert.rejects(()=>fixed({},B),/FORBIDDEN/);
 await assert.rejects(()=>fixed({period:'2027-01-02'}),/KPI_INVALID/);
 const beforeMonth=await state(A,a,true);
 const beforeDay=await state(A,a,true,'2027-01-03','DAY');
 await fixed();
 await assert.rejects(()=>fixed({target:'78'}),/KPI_REVISION_CONFLICT/);
 assert.deepEqual(await state(A,a,true),beforeMonth);
 const current=await state(A,a,true,'2027-01-03','DAY');
 assert.deepEqual(current.results,beforeDay.results);
 assert.deepEqual(current.daily_targets,[{metric_id:v,month:'2027-01-01',target:77,revision:1}]);
 // No result row is created: the goal also appears at the end of the month.
 const last=await state(A,a,true,'2027-01-31','DAY');
 assert.deepEqual(last.results,[]);
 assert.equal(last.daily_targets[0].target,77);
 const batch=[{profile_id:a,metric_id:v,period:'2027-01-31',actual:0}];
 const preview=(await q('select public.sales_kpi_import_actuals($1,$2,false,$3) as value',[A,JSON.stringify(batch),'DAY']))[0].value;
 assert.equal(preview.rows[0].target,77);
 await q('select public.sales_kpi_import_actuals($1,$2,true,$3)',[A,JSON.stringify([{...batch[0],revision:0}]),'DAY']);
 const result=await state(A,a,true,'2027-01-31','DAY');
 assert.equal(result.results[0].target,null);
 assert.equal(result.results[0].actual,0);
 await identity(b);assert.deepEqual((await state(A,a,false,'2027-01-31','DAY')).daily_targets,[]);
 await identity(a);assert.deepEqual((await state(B,null,false,'2027-01-31','DAY')).daily_targets,[]);
 assert.deepEqual((await state(A,b,false,'2027-01-31','DAY')).daily_targets,result.daily_targets);
 await assert.rejects(()=>q('select * from sales_kpi_private.daily_targets'),/permission denied/);
 await identity(manager);
 await fixed({target:null,revision:1});
 assert.equal((await state(A,a,true,'2027-01-31','DAY')).daily_targets[0].revision,2);
 await identity(a);
 assert.deepEqual((await state(A,null,false,'2027-01-31','DAY')).daily_targets,[]);
});

test('upload e visão por cliente: unidade, RN, data, cobertura e revisão são isolados',async()=>{
 const day='2026-12-18', next='2026-12-19';
 const adminPC=(op,data={},unit=A)=>q('select public.sales_spo_pc_manage($1,$2,$3) as data',[unit,op,JSON.stringify(data)]).then(r=>r[0].data);
 const viewPC=(unit=A,date=day,scope='route',metric=v)=>q('select public.sales_spo_pc_view($1,$2,$3,$4) as data',[unit,metric,date,scope]).then(r=>r[0].data);
 await identity(a);await assert.rejects(()=>adminPC('CONFIG'),/FORBIDDEN/);
 await identity(manager);await assert.rejects(()=>adminPC('CONFIG',{},B),/FORBIDDEN/);
 await adminPC('METRIC',{metric_id:v});await adminPC('SECTOR',{sector:'130',profile_id:a});await adminPC('SECTOR',{sector:'131',profile_id:b});
 const rows=[
   {pdv:'1',sector:'130',name:'PDV A',days:[5],joined:false,adhered:true,executed:false},
   {pdv:'2',sector:'131',name:'PDV B',days:[5],joined:false,adhered:true,executed:false},
   {pdv:'3',sector:'130',name:'PDV C',days:[6],joined:true,adhered:true,executed:true},
 ];
 const detail={date:day,kind:'detail',coverage:3,rows};
 const tasks={date:day,kind:'tasks',coverage:10,rows:[
   {pdv:'1',sector:'130',reasons:['ttc','faixa']},{pdv:'2',sector:'131',reasons:['cardapio']},
   {pdv:'3',sector:'131',reasons:['ttc']}
 ]};
 const p=await adminPC('PREVIEW',detail);assert.deepEqual(p,{revision:0,previous:null,rows:3,mapped:3,coverage:3});
 await identity(a);assert.equal((await viewPC()).status,'no_detail');
 await identity(manager);await assert.rejects(()=>adminPC('APPLY',{...detail,revision:0,full:false}),/PC_CONFLICT/);
 await adminPC('APPLY',{...detail,revision:0,full:true});
 await assert.rejects(()=>adminPC('APPLY',{...detail,revision:0,full:true}),/PC_CONFLICT/);
 await adminPC('APPLY',{...tasks,revision:0,full:true});
 await identity(a);
 const actual=await viewPC();assert.equal(actual.tasks_date,day);
 assert.deepEqual(actual.rows.map(x=>x.pdv),['1']);assert.equal(actual.rows[0].status,'op');
 assert.deepEqual(actual.rows[0].reasons,['ttc','faixa']);
 assert.deepEqual((await viewPC(A,day,'book')).rows.map(x=>x.pdv),['1','3']);
 assert.equal((await viewPC(A,next)).tasks_date,null);
 assert.equal((await viewPC(A,day,'book',w)).status,'no_source');
 assert.equal((await viewPC(B)).status,'no_source');
 await identity(b);assert.deepEqual((await viewPC()).rows.map(x=>x.pdv),['2']);
 await assert.rejects(()=>q('select * from sales_kpi_private.pc_source'),/permission denied/);
 await identity(null,'anon');await assert.rejects(()=>viewPC(),/permission denied/);
 await identity(manager);await command('UNLINK',{profile_id:a});
 await identity(a);await assert.rejects(()=>viewPC(),/FORBIDDEN/);
 await identity(manager);await link(a);
});

test('revogação e inativação impedem novas leituras',async()=>{
 await db.exec('reset role');await q("insert into user_permissions values($1,'SALES_KPI_OWN',false)",[a]);
 await q('update profiles set active=false where id=$1',[b]);
 await identity(a);await assert.rejects(()=>state(),/FORBIDDEN/);
 await identity(b);await assert.rejects(()=>state(),/FORBIDDEN/);
 await identity(manager);const s=await state(A,a,true);
 assert.equal(s.results.length,0);assert.equal(s.accounts.some(p=>p.id===a||p.id===b),false);
});

test('arquivamento por unidade preserva histórico e vínculo global do RN',async()=>{
 await db.exec('reset role');await q("delete from user_permissions where user_id=$1 and permission_code='SALES_KPI_OWN'",[a]);
 await identity(admin);
 await metric('Cobertura','PERCENT','HIGHER');
 const coverage=(await state(A,null,true)).metrics.find(m=>m.name==='Cobertura').id;
 await link(a);
 await save(a,coverage,'72.5',{target:'80'});
 await identity(a);
 assert.ok((await state()).metrics.some(m=>m.id===coverage));
 await assert.rejects(()=>command('ARCHIVE_METRIC',{metric_id:coverage}),/FORBIDDEN/);
 await identity(admin);
 await assert.rejects(()=>command('ARCHIVE_METRIC',{metric_id:coverage},B),/KPI_INVALID_METRIC/);
 await command('ARCHIVE_METRIC',{metric_id:coverage});
 const adminData=await state(A,a,true);
 assert.ok(adminData.archived_metrics.some(m=>m.id===coverage));
 assert.ok(!adminData.metrics.some(m=>m.id===coverage));
 assert.ok(!adminData.results.some(r=>r.metric_id===coverage));
 await assert.rejects(()=>save(a,coverage,'88',{revision:1}),/KPI_INVALID_METRIC/);
 await assert.rejects(()=>command('SET_DAILY_TARGET',{metric_id:coverage,profile_id:a,period:P,target:72,revision:0}),/KPI_INVALID_METRIC/);
 await assert.rejects(()=>q('select public.sales_kpi_import_actuals($1,$2,$3,$4)',[A,JSON.stringify([{profile_id:a,metric_id:coverage,period:P,actual:75}]),false,'MONTH']),/KPI_INVALID_METRIC/);
 await identity(a);
 const own=await state();
 assert.equal(own.linked,true);
 assert.ok(!own.metrics.some(m=>m.id===coverage));
 assert.equal(own.archived_metrics,undefined);
 assert.ok((await state(B)).metrics.some(m=>m.id===z));
 await identity(admin);
 await command('RESTORE_METRIC',{metric_id:coverage});
 const restored=await state(A,a,true);
 assert.equal(restored.results.find(r=>r.metric_id===coverage).actual,72.5);
 assert.ok(!restored.archived_metrics.some(m=>m.id===coverage));
 await q('select public.sales_spo_pc_manage($1,$2,$3)',[A,'METRIC',JSON.stringify({metric_id:coverage})]);
 await assert.rejects(()=>command('ARCHIVE_METRIC',{metric_id:coverage}),/KPI_METRIC_HAS_SOURCE/);
});
