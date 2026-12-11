import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {defaultWarehouseConfig} from '../modules/gestao/src/warehouse/templates.ts';
import {generateMonth} from '../modules/gestao/src/escala/engine.ts';
import {generateWarehouse} from '../modules/gestao/src/warehouse/engine.ts';
const db=new PGlite(),admin=randomUUID(),branch=randomUUID(),A='Férias fictícia A',B='Férias fictícia B';
const migration='supabase/migrations/20261209111546_vacation_personal_rest_and_admission.sql';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const q=async(sql,args=[])=>{try{return(await db.query(sql,args)).rows;}catch(e){throw Error(e.message+'; '+(e.where||''));}};
async function as(id=admin){await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
async function owner(sql,args=[]){await db.exec('reset role');try{return await q(sql,args);}finally{await as();}}
const rpc=async(name,args,casts=[])=>(await q(`select public.${name}(${args.map((_,i)=>'$'+(i+1)+(casts[i]||'')).join(',')}) value`,args))[0].value;
const state=(unit,month='2027-01-01')=>rpc('escala_state',[unit,month],['','::date']);
const command=(unit,action,payload,id=null,revision=0)=>rpc('escala_command',[unit,action,id,revision,JSON.stringify(payload),randomUUID()],['','','::uuid','','::jsonb','::uuid']);
const vacations=(unit,year=2027)=>rpc('escala_vacations_state',[unit,year]);
const vacation=(unit,action,payload={},id=null,revision=0,request=randomUUID())=>rpc('escala_vacations_command',[unit,2027,action,id,revision,JSON.stringify(payload),request],['','','','::uuid','','::jsonb','::uuid']);
const directory=(unit,payload,id=null,revision=0)=>rpc('staff_directory_save',[unit,id,revision,JSON.stringify(payload)],['','::uuid','','::jsonb']);
const profile=(unit,extra={})=>({name:'Pessoa fictícia',job:'Motorista de distribuição',area:'Entrega',active:true,units:[unit],notes:'',...extra});
const payload=(f,extra={})=>({staff_id:f.staff.id,starts_on:'2027-03-01',ends_on:'2027-03-14',status:'DRAFT',accrual_start:'2026-01-01',accrual_end:'2026-12-31',entitlement_days:30,sold_days:0,notice_date:'2026-11-01',split_agreed:true,notes:'Teste de férias',...extra});

before(async()=>{
 await db.exec(`create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon;
 create table profiles(id uuid primary key,name text,role text,active bool default true);grant select on profiles to authenticated;create table units(name text primary key,active bool default true);create table user_units(user_id uuid,unit_name text);create table permissions(code text primary key,module text,name text,description text,sort_order int,active bool);create table role_permissions(role text,permission_code text,primary key(role,permission_code));create table user_permissions(user_id uuid,permission_code text,allowed bool);create table module_settings(module_name text primary key,active bool default true,updated_at timestamptz default now());
 create schema storage;create table storage.buckets(id text primary key,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;grant select,insert,update,delete on storage.objects to authenticated,anon;
 create function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$select coalesce((select role='ADMIN' and active from profiles where id=auth.uid()),false)$$;`);
 await db.exec(read('supabase/18_v1_4_0_permissoes_avarias_vendas.sql').match(/create or replace function public\.has_permission\([\s\S]*?\$\$;/)[0]);await db.exec(read('supabase/26_v1_6_0_unidades_por_usuario.sql').match(/create or replace function public\.user_has_unit\([\s\S]*?\$\$;/)[0]);
 await q('insert into units values($1,true),($2,true)',[A,B]);await q("insert into profiles values($1,'Admin fictício','ADMIN',true),($2,'Outra unidade','ADMIN',true)",[admin,branch]);await q('insert into user_units values($1,$2),($3,$4)',[admin,A,branch,B]);
 for(const path of ['supabase/79_forms_module.sql','supabase/80_forms_evaluated_people.sql','supabase/81_forms_area_and_self_results.sql',
 'supabase/migrations/20261125121851_dto_history_roles_and_multi_area_forms.sql','supabase/migrations/20261125165526_escala_team_planning.sql','supabase/migrations/20261125180349_independent_staff_directory.sql','supabase/migrations/20261125191110_escala_directory_auto_staff.sql','supabase/migrations/20261125192341_staff_directory_archived_people.sql','supabase/migrations/20261125194359_escala_random_team_members.sql','supabase/migrations/20261125200715_escala_private_api_handlers.sql','supabase/migrations/20261125201924_escala_composition_preserve_drafts.sql','supabase/migrations/20261126111855_escala_qlp_helper_distribution.sql','supabase/migrations/20261126121627_escala_preserved_weekday_schedule.sql','supabase/migrations/20261126125919_escala_staff_only_planning.sql','supabase/migrations/20261126165054_escala_individual_weekly_rest.sql','supabase/migrations/20261126185256_escala_clt_5x2_policy.sql','supabase/migrations/20261126201132_escala_weekday_holiday_rest.sql','supabase/migrations/20261127145114_escala_daily_staffing_goals.sql','supabase/migrations/20261127182813_escala_warehouse_schedules.sql','supabase/migrations/20261204170902_escala_vacations_annual_capacity.sql','supabase/migrations/20261204195827_vacations_warehouse_capacity_and_auto_plan.sql','supabase/migrations/20261207131605_escala_weekday_rest_targets.sql','supabase/migrations/20261207175337_escala_consecutive_rest_and_closed_saturdays.sql'])await db.exec(read(path));
 try{await db.exec(read(migration));}catch(e){throw Error(e.message+'; '+(e.where||'')+'; '+e.position);}await as();
});after(()=>db.close());
async function fixture(label,extra={}){
 const unit='Férias '+label;await owner('insert into units values($1,true)',[unit]);await owner('insert into user_units values($1,$2)',[admin,unit]);await command(unit,'SETUP',{teams:2,trucks:1});
 const person=await directory(unit,profile(unit,{name:label,admission_date:'2025-01-01',...extra})),s=await state(unit);const staff=s.staff.find(p=>p.person_id===person.id);await command(unit,'RULES_SAVE',{collective_reference:'Regime fictício',reviewed_on:'2026-12-09'},s.rules.id,s.rules.revision);return{unit,person,staff};
}
async function days(f,list,area=f.person.area){
 await db.exec('reset role');try{for(const [date,mode]of list){const month=date.slice(0,7)+'-01';if(area==='Entrega'){
  const m=(await q("insert into escala_months(unit,month,planning_mode) values($1,$2::date,'INDIVIDUAL') on conflict(unit,month) do update set status='DRAFT' returning id",[f.unit,month]))[0];
  await q("insert into escala_days(unit,month_id,date,kind,required,people) values($1,$2,$3::date,'NORMAL',0,$4::jsonb) on conflict(unit,date) do update set people=excluded.people",[f.unit,m.id,date,JSON.stringify([{person:f.staff,fixed_team_id:null,mode,completed:false,weekly_rest:mode==='REST'}])]);
 }else{
  const d={date,kind:'NORMAL',locked:false,people:[{person:{id:f.person.id,name:f.person.name,job:f.person.job,role:'HELPER'},mode,shift_id:null,manual:false,completed:false}]};
  await q("insert into escala_warehouse_months(unit,month,days,config_snapshot) values($1,$2::date,jsonb_build_array($3::jsonb),'{}') on conflict(unit,month) do update set days=(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(escala_warehouse_months.days) x where x->>'date'<>$4)||jsonb_build_array($3::jsonb)",[f.unit,month,JSON.stringify(d),date]);
 }} }finally{await as();}
}
const rest=(f,date)=>(owner('select escala_private.vacation_rest_day($1,$2::uuid,$3::date) value',[f.unit,f.staff.id,date])).then(rows=>rows[0].value);
const check=(f,date,known=true)=>owner('select escala_private.vacation_start_check($1,$2::uuid,$3::date,$4)',[f.unit,f.staff.id,date,known]);

test('admissão opcional é lida, auditada, preservada por cliente antigo e limpa só com null explícito',async()=>{
 const f=await fixture('admissão');assert.equal(f.person.admission_date,'2025-01-01');assert.equal(f.staff.admission_date,'2025-01-01');assert.equal((await vacations(f.unit)).staff[0].admission_date,'2025-01-01');
 let p=await directory(f.unit,profile(f.unit,{name:f.person.name}),f.person.id,f.person.revision);assert.equal(p.admission_date,'2025-01-01');p=await directory(f.unit,profile(f.unit,{name:f.person.name,admission_date:null}),p.id,p.revision);assert.equal(p.admission_date,null);
 assert.equal((await rpc('staff_directory_state',[f.unit])).people[0].admission_date,null);
 const audit=(await owner('select before,after from staff_people_audit where person_id=$1 order by changed_at desc limit 1',[p.id]))[0];assert.equal(audit.before.admission_date,'2025-01-01');assert.equal(audit.after.admission_date,null);
 for(const admission_date of ['2027-02-30','0000-01-01','2026-1-01','2999-01-01',123])await assert.rejects(()=>directory(f.unit,profile(f.unit,{admission_date}),p.id,p.revision),/STAFF_ADMISSION_DATE_INVALID/);
 const inactive=await directory(f.unit,profile(f.unit,{active:false,admission_date:'2999-01-01'}),p.id,p.revision);assert.equal(inactive.admission_date,'2999-01-01');
});
test('repouso de domingo permite quinta e bloqueia sexta, sábado e o próprio domingo',async()=>{
 const f=await fixture('domingo');await days(f,[['2027-03-04','ROUTE'],['2027-03-05','ROUTE'],['2027-03-06','ROUTE']]);await check(f,'2027-03-04');for(const d of ['2027-03-05','2027-03-06','2027-03-07'])await assert.rejects(()=>check(f,d),/VACATION_START/);
});
test('repouso individual quinta permite segunda e bloqueia terça/quarta/quinta na Entrega e no Armazém',async()=>{
 for(const area of ['Entrega','Armazém']){const f=await fixture('quinta '+area,{area,job:area==='Entrega'?'Motorista de distribuição':'Ajudante de armazém'});await days(f,[['2027-03-01',area==='Entrega'?'ROUTE':'WORK'],['2027-03-02',area==='Entrega'?'ROUTE':'WORK'],['2027-03-03',area==='Entrega'?'ROUTE':'WORK'],['2027-03-04','REST']]);await check(f,'2027-03-01');for(const d of ['2027-03-02','2027-03-03','2027-03-04'])await assert.rejects(()=>check(f,d),/VACATION_START/);assert.equal((await rest(f,'2027-03-04')).source,area==='Entrega'?'DELIVERY_PLAN':'WAREHOUSE_PLAN');}
});
test('feriado bloqueia D0..D+2 inclusive operando; desconhecido mantém conferência pendente sem criar bloqueio circular',async()=>{
 const f=await fixture('feriado');await command(f.unit,'HOLIDAY_SAVE',{date:'2027-03-04',name:'Feriado fictício',kind:'MUNICIPAL',enabled:true,operates:true,previous_saturday:false,confirmed:true});for(const d of ['2027-03-02','2027-03-03','2027-03-04'])await assert.rejects(()=>check(f,d),/VACATION_START/);
 const draft=await vacation(f.unit,'SAVE',payload(f,{starts_on:'2027-04-05',ends_on:'2027-04-18'}));assert.ok(draft.warnings.some(w=>w.code==='VACATION_REST_CONTEXT_REQUIRED'));assert.equal(draft.status,'DRAFT');const confirmed=await vacation(f.unit,'CONFIRM',{},draft.id,draft.revision);assert.equal(confirmed.status,'CONFIRMED');assert.ok(confirmed.warnings.some(w=>w.code==='VACATION_REST_CONTEXT_REQUIRED'));await check(f,'2027-04-05',false);
});
test('admissão incompatível informa sem alterar RH; confirmação mantém exigências de aquisição e aviso',async()=>{
 const f=await fixture('aquisição',{admission_date:'2026-11-01'});await days(f,[['2027-03-01','ROUTE'],['2027-03-02','ROUTE'],['2027-03-03','ROUTE']]);let v=await vacation(f.unit,'SAVE',payload(f));assert.ok(v.warnings.some(w=>w.code==='VACATION_ADMISSION_NOT_ACCRUED'));assert.ok(v.warnings.some(w=>w.code==='VACATION_ACCRUAL_BEFORE_ADMISSION'));v=await vacation(f.unit,'CONFIRM',{},v.id,v.revision);assert.equal(v.status,'CONFIRMED');assert.equal(v.accrual_start,'2026-01-01');
 const other=await fixture('sem RH');const draft=await vacation(other.unit,'SAVE',payload(other,{accrual_start:null,accrual_end:null}));await assert.rejects(()=>vacation(other.unit,'CONFIRM',{},draft.id,draft.revision),/VACATION_ACCRUAL_REQUIRED/);
});
test('snapshot pré-férias mantém contexto após sorteio indisponível e reenvio é idempotente',async()=>{
 const f=await fixture('prova');await days(f,[['2027-03-01','ROUTE'],['2027-03-02','ROUTE'],['2027-03-03','ROUTE']]);let v=await vacation(f.unit,'SAVE',payload(f));assert.ok(v.start_context.slice(0,3).every(d=>d.mode==='WORK'));assert.equal(v.start_context.length,16);
 await days(f,[['2027-03-01','UNAVAILABLE'],['2027-03-02','UNAVAILABLE'],['2027-03-03','UNAVAILABLE']]);await check(f,'2027-03-01');const request=randomUUID(),rev=v.revision;v=await vacation(f.unit,'CONFIRM',{},v.id,rev,request);assert.equal(v.status,'CONFIRMED');assert.deepEqual(await vacation(f.unit,'CONFIRM',{},v.id,rev,request),v);await check(f,'2027-03-01');
 await days(f,[['2027-03-03','REST']]);await assert.rejects(()=>check(f,'2027-03-01'),/VACATION_START/);
});
test('editar início dentro do período antigo preserva prova anterior ao sorteio indisponível',async()=>{
 const f=await fixture('edição');const list=Array.from({length:22},(_,i)=>['2027-03-'+String(i+1).padStart(2,'0'),(i+1)%7===0?'REST':'ROUTE']);await days(f,list);let v=await vacation(f.unit,'SAVE',payload(f));await days(f,list.slice(0,14).map(([d])=>[d,'UNAVAILABLE']));
 v=await vacation(f.unit,'SAVE',payload(f,{starts_on:'2027-03-04',ends_on:'2027-03-17'}),v.id,v.revision);assert.ok(v.start_context.slice(0,3).every(d=>d.mode==='WORK'));v=await vacation(f.unit,'CONFIRM',{},v.id,v.revision);assert.equal(v.status,'CONFIRMED');assert.ok(!v.warnings.some(w=>w.code==='VACATION_REST_CONTEXT_REQUIRED'));
});
test('repousos reais na virada do ano e limites de contexto são retornados sem inventar rotativos',async()=>{
 const f=await fixture('fronteira');await days(f,[['2026-12-31','REST'],['2027-01-01','ROUTE'],['2027-01-02','ROUTE'],['2028-01-04','REST']]);const s=await vacations(f.unit);assert.deepEqual(s.rest_coverage,{from:'2026-12-01',to:'2028-01-31'});assert.equal(s.rest_context.find(d=>d.date==='2026-12-31').mode,'REST');assert.equal(s.rest_context.find(d=>d.date==='2028-01-04').mode,'REST');assert.equal(s.rest_context.find(d=>d.date==='2027-02-02').mode,'UNKNOWN');
});
test('leitura anual de 60 colaboradores usa lote e mantém paridade com o resolvedor individual',async t=>{
 const f=await fixture('leitura em lote');await owner("with people as(insert into staff_people(name,job,area,active) select 'Pessoa fictícia '||n,'Motorista de distribuição','Entrega',true from generate_series(1,59) n returning id) insert into staff_people_units(person_id,unit) select id,$1 from people",[f.unit]);
 await days(f,[['2027-03-01','ROUTE'],['2027-03-02','REST']]);const start=performance.now(),s=await vacations(f.unit),elapsed=performance.now()-start;assert.equal(s.staff.length,60);assert.equal(s.rest_context.length,60*427);assert.ok(elapsed<2000,`Leitura levou ${elapsed.toFixed(0)}ms`);t.diagnostic(`60 colaboradores × 427 dias: ${elapsed.toFixed(0)}ms`);
 for(const d of ['2027-03-01','2027-03-02','2027-03-07','2027-03-10'])assert.deepEqual(s.rest_context.find(x=>x.staff_id===f.staff.id&&x.date===d),await rest(f,d));
});
test('ciclo de conferentes/empilhadores mantém paridade e normaliza dados legados desconhecidos; ajudantes continuam sem repouso inventado',async()=>{
 for(const [job,role]of [['Empilhador','FORKLIFT'],['Conferente','CHECKER'],['Ajudante de armazém','HELPER']]){
  const f=await fixture('ciclo '+role,{area:'Armazém',job}),config=defaultWarehouseConfig([{id:f.person.id,name:f.person.name,job,role,active:true,status:'ACTIVE'}]);config.anchor_date='2027-03-01';config.planning_mode='CYCLE';
  config.people[f.person.id]={base_shift:config.shifts.find(s=>s.id===(role==='CHECKER'?'CHECK_AM':'NIGHT'))?.id||config.shifts[0].id,weeks:[[{mode:'WORK'},{mode:'REST'},{mode:'UNASSIGNED'},{},{mode:'WORK'},{mode:'REST'},{mode:'REST'}]]};
  await owner('insert into escala_warehouse_settings(unit,config) values($1,$2::jsonb) on conflict(unit) do update set config=excluded.config',[f.unit,JSON.stringify(config)]);
  const s=await vacations(f.unit);for(const date of ['2027-03-01','2027-03-02','2027-03-03','2027-03-04','2027-03-06','2027-03-07'])assert.deepEqual(s.rest_context.find(d=>d.date===date),await rest(f,date));assert.equal((await rest(f,'2027-03-03')).mode,'UNKNOWN');assert.equal((await rest(f,'2027-03-04')).mode,'UNKNOWN');assert.equal((await rest(f,'2027-03-02')).mode,role==='HELPER'?'UNKNOWN':'REST');
 }
});
test('DRAFT e CONFIRMED reservam pessoa nos dois módulos; CANCELLED libera sem ausência oficial em rascunho',async()=>{
 const delivery=await fixture('reserva Entrega'),warehouse=await fixture('reserva Armazém',{area:'Armazém',job:'Ajudante de armazém'});
 for(const f of [delivery,warehouse]){let v=await vacation(f.unit,'SAVE',payload(f));assert.equal((await state(f.unit)).staff[0].vacations[0].status,'DRAFT');const available=(await owner("select available from escala_private.individual_roster($1,'2027-03-02') where id=$2",[f.unit,f.staff.id]))[0];if(f===delivery)assert.equal(available.available,false);if(f===warehouse){const roster=(await owner('select escala_private.warehouse_people($1) value',[f.unit]))[0].value;assert.equal(roster[0].vacations[0].status,'DRAFT');assert.equal(roster[0].admission_date,'2025-01-01');}assert.equal((await owner('select count(*)::int n from escala_unavailable where unit=$1 and cancelled_at is null',[f.unit]))[0].n,0);v=await vacation(f.unit,'CANCEL',{},v.id,v.revision);assert.equal(v.status,'CANCELLED');assert.deepEqual((await state(f.unit)).staff[0].vacations,[]);}
});
test('férias planejadas bloqueiam WORK no Armazém e disponível individual sem inventar ausência confirmada',async()=>{
 const f=await fixture('validação Armazém',{area:'Armazém',job:'Ajudante de armazém'});await vacation(f.unit,'SAVE',payload(f));const config=defaultWarehouseConfig([{id:f.person.id,name:f.person.name,role:'HELPER',job:f.person.job,active:true,status:'ACTIVE'}]);config.anchor_date='2027-03-01';
 const plan={month:'2027-03-01',config_snapshot:config,days:[{date:'2027-03-02',people:[{person:{id:f.person.id,name:f.person.name,role:'HELPER'},mode:'WORK',shift_id:config.helper_shift}]}]};const issues=(await owner('select escala_private.warehouse_issues($1,$2::jsonb) value',[f.unit,JSON.stringify(plan)]))[0].value;assert.ok(issues.some(i=>i.code==='VACATION_UNAVAILABLE'));
});
test('sorteio e MONTH_SAVE preservam férias inclusive sábado fixo; tentativa de escalar é recusada nos dois módulos',async()=>{
 const f=await fixture('fixo férias'),s=await state(f.unit,'2027-03-01');await command(f.unit,'MEMBERSHIP_SAVE',{team_id:s.teams[0].id,staff_id:f.staff.id,starts_on:'2026-01-01'});await vacation(f.unit,'SAVE',payload(f));let next=await state(f.unit,'2027-03-01'),plan=generateMonth(next,'2027-03-01','vacation-integration').plan;assert.equal(plan.days.find(d=>d.date==='2027-03-06').people[0].mode,'UNAVAILABLE');let saved=await command(f.unit,'MONTH_SAVE',plan);assert.ok(!saved.issues.some(i=>/FIXED_TEAM_SCHEDULE|DOUBLE_REST|PERSON_WEEKLY_REST|CONSECUTIVE_REST/.test(i.code)));const tampered=structuredClone(saved);tampered.days.find(d=>d.date==='2027-03-03').people[0].mode='ROUTE';await assert.rejects(()=>command(f.unit,'MONTH_SAVE',tampered,saved.id,saved.revision),/ESCALA_PERSON_UNAVAILABLE/);
 const wh=await fixture('sorteio armazém',{area:'Armazém',job:'Ajudante de armazém'});await vacation(wh.unit,'SAVE',payload(wh));let ws=await rpc('escala_warehouse_state',[wh.unit,'2027-03-01'],['','::date']);const config=defaultWarehouseConfig(ws.staff);config.anchor_date='2027-03-01';const setting=await rpc('escala_warehouse_command',[wh.unit,'SETTINGS_SAVE',0,JSON.stringify({config}),randomUUID()],['','','','::jsonb','::uuid']);ws=await rpc('escala_warehouse_state',[wh.unit,'2027-03-01'],['','::date']);plan=generateWarehouse(ws,'2027-03-01','vacation-integration');assert.equal(plan.days.find(d=>d.date==='2027-03-03').people[0].mode,'UNAVAILABLE');saved=await rpc('escala_warehouse_command',[wh.unit,'MONTH_SAVE',0,JSON.stringify({...plan,config_revision:setting.revision}),randomUUID()],['','','','::jsonb','::uuid']);const bad=structuredClone(saved);bad.days.find(d=>d.date==='2027-03-03').people[0].mode='WORK';bad.days.find(d=>d.date==='2027-03-03').people[0].shift_id=config.helper_shift;await assert.rejects(()=>rpc('escala_warehouse_command',[wh.unit,'MONTH_SAVE',saved.revision,JSON.stringify({...bad,config_revision:setting.revision}),randomUUID()],['','','','::jsonb','::uuid']),/WH_UNAVAILABLE/);
});
test('REST manual em férias não consome limite legado nem gera falso conflito de duas folgas',async()=>{
 const f=await fixture('manual legado'),person=await directory(f.unit,profile(f.unit,{name:'Segunda pessoa fictícia'})),s=await state(f.unit),other={...f,person,staff:s.staff.find(p=>p.person_id===person.id)};await vacation(f.unit,'SAVE',payload(f));await vacation(f.unit,'SAVE',payload(other));
 await owner("insert into escala_months(unit,month,planning_mode) values($1,'2027-03-01','INDIVIDUAL') on conflict(unit,month) do nothing",[f.unit]);for(let n=1;n<=7;n++){const date='2027-03-0'+n,people=[f.staff,other.staff].map(p=>({person:p,mode:'REST',fixed_team_id:null,manual:true,weekly_rest:true}));await owner("insert into escala_days(unit,month_id,date,kind,required,people) select $1,id,$2::date,'NORMAL',0,$3::jsonb from escala_months where unit=$1 and month='2027-03-01' on conflict(unit,date) do update set people=excluded.people",[f.unit,date,JSON.stringify(people)]);}
 const issues=(await owner("select escala_private.individual_issues($1,'2027-03-01') value",[f.unit]))[0].value;assert.ok(!issues.some(i=>/REST_CAPACITY|DOUBLE_REST|PERSON_WEEKLY_REST|CONSECUTIVE_REST/.test(i.code)));
});
test('calendário posterior sinaliza folga que conflita com início cadastrado; contexto desconhecido continua aviso',async()=>{
 for(const area of ['Entrega','Armazém']){const f=await fixture('nova folga '+area,{area,job:area==='Entrega'?'Motorista de distribuição':'Ajudante de armazém'});await vacation(f.unit,'SAVE',payload(f));let issues=(await owner("select escala_private.vacation_calendar_issues($1,'2027-03-01',$2) value",[f.unit,area==='Entrega'?'entrega':'armazem']))[0].value;assert.ok(issues.some(i=>i.code==='VACATION_REST_CONTEXT_REQUIRED'&&i.severity==='WARN'));await days(f,[['2027-03-03','REST']]);issues=(await owner("select escala_private.vacation_calendar_issues($1,'2027-03-01',$2) value",[f.unit,area==='Entrega'?'entrega':'armazem']))[0].value;assert.ok(issues.some(i=>i.code==='VACATION_START'&&i.severity==='ERROR'));}
});
test('validação de prévia do Armazém sobrepõe o candidato sem depender de já estar gravado no banco',async()=>{
 const f=await fixture('prévia Armazém',{area:'Armazém',job:'Ajudante de armazém'});await days(f,[['2027-03-01','WORK'],['2027-03-02','WORK'],['2027-03-03','WORK']]);await vacation(f.unit,'SAVE',payload(f));const config=defaultWarehouseConfig([{id:f.person.id,name:f.person.name,job:f.person.job,role:'HELPER',active:true,status:'ACTIVE'}]);config.anchor_date='2027-03-01';
 const candidate={month:'2027-03-01',config_snapshot:config,days:[{date:'2027-03-03',people:[{person:{id:f.person.id,name:f.person.name,role:'HELPER'},mode:'REST',shift_id:null}]}]};
 const issues=(await owner('select escala_private.warehouse_issues($1,$2::jsonb) value',[f.unit,JSON.stringify(candidate)]))[0].value;assert.ok(issues.some(i=>i.code==='VACATION_START'));assert.equal((await rest(f,'2027-03-03')).mode,'WORK');
});
test('unidades, funções internas e endpoints de consulta continuam protegidos',async()=>{
 const f=await fixture('isolamento');await as(branch);await assert.rejects(()=>vacations(f.unit),/FORBIDDEN/);await assert.rejects(()=>vacation(f.unit,'SAVE',payload(f)),/FORBIDDEN/);await assert.rejects(()=>directory(f.unit,profile(f.unit)),/FORBIDDEN/);await assert.rejects(()=>q('select escala_private.vacation_rest_day($1,$2::uuid,\'2027-03-01\')',[f.unit,f.staff.id]),/permission denied/);await db.exec('reset role;set role anon');await assert.rejects(()=>vacations(f.unit),/permission denied/);await as();
 const permissions=await owner("select p.proname,has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='escala_private' and p.proname in('vacation_rest_day','vacation_start_context','vacation_start_check','vacation_warnings','has_planned_vacation','person_vacations','vacation_staff')");for(const p of permissions){assert.equal(p.anon,false);assert.equal(p.authenticated,false);}
});

test('transferidores reutilizam o cadastro e salvam folgas separadas sem mudar dezembro nem entrar no QLP',async()=>{
 const unit='Matriz Caicó';await owner('insert into units values($1,true)',[unit]);await owner('insert into user_units values($1,$2)',[admin,unit]);await command(unit,'SETUP',{teams:2,trucks:1});
 const people=[];for(const name of ['ALMICIO PABLO GOMES DE MEDEIROS','AFONSO VICTOR FREITAS DOS SANTOS'])people.push(await directory(unit,profile(unit,{name,job:'Motorista transferidor'})));
 await db.exec('reset role');await db.exec(read('supabase/migrations/20261210140746_escala_manual_fixed_team_exceptions.sql'));await db.exec(read('supabase/migrations/20261210142858_escala_intermitentes_manuais.sql'));
 await q("update escala_staff set deleted_at=now() where person_id=any($1::uuid[])",[people.map(p=>p.id)]);
 await q("insert into escala_months(unit,month,planning_mode,revision) values($1,'2026-12-01','INDIVIDUAL',77),($1,'2027-01-01','INDIVIDUAL',14)",[unit]);
 await q("insert into escala_days(unit,month_id,date,kind,required,people) select unit,id,case when month='2026-12-01' then '2026-12-14'::date else '2027-01-04'::date end,'NORMAL',9,'[]'::jsonb from escala_months where unit=$1",[unit]);
 const before=(await q("select md5(string_agg(d::text,'|' order by date)) hash from escala_days d where unit=$1",[unit]))[0].hash;
 await db.exec(read('supabase/migrations/20261211125019_escala_transferidores_manuais.sql'));await as();
 const manual=()=>rpc('escala_intermitente_state',[unit,'2027-01-01'],['','::date']);const saved=await manual();assert.deepEqual(saved.people.map(p=>p.name),['AFONSO','PABLO']);assert.deepEqual(saved.people.map(p=>p.id).sort(),people.map(p=>p.id).sort());assert.ok(saved.people.every(p=>p.kind==='TRANSFER'));
 const person=saved.people.find(p=>p.name==='PABLO'),write=(mode,revision=0)=>rpc('escala_intermitente_save',[unit,'2027-01-04',person.id,mode,revision],['','::date','::uuid','','']);
 const rest=await write('REST');assert.equal(rest.revision,1);assert.deepEqual(await write('REST'),rest);await assert.rejects(()=>write('ROUTE'),/ESCALA_VERSION_CONFLICT/);assert.equal((await write('ROUTE',1)).revision,2);
 const loaded=await manual();assert.equal(loaded.assignments.find(a=>a.person_id===person.id).mode,'ROUTE');assert.equal((await state(unit)).staff.filter(p=>/transferidor/i.test(p.job)&&!p.deleted_at).length,0);
 assert.equal((await owner("select md5(string_agg(d::text,'|' order by date)) hash from escala_days d where unit=$1",[unit]))[0].hash,before);assert.equal((await owner("select revision from escala_months where unit=$1 and month='2026-12-01'",[unit]))[0].revision,77);
 await as(branch);await assert.rejects(()=>manual(),/FORBIDDEN/);await assert.rejects(()=>write('REST',2),/FORBIDDEN/);await as();
 const config={mode:'REST',weekdays:{'1':{drivers:2}},dates:{},closed_saturdays:['2027-01-09']};assert.equal((await owner("select escala_private.rest_goal($1::jsonb,'2027-01-04','DRIVER') value",[JSON.stringify(config)]))[0].value,0);
});

test('Matriz: servidor aceita folga de fixos no feriado com operação e bloqueia trabalho até em ajuste manual; intermitente pode corrigir sábado fechado',async()=>{
 const unit='Matriz Caicó';await db.exec('reset role');await db.exec(read('supabase/migrations/20261211131827_matriz_fixed_teams_holiday_rest.sql'));await as();
 for(let i=0;i<6;i++)await directory(unit,profile(unit,{name:'Fixo feriado '+i,job:i<2?'Motorista de distribuição':'Ajudante de distribuição'}));
 let s=await state(unit,'2027-02-01');const drivers=s.staff.filter(p=>p.name.startsWith('Fixo feriado')&&p.job.startsWith('Motorista')),helpers=s.staff.filter(p=>p.name.startsWith('Fixo feriado')&&p.job.startsWith('Ajudante'));
 for(let i=0;i<2;i++)for(const person of [drivers[i],helpers[i*2],helpers[i*2+1]])await command(unit,'MEMBERSHIP_SAVE',{team_id:s.teams[i].id,staff_id:person.id,starts_on:'2027-01-01'});
 await owner("insert into escala_holidays(unit,date,name,kind,enabled,operates,confirmed,previous_saturday) values($1,'2027-02-10','Feriado operando','MUNICIPAL',true,true,true,true)",[unit]);
 s=await state(unit,'2027-02-01');await command(unit,'RULES_SAVE',{collective_reference:'Regime fictício',reviewed_on:'2026-12-11'},s.rules.id,s.rules.revision);s=await state(unit,'2027-02-01');
 const plan=generateMonth(s,'2027-02-01','fixed-holiday-db').plan,saved=await command(unit,'MONTH_SAVE',plan,null,0);assert.equal(saved.days.find(d=>d.date==='2027-02-10').people.filter(p=>p.fixed_team_id&&p.mode==='REST').length,6);
 const bad=structuredClone(saved),row=bad.days.find(d=>d.date==='2027-02-10').people[0];row.mode='ROUTE';row.manual=true;bad.manual=true;bad.reason='Ajuste manual fictício';await assert.rejects(()=>command(unit,'MONTH_SAVE',bad,saved.id,saved.revision),/ESCALA_FIXED_HOLIDAY_REST/);
 const closed={mode:'REST',weekdays:{},dates:{},closed_saturdays:['2027-01-09']};s=await state(unit,'2027-01-01');await command(unit,'RULES_SAVE',{daily_staffing:closed},s.rules.id,s.rules.revision);
 await owner("insert into escala_private.delivery_intermittents(unit,name,role,starts_on) values($1,'Intermitente fictício','DRIVER','2026-12-14')",[unit]);const p=(await rpc('escala_intermitente_state',[unit,'2027-01-01'],['','::date'])).people.find(p=>p.name==='Intermitente fictício');
 await owner("insert into escala_days(unit,month_id,date,kind,required,people) select unit,id,'2027-01-09','SATURDAY',0,'[]' from escala_months where unit=$1 and month='2027-01-01'",[unit]);await owner("insert into escala_private.delivery_intermittent_days(unit,person_id,date,mode,updated_by) values($1,$2,'2027-01-09','ROUTE',$3)",[unit,p.id,admin]);
 const args=[unit,'2027-01-09',p.id,'REST',1],casts=['','::date','::uuid','',''];assert.equal((await rpc('escala_intermitente_save',args,casts)).mode,'REST');args[3]='ROUTE';args[4]=2;await assert.rejects(()=>rpc('escala_intermitente_save',args,casts),/ESCALA_INTERMIT_CLOSED/);
});

test('Filial recebe a mesma regra: feriados dos fixos e janeiro sem operação nos cinco sábados, preservando dezembro',async()=>{
 const unit='Filial Pau dos Ferros';await db.exec('reset role');await db.exec(read('supabase/migrations/20261211133709_filial_fixed_teams_holiday_rest.sql'));await as();await owner('insert into units values($1,true)',[unit]);await owner('insert into user_units values($1,$2)',[admin,unit]);await command(unit,'SETUP',{teams:2,trucks:1});
 for(let i=0;i<6;i++)await directory(unit,profile(unit,{name:'Filial fixo '+i,job:i<2?'Motorista de distribuição':'Ajudante de distribuição'}));let s=await state(unit,'2027-02-01');const drivers=s.staff.filter(p=>p.job.startsWith('Motorista')),helpers=s.staff.filter(p=>p.job.startsWith('Ajudante'));
 for(let i=0;i<2;i++)for(const person of [drivers[i],helpers[i*2],helpers[i*2+1]])await command(unit,'MEMBERSHIP_SAVE',{team_id:s.teams[i].id,staff_id:person.id,starts_on:'2027-01-01'});
 await owner("insert into escala_holidays(unit,date,name,kind,enabled,operates,confirmed,previous_saturday) values($1,'2027-02-10','Feriado operando','MUNICIPAL',true,true,true,true),($1,'2027-01-01','Ano-Novo','NATIONAL',true,false,true,true)",[unit]);
 s=await state(unit,'2027-02-01');const feb=generateMonth(s,'2027-02-01','filial-holiday').plan,saved=await command(unit,'MONTH_SAVE',feb,null,0),holiday=saved.days.find(d=>d.date==='2027-02-10');assert.equal(holiday.people.filter(p=>p.mode==='REST').length,6);assert.equal((await owner("select escala_private.preserved_mode($1,$2::uuid,'2027-02-10') mode",[unit,s.teams[0].id]))[0].mode,'REST');
 const bad=structuredClone(saved);bad.days.find(d=>d.date===holiday.date).people[0].mode='ROUTE';bad.days.find(d=>d.date===holiday.date).people[0].manual=true;bad.manual=true;bad.reason='Tentativa manual fictícia';await assert.rejects(()=>command(unit,'MONTH_SAVE',bad,saved.id,saved.revision),/ESCALA_FIXED_HOLIDAY_REST/);
 await owner("insert into escala_months(unit,month,planning_mode,revision,notes) values($1,'2026-12-01','INDIVIDUAL',16,'Dezembro preservado')",[unit]);const before=(await owner("select md5(m::text) hash from escala_months m where unit=$1 and month='2026-12-01'",[unit]))[0].hash;
 s=await state(unit,'2027-01-01');const staffing={mode:'REST',weekdays:Object.fromEntries([1,2,3,4,5].map(d=>[d,{drivers:2,helpers:4}])),dates:{'2026-12-22':{drivers:3}},closed_saturdays:['2027-01-02','2027-01-09','2027-01-16','2027-01-23','2027-01-30']};await command(unit,'RULES_SAVE',{daily_staffing:staffing},s.rules.id,s.rules.revision);s=await state(unit,'2027-01-01');const jan=generateMonth(s,'2027-01-01','filial-january').plan,ready=await command(unit,'MONTH_SAVE',jan,null,0);
 for(const day of ready.days){const dow=new Date(day.date+'T12:00:00Z').getUTCDay();assert.ok(day.people.every(p=>p.mode===(day.date==='2027-01-01'||dow===0||dow===6?'REST':'ROUTE')));}
 assert.deepEqual((await state(unit,'2027-01-01')).rules.daily_staffing.dates,staffing.dates);assert.equal((await owner("select md5(m::text) hash from escala_months m where unit=$1 and month='2026-12-01'",[unit]))[0].hash,before);
});
