import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

const db=new PGlite(),admin=randomUUID(),branch=randomUUID(),A='Unidade sequência A',B='Unidade sequência B';
const migration='supabase/migrations/20261207175337_escala_consecutive_rest_and_closed_saturdays.sql';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const q=async(sql,args=[])=>{try{return(await db.query(sql,args)).rows;}catch(e){throw Error(e.message+'; '+(e.where||''));}};
async function as(id=admin){await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
async function owner(sql,args=[]){await db.exec('reset role');try{return await q(sql,args);}finally{await as();}}
const rpc=async(name,args,casts=[])=>(await q(`select public.${name}(${args.map((_,i)=>'$'+(i+1)+(casts[i]||'')).join(',')}) value`,args))[0].value;
const state=(unit,month)=>rpc('escala_state',[unit,month],['','::date']);
const command=(unit,action,payload,id=null,revision=0)=>rpc('escala_command',[unit,action,id,revision,JSON.stringify(payload),randomUUID()],['','','::uuid','','::jsonb','::uuid']);
const privateIssues=async(unit,month)=>(await owner('select escala_private.individual_issues($1,$2::date) value',[unit,month]))[0].value;
const sequenceIssues=async(unit,month)=>(await privateIssues(unit,month)).filter(i=>i.code==='CONSECUTIVE_REST');
let preserved;

before(async()=>{
 await db.exec(`create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated,anon;
 create table profiles(id uuid primary key,name text,role text,active bool default true);grant select on profiles to authenticated;create table units(name text primary key,active bool default true);create table user_units(user_id uuid,unit_name text);create table permissions(code text primary key,module text,name text,description text,sort_order int,active bool);create table role_permissions(role text,permission_code text,primary key(role,permission_code));create table user_permissions(user_id uuid,permission_code text,allowed bool);create table module_settings(module_name text primary key,active bool default true,updated_at timestamptz default now());
 create schema storage;create table storage.buckets(id text primary key,name text,public bool,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;grant select,insert,update,delete on storage.objects to authenticated,anon;
 create function public.is_admin() returns boolean language sql stable security definer set search_path=public as $$select coalesce((select role='ADMIN' and active from profiles where id=auth.uid()),false)$$;`);
 await db.exec(read('supabase/18_v1_4_0_permissoes_avarias_vendas.sql').match(/create or replace function public\.has_permission\([\s\S]*?\$\$;/)[0]);
 await db.exec(read('supabase/26_v1_6_0_unidades_por_usuario.sql').match(/create or replace function public\.user_has_unit\([\s\S]*?\$\$;/)[0]);
 await q('insert into units values($1,true),($2,true)',[A,B]);
 await q("insert into profiles values($1,'Admin fictício','ADMIN',true),($2,'Outra unidade','ADMIN',true)",[admin,branch]);
 await q('insert into user_units values($1,$2),($3,$4)',[admin,A,branch,B]);
 for(const path of [
  'supabase/79_forms_module.sql','supabase/80_forms_evaluated_people.sql','supabase/81_forms_area_and_self_results.sql',
  'supabase/migrations/20261125121851_dto_history_roles_and_multi_area_forms.sql',
  'supabase/migrations/20261125165526_escala_team_planning.sql','supabase/migrations/20261125180349_independent_staff_directory.sql',
  'supabase/migrations/20261125191110_escala_directory_auto_staff.sql','supabase/migrations/20261125192341_staff_directory_archived_people.sql',
  'supabase/migrations/20261125194359_escala_random_team_members.sql','supabase/migrations/20261125200715_escala_private_api_handlers.sql',
  'supabase/migrations/20261125201924_escala_composition_preserve_drafts.sql','supabase/migrations/20261126111855_escala_qlp_helper_distribution.sql',
  'supabase/migrations/20261126121627_escala_preserved_weekday_schedule.sql','supabase/migrations/20261126125919_escala_staff_only_planning.sql',
  'supabase/migrations/20261126165054_escala_individual_weekly_rest.sql','supabase/migrations/20261126185256_escala_clt_5x2_policy.sql',
  'supabase/migrations/20261126201132_escala_weekday_holiday_rest.sql','supabase/migrations/20261127145114_escala_daily_staffing_goals.sql',
  'supabase/migrations/20261207131605_escala_weekday_rest_targets.sql'
 ])await db.exec(read(path));
 await as();
 const s=await state(A,'2027-01-01');
 await command(A,'RULES_SAVE',{daily_staffing:{mode:'REST',weekdays:{'1':{drivers:2,helpers:4}},dates:{}},collective_reference:'Regime fictício',reviewed_on:'2026-12-07'},s.rules.id,s.rules.revision);
 await owner("insert into escala_months(unit,month,status,revision,planning_mode) values($1,'2026-12-01','LOCKED',7,'INDIVIDUAL')",[A]);
 await owner("insert into escala_days(unit,month_id,date,kind,required,locked,people) select $1,id,'2026-12-31','NORMAL',0,true,'[]' from escala_months where unit=$1 and month='2026-12-01'",[A]);
 preserved=await owner('select (select jsonb_agg(to_jsonb(r)) from escala_rules r) rules,(select jsonb_agg(to_jsonb(m)) from escala_months m) months,(select jsonb_agg(to_jsonb(d)) from escala_days d) days');
 await db.exec('reset role');await db.exec(read(migration));await as();
});
after(()=>db.close());
test('limites de quantidade se aplicam apenas a dias úteis, inclusive nas configurações legadas',async()=>{
 await db.exec('reset role');await db.exec(read('supabase/migrations/20261208110643_escala_weekday_limits_only.sql'));await as();
 const config={mode:'AVAILABLE',weekdays:{'1':{drivers:8,helpers:14},'6':{drivers:10,helpers:17}},dates:{'2027-02-06':{drivers:10,helpers:17}}};
 const rows=await owner("select escala_private.staffing_goal($1::jsonb,'2027-02-06','drivers') saturday_driver,escala_private.staffing_goal($1::jsonb,'2027-02-06','helpers') saturday_helper,escala_private.staffing_goal($1::jsonb,'2027-02-07','drivers') sunday,escala_private.staffing_goal($1::jsonb,'2027-02-08','drivers') monday",[JSON.stringify(config)]);
 assert.deepEqual(rows[0],{saturday_driver:null,saturday_helper:null,sunday:0,monday:8});
});

async function fixture(label){
 const unit='Sequência '+label;
 await owner('insert into units values($1,true)',[unit]);await owner('insert into user_units values($1,$2)',[admin,unit]);
 await command(unit,'SETUP',{teams:2,trucks:1});let s=await state(unit,'2027-01-01');
 await command(unit,'RULES_SAVE',{collective_reference:'Regime fictício',reviewed_on:'2026-12-07',daily_staffing:{weekdays:{},dates:{}}},s.rules.id,s.rules.revision);
 const people=[];
 for(const [name,job]of [['Motorista fixo','Motorista de distribuição'],['Motorista rotativo','Motorista de distribuição'],['Ajudante rotativo','Ajudante de distribuição']]){
  const p=(await owner('insert into escala_staff(unit,name,job) values($1,$2,$3) returning id,name,job,profile_id',[unit,name,job]))[0];people.push(p);
 }
 await command(unit,'MEMBERSHIP_SAVE',{team_id:s.teams[0].id,staff_id:people[0].id,starts_on:'2026-01-01'});
 return{unit,people,team:s.teams[0].id};
}
const assignment=(p,mode='REST',extra={})=>({person:p,fixed_team_id:null,mode,weekly_rest:mode==='REST',completed:false,manual:false,...extra});
function fullPlan(f,month){
 const length=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate();
 return{month,planning_mode:'INDIVIDUAL',seed:'rest-test',algorithm_version:'database-test',days:Array.from({length},(_,i)=>month.slice(0,8)+String(i+1).padStart(2,'0')).map(date=>{const dow=new Date(date+'T12:00Z').getUTCDay();return{date,kind:dow===0?'SUNDAY':dow===6?'SATURDAY':'NORMAL',required:0,notes:'',confirmed:true,locked:false,manual:false,duties:[],people:f.people.map(p=>assignment(p,dow===0||dow===6?'REST':'ROUTE',{fixed_team_id:p.id===f.people[0].id?f.team:null}))};})};
}
async function day(f,date,people,status='DRAFT',revision=1){
 const month=date.slice(0,7)+'-01';
 await owner('insert into escala_months(unit,month,status,revision,planning_mode) values($1,$2::date,$3,$4,\'INDIVIDUAL\') on conflict(unit,month) do update set status=excluded.status,revision=excluded.revision',[f.unit,month,status,revision]);
 await owner("insert into escala_days(unit,month_id,date,kind,required,people) select $1,id,$2::date,case extract(dow from $2::date) when 0 then 'SUNDAY' when 6 then 'SATURDAY' else 'NORMAL' end,0,$3::jsonb from escala_months where unit=$1 and month=$4::date on conflict(unit,date) do update set people=excluded.people",[f.unit,date,JSON.stringify(people),month]);
}
async function setConfig(unit,daily_staffing){const s=await state(unit,'2027-01-01');return command(unit,'RULES_SAVE',{daily_staffing},s.rules.id,s.rules.revision);}

test('migração preserva regras, calendários e bloqueios existentes',async()=>{
 const after=await owner('select (select jsonb_agg(to_jsonb(r)) from escala_rules r) rules,(select jsonb_agg(to_jsonb(m)) from escala_months m) months,(select jsonb_agg(to_jsonb(d)) from escala_days d) days');
 assert.deepEqual(after,preserved);
});

test('closed_saturdays valida datas, preserva modos REST/AVAILABLE e rejeita campos inválidos',async()=>{
 const closed=['2027-01-02'];
 for(const mode of ['REST','AVAILABLE',undefined]){
  const config={...(mode?{mode}:{}),weekdays:{'1':{drivers:2,helpers:4}},dates:{},closed_saturdays:closed};
  assert.deepEqual((await setConfig(A,config)).daily_staffing,config);
 }
 for(const closed_saturdays of [null,{},['2027-01-01'],['2027-02-30'],['2027-1-02'],[20270102],['2027-01-02','2027-01-02'],Array(3661).fill('2027-01-02')]){
  await assert.rejects(()=>setConfig(A,{weekdays:{},dates:{},closed_saturdays}),/escala_daily_staffing_valid/);
 }
 await assert.rejects(()=>setConfig(A,{weekdays:{},dates:{},closed_saturdays:[],unknown:true}),/escala_daily_staffing_valid/);
});

test('semana com sábado fechado suspende metas, mantém sábado/domingo como folgas e não apaga configuração',async()=>{
 const f=await fixture('metas'),config={mode:'REST',weekdays:{'1':{drivers:2,helpers:4}},dates:{'2026-12-29':{drivers:2}},closed_saturdays:['2027-01-02']};await setConfig(f.unit,config);
 const values=(await owner("select escala_private.rest_goal($1::jsonb,'2026-12-28','drivers') rest_closed_week,escala_private.rest_goal($1::jsonb,'2027-01-04','drivers') next_week,escala_private.staffing_goal($2::jsonb,'2026-12-28','drivers') available_closed_week,escala_private.staffing_goal($2::jsonb,'2027-01-02','drivers') saturday,escala_private.staffing_goal($2::jsonb,'2027-01-03','drivers') sunday",[JSON.stringify(config),JSON.stringify({...config,mode:'AVAILABLE'})]))[0];
 assert.deepEqual(values,{rest_closed_week:null,next_week:2,available_closed_week:null,saturday:0,sunday:0});
 for(let n=28;n<=31;n++)await day(f,`2026-12-${n}`,f.people.map(p=>assignment(p,'ROUTE',{fixed_team_id:p.id===f.people[0].id?f.team:null})));
 const issues=await privateIssues(f.unit,'2026-12-01');assert.ok(!issues.some(i=>/REST_TARGET|QLP_|REST_CAPACITY/.test(i.code)));
 const s=await state(f.unit,'2027-01-01');assert.deepEqual(s.rules.daily_staffing,config);
 await command(f.unit,'HOLIDAY_SAVE',{date:'2027-01-02',name:'Coincidência de feriado fictícia',kind:'MUNICIPAL',enabled:true,operates:false,previous_saturday:false,confirmed:true});
 const weekly=(await owner("select escala_private.is_weekly_rest($1,'2027-01-02',$2::jsonb) value",[f.unit,JSON.stringify(assignment(f.people[1],'REST',{weekly_rest:false}))]))[0].value;assert.equal(weekly,true);
});

test('detecta sábado/domingo/segunda entre semanas sem trocar ou remover a folga manual',async()=>{
 const f=await fixture('manual'),p=f.people[1];
 for(const date of ['2027-02-06','2027-02-07','2027-02-08'])await day(f,date,[assignment(p,'REST',{manual:date==='2027-02-08'})]);
 const issues=await sequenceIssues(f.unit,'2027-02-01');assert.equal(issues.length,1);assert.equal(issues[0].severity,'ERROR');assert.match(issues[0].message,/06\/02\/2027.*08\/02\/2027/);
 const s=await state(f.unit,'2027-02-01');assert.equal(s.plan.days.at(-1).people[0].manual,true);
});

test('detecta sequências na virada de mês e ano em ambas as consultas, inclusive quando o mês começa segunda',async()=>{
 const f=await fixture('limites'),p=f.people[1];
 for(const date of ['2027-02-27','2027-02-28','2027-03-01'])await day(f,date,[assignment(p)]);
 assert.equal((await sequenceIssues(f.unit,'2027-02-01')).length,1);assert.equal((await sequenceIssues(f.unit,'2027-03-01')).length,1);
 for(const date of ['2026-12-31','2027-01-01','2027-01-02'])await day(f,date,[assignment(p)]);
 assert.equal((await sequenceIssues(f.unit,'2026-12-01')).length,1);assert.equal((await sequenceIssues(f.unit,'2027-01-01')).length,1);
});

test('não acusa blocos obrigatórios; folga programada que prolonga Natal e fim de semana gera erro',async()=>{
 const f=await fixture('obrigatórios'),[fixed,rotating]=f.people;
 await command(f.unit,'HOLIDAY_SAVE',{date:'2026-12-25',name:'Natal fictício',kind:'MUNICIPAL',enabled:true,operates:false,previous_saturday:false,confirmed:true});
 for(const date of ['2026-12-25','2026-12-26','2026-12-27'])await day(f,date,[assignment(fixed,'REST',{fixed_team_id:f.team})]);
 assert.deepEqual(await sequenceIssues(f.unit,'2026-12-01'),[]);
 await setConfig(f.unit,{mode:'REST',weekdays:{},dates:{},closed_saturdays:['2027-01-02']});
 await command(f.unit,'HOLIDAY_SAVE',{date:'2027-01-01',name:'Ano novo fictício',kind:'MUNICIPAL',enabled:true,operates:false,previous_saturday:false,confirmed:true});
 for(const date of ['2027-01-01','2027-01-02','2027-01-03'])await day(f,date,[assignment(rotating)]);
 assert.deepEqual(await sequenceIssues(f.unit,'2027-01-01'),[]);
 await day(f,'2027-01-04',[assignment(rotating,'REST',{manual:true})]);
 const issues=await sequenceIssues(f.unit,'2027-01-01');assert.equal(issues.length,1);assert.match(issues[0].message,/4 dias/);
});

test('salvamento canoniza folga semanal em sábado fechado mesmo coincidindo com feriado e permite aprovar bloco obrigatório',async()=>{
 const f=await fixture('fechamento feriado');await setConfig(f.unit,{mode:'REST',weekdays:{},dates:{},closed_saturdays:['2027-01-02']});
 for(const [date,name]of [['2027-01-01','Ano novo fictício'],['2027-01-02','Feriado coincidente fictício']])await command(f.unit,'HOLIDAY_SAVE',{date,name,kind:'MUNICIPAL',enabled:true,operates:false,previous_saturday:false,confirmed:true});
 const plan=fullPlan(f,'2027-01-01');for(const d of plan.days.filter(d=>d.date==='2027-01-01'||d.date==='2027-01-02'))for(const p of d.people){p.mode='REST';p.weekly_rest=false;}
 const saved=await command(f.unit,'MONTH_SAVE',plan);assert.deepEqual(saved.issues,[]);assert.ok(saved.days.find(d=>d.date==='2027-01-02').people.every(p=>p.weekly_rest===true));assert.ok(saved.days.find(d=>d.date==='2027-01-01').people.every(p=>p.weekly_rest===false));assert.equal((await command(f.unit,'APPROVE',{month:plan.month},saved.id,saved.revision)).status,'APPROVED');
});

test('UNAVAILABLE interrompe a sequência e dias não contíguos não formam uma sequência',async()=>{
 const f=await fixture('indisponível'),p=f.people[1];
 for(const [date,mode]of [['2027-04-02','REST'],['2027-04-03','UNAVAILABLE'],['2027-04-04','REST'],['2027-04-06','REST']])await day(f,date,[assignment(p,mode)]);
 assert.deepEqual(await sequenceIssues(f.unit,'2027-04-01'),[]);
});

test('baseline de domingo, feriado e fechamento adjacentes funciona sem o próximo mês salvo e bloqueia aprovação',async()=>{
 const f=await fixture('baseline futuro');
 await command(f.unit,'HOLIDAY_SAVE',{date:'2027-08-02',name:'Feriado adjacente fictício',kind:'MUNICIPAL',enabled:true,operates:false,previous_saturday:false,confirmed:true});
 let saved=await command(f.unit,'MONTH_SAVE',fullPlan(f,'2027-07-01'));
 assert.equal((await state(f.unit,'2027-08-01')).plan,null);
 const issues=saved.issues.filter(i=>i.code==='CONSECUTIVE_REST');assert.equal(issues.length,2);assert.ok(issues.every(i=>/31\/07\/2027.*02\/08\/2027/.test(i.message)));await assert.rejects(()=>command(f.unit,'APPROVE',{month:'2027-07-01'},saved.id,saved.revision),/ESCALA_APPROVAL_CONFLICT/);
 // A saved unavailable/working status has priority over inferred closed days.
 await day(f,'2027-08-01',f.people.map(p=>assignment(p,'UNAVAILABLE')));
 assert.deepEqual(await sequenceIssues(f.unit,'2027-07-01'),[]);
 const previous=await fixture('baseline anterior');await setConfig(previous.unit,{weekdays:{},dates:{},closed_saturdays:['2027-02-27']});
 await day(previous,'2027-03-01',[assignment(previous.people[1],'REST',{manual:true,completed:true})]);
 const before=await sequenceIssues(previous.unit,'2027-03-01');assert.equal(before.length,1);assert.match(before[0].message,/27\/02\/2027.*01\/03\/2027/);assert.equal((await state(previous.unit,'2027-02-01')).plan,null);
});

test('baseline adjacente não inventa folga ordinária e respeita disponibilidade por pessoa',async()=>{
 const f=await fixture('baseline disponível'),p=f.people[1];
 await day(f,'2027-03-01',[assignment(p)]);assert.deepEqual(await sequenceIssues(f.unit,'2027-03-01'),[]);
 await setConfig(f.unit,{weekdays:{},dates:{},closed_saturdays:['2027-02-27']});
 await command(f.unit,'UNAVAILABLE_SAVE',{staff_id:p.id,starts_on:'2027-02-27',ends_on:'2027-02-28',reason:'Afastamento fictício na fronteira'});
 assert.deepEqual(await sequenceIssues(f.unit,'2027-03-01'),[]);
 // Sunday remains the common rest day for a known roster member. An actual
 // saved UNAVAILABLE row still has priority over this missing-day baseline.
 await day(f,'2027-02-27',[assignment(p)]);assert.equal((await sequenceIssues(f.unit,'2027-03-01')).length,1);
 await day(f,'2027-02-28',[assignment(p,'UNAVAILABLE')]);assert.deepEqual(await sequenceIssues(f.unit,'2027-03-01'),[]);
});

test('adjacent_days inclui rascunhos salvos anteriores/futuros, status e revisão, respeitando seis dias e unidade',async()=>{
 const f=await fixture('contexto'),p=f.people[1];
 for(const date of ['2026-12-25','2026-12-26','2026-12-31'])await day(f,date,[assignment(p)],'DRAFT',3);
 for(const date of ['2027-02-01','2027-02-06','2027-02-07'])await day(f,date,[assignment(p)],'DRAFT',8);
 await day(f,'2027-01-03',[assignment(p)]);
 let s=await state(f.unit,'2027-01-01');assert.deepEqual(s.adjacent_days.map(d=>d.date),['2026-12-26','2026-12-31','2027-02-01','2027-02-06']);
 assert.ok(s.adjacent_days.filter(d=>d.date<'2027-01-01').every(d=>d.status==='DRAFT'&&d.revision===3));assert.ok(s.adjacent_days.filter(d=>d.date>'2027-01-31').every(d=>d.status==='DRAFT'&&d.revision===8));
 await owner("update escala_months set status='LOCKED' where unit=$1 and month='2026-12-01'",[f.unit]);s=await state(f.unit,'2027-01-01');assert.ok(s.adjacent_days.filter(d=>d.date<'2027-01-01').every(d=>d.status==='LOCKED'));
 await as(branch);await assert.rejects(()=>state(f.unit,'2027-01-01'),/FORBIDDEN/);await as();
});

test('rascunho sinaliza trabalho em sábado fechado e aprovação recusa conflito de descanso consecutivo',async()=>{
 const f=await fixture('aprovação'),plan=fullPlan(f,'2027-02-01');
 let saved=await command(f.unit,'MONTH_SAVE',plan);assert.deepEqual(saved.issues,[]);
 const changed=structuredClone(saved);changed.days.find(d=>d.date==='2027-02-08').people.find(p=>p.person.id===f.people[1].id).mode='REST';changed.days.find(d=>d.date==='2027-02-08').people.find(p=>p.person.id===f.people[1].id).manual=true;
 saved=await command(f.unit,'MONTH_SAVE',changed,saved.id,saved.revision);assert.ok(saved.issues.some(i=>i.code==='CONSECUTIVE_REST'));await assert.rejects(()=>command(f.unit,'APPROVE',{month:plan.month},saved.id,saved.revision),/ESCALA_APPROVAL_CONFLICT/);
 await setConfig(f.unit,{weekdays:{},dates:{},closed_saturdays:['2027-02-13']});
 const working=structuredClone(saved);working.days.find(d=>d.date==='2027-02-13').people.find(p=>p.person.id===f.people[1].id).mode='ROUTE';
 saved=await command(f.unit,'MONTH_SAVE',working,saved.id,saved.revision);assert.ok(saved.issues.some(i=>i.code==='CLOSED_SATURDAY'&&i.date==='2027-02-13'));await assert.rejects(()=>command(f.unit,'APPROVE',{month:plan.month},saved.id,saved.revision),/ESCALA_APPROVAL_CONFLICT/);
});

test('novos helpers não são expostos; API mantém invoker e isolamento por unidade',async()=>{
 const permissions=await owner("select p.proname,has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='escala_private' and p.proname in('consecutive_rest_issues','operational_closed_date','closed_saturday','closed_saturday_week','individual_issues','individual_issues_before_rest_sequence','escala_state_before_rest_sequence')");
 for(const f of permissions){assert.equal(f.anon,false,f.proname);assert.equal(f.authenticated,false,f.proname);}
 const endpoints=await owner("select p.proname,p.prosecdef,has_function_privilege('anon',p.oid,'EXECUTE') anon from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in('escala_state','escala_command')");for(const f of endpoints){assert.equal(f.prosecdef,false);assert.equal(f.anon,false);}
 await as(branch);await assert.rejects(()=>state(A,'2027-01-01'),/FORBIDDEN/);await assert.rejects(()=>q("select escala_private.operational_closed_date($1,'2027-01-02')",[A]),/permission denied/);await db.exec('reset role;set role anon');await assert.rejects(()=>state(A,'2027-01-01'),/permission denied/);await as();
});
