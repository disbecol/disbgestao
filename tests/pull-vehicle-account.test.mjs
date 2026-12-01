import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite(),A='Matriz Caicó',B='Filial Pau dos Ferros';
const ids=Object.fromEntries(['admin','one','two','vehicle','otherVehicle','wrongUnit'].map(name=>[name,randomUUID()]));
const read=path=>fs.readFile(new URL('../'+path,import.meta.url),'utf8');
const fn=(source,name)=>source.match(new RegExp('create or replace function public\\.'+name+'\\([\\s\\S]*?\\$\\$;','i'))[0];
const sql=async(query,args=[])=>(await db.query(query,args)).rows;
const rpc=async(method,path,body={},query={})=>(await sql('select public.pull_app_request($1,$2,$3,$4) data',[method,path,JSON.stringify(query),JSON.stringify(body)]))[0].data;
async function as(who){await db.exec('reset role');await sql("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]||who]);await db.exec('set role authenticated');}
const command=(kind,extra={})=>({commandId:randomUUID(),deviceId:'carreta-cell',deviceSequence:1,kind,occurredAt:new Date(Date.now()-60000).toISOString(),dependsOnCommandIds:[],location:null,locationStatus:'TimedOut',...extra});
let vehicle,otherVehicle;
async function plan(plate=vehicle.id,extra={}){await as('admin');return rpc('POST','/plans',{type:'PULL',solo:false,unitId:A,vehicleId:plate,factoryId:'Fábrica exemplo',driver1Id:ids.one,driver2Id:ids.two,appointmentAt:new Date().toISOString(),weekPosition:'FIRST',...extra});}
async function clearTrips(){await db.exec("reset role;update public.pull_trips set status='CANCELLED' where status='IN_PROGRESS'");}
const hasCode=code=>error=>String(error.detail||error.message).includes(code);
before(async()=>{
 await db.exec(await read('tests/fixtures/pull-app-base.sql'));
 await db.exec("create table public.role_permissions(role text,permission_code text,primary key(role,permission_code)); create function storage.foldername(p text) returns text[] language sql immutable as $$select (string_to_array(p,'/'))[1:array_length(string_to_array(p,'/'),1)-1]$$;");
 await db.exec("insert into public.units(name) values('Matriz Caicó'),('Filial Pau dos Ferros');insert into public.pull_settings(singleton,checklist_enabled) values(true,true);insert into public.factories(name,active) values('Fábrica exemplo',true)");
 for(const [name,id]of Object.entries(ids)){
  await sql('insert into auth.users values($1)',[id]);
  const isVehicle=['vehicle','otherVehicle','wrongUnit'].includes(name),username=name==='vehicle'?'abc1d23':name==='otherVehicle'?'xyz2e34':name==='wrongUnit'?'ccc3f45':name;
  await sql('insert into public.profiles(id,username,name,role) values($1,$2,$3,$4)',[id,username,isVehicle?'Carreta '+username.toUpperCase():name,name==='admin'?'ADMIN':isVehicle?'CARRETA_PUXADA':'MOTORISTA_PUXADOR']);
  await sql('insert into public.user_units values($1,$2)',[id,name==='wrongUnit'?B:A]);if(name!=='admin')await sql('insert into public.test_permissions values($1,$2)',[id,'PULL_TRIP']);
 }
 vehicle=(await sql("insert into public.pull_vehicles(plate,carrier,active) values('ABC1D23','Transportadora',true) returning *"))[0];
 otherVehicle=(await sql("insert into public.pull_vehicles(plate,carrier,active) values('XYZ2E34','Transportadora',true) returning *"))[0];
 const stages=['START_TRIP','ARRIVE_SUPPORT_OUT','DRIVER_SWAP_OUT','ARRIVE_FACTORY','LOADING','CONFERENCE','LEAVE_FACTORY','ARRIVE_SUPPORT_RETURN','DRIVER_SWAP_RETURN','ARRIVE_UNIT'];
 for(const [i,code]of stages.entries())await sql("insert into public.pull_steps(name,step_type,sort_order,action_code,active,executor_driver,flow_type,skip_when_solo) values($1,'MAIN',$2,$1,true,$3,'PULL',$4)",[code,(i+1)*10,i<2||i>=8?1:2,[1,2,7,8].includes(i)]);
 for(const [i,code]of ['TRANSFER_START','TRANSFER_ARRIVE_BRANCH','TRANSFER_LEAVE_BRANCH','TRANSFER_ARRIVE_MATRIX'].entries())await sql("insert into public.pull_steps(name,step_type,sort_order,action_code,active,executor_driver,flow_type) values($1,'MAIN',$2,$1,true,1,'TRANSFER')",[code,(i+1)*10]);
 await db.exec("insert into public.pull_steps(name,step_type,sort_order,action_code,active,flow_type) values('Refeição','OCCURRENCE',1,'OCC_REFEICAO',true,'BOTH');insert into public.pull_checklist_questions(question,critical,active,sort_order) values('Freios estão OK?',true,true,1)");
 await db.exec(fn(await read('supabase/68_pull_checklist_sequence.sql'),'pull_checklist_requirements'));
 await db.exec(fn(await read('supabase/45_pull_plans_and_attachments.sql'),'save_pull_trip_plan'));
 await db.exec(fn(await read('supabase/77_pull_plan_week_optional_when_checklist_off.sql'),'save_pull_trip_plan'));
 await db.exec(await read('supabase/migrations/20261123171055_puxada_isolated_integration.sql'));
 await db.exec(await read('supabase/migrations/20261124112300_pull_tma_permission_access.sql'));
 await db.exec('create trigger guard_checklist before insert on public.pull_events for each row execute function public.guard_pull_checklist_step()');
 await db.exec(await read('supabase/migrations/20261130194339_pull_vehicle_phone_accounts.sql'));
 // Same row-level boundary as production; all test records remain in this local database.
 for(const table of ['pull_trips','pull_trip_plans','pull_events','pull_occurrences','pull_checklist_runs','pull_checklist_answers','pull_trip_attachments','pull_trip_invoices','pull_track_points','pull_trip_route_snapshots','pull_appointment_changes'])await db.exec('alter table public.'+table+' enable row level security;grant select on public.'+table+' to authenticated');
 await db.exec('grant usage on schema storage to authenticated;alter table storage.objects enable row level security;grant select,insert on storage.objects to authenticated');
});
after(async()=>{if(process.env.DISB_PULL_VEHICLE_PREVIEW==='1'){
 await clearTrips();await db.exec('reset role;update public.pull_settings set checklist_enabled=false');const p=await plan();await as('vehicle');let trip=(await rpc('POST',`/plans/${p.id}/start`,command('START_TRIP'))).state;
 while(trip.nextStep?.executor===1)trip=(await rpc('POST',`/trips/${trip.id}/commands`,command('RECORD_STEP',{stageKey:trip.nextStep.key}))).state;
 const session=await rpc('GET','/auth/session'),catalog=await rpc('GET','/catalog'),plans=await rpc('GET','/plans'),trips=await rpc('GET','/trips',{}, {scope:'mine'});
 await as('admin');const admin={session:await rpc('GET','/auth/session'),catalog:await rpc('GET','/catalog')};
 await fs.writeFile(new URL('../tmp/pull-vehicle-preview-state.json',import.meta.url),JSON.stringify({session,catalog,plans,trips,admin}));}await db.close();});

test('a conta da placa vê apenas a carreta e suas programações, sem virar motorista',async()=>{
 const first=await plan();await plan(otherVehicle.id);await as('vehicle');
 const session=await rpc('GET','/auth/session');assert.equal(session.user.role,'VEHICLE');
 const catalog=await rpc('GET','/catalog');assert.equal(catalog.vehicles.length,1);assert.equal(catalog.vehicles[0].plate,'ABC1D23');assert.ok(catalog.users.every(row=>row.role==='DRIVER'));
 const plans=await rpc('GET','/plans');assert.equal(plans.length,1);assert.equal(plans[0].id,first.id);assert.equal(plans[0].driver1Id,ids.one);assert.equal(plans[0].driver2Id,ids.two);assert.equal(plans[0].solo,false);assert.equal(plans[0].operatorUserId,ids.vehicle);
 await as('one');await assert.rejects(rpc('POST',`/plans/${first.id}/start`,command('START_TRIP')),hasCode('VEHICLE_ACCOUNT_REQUIRED'));
 assert.equal((await rpc('GET','/plans')).length,0);
 await as('otherVehicle');await assert.rejects(rpc('POST',`/plans/${first.id}/start`,command('START_TRIP')),hasCode('VEHICLE_ACCOUNT_REQUIRED'));
});

test('o mesmo celular conclui a dupla, seus checklists e ocorrências com autoria correta',async()=>{
 await clearTrips();const p=await plan();await as('vehicle');const questions=(await rpc('GET','/catalog')).questions;
 const answers=questions.map(q=>({questionId:q.id,answer:'OK',observation:''}));
 const start=command('START_TRIP',{answers,odometerKm:100,occurredAt:new Date(Date.now()-180000).toISOString()});
 let receipt=await rpc('POST',`/plans/${p.id}/start`,start),state=receipt.state;const tripId=state.id;assert.ok((await rpc('GET','/trips',{}, {scope:'mine'})).some(trip=>trip.id===tripId),'a viagem deve aparecer na operação da placa');
 assert.equal(state.operatorUserId,ids.vehicle);assert.equal(state.solo,false);assert.equal(state.driver2Id,ids.two);assert.equal((await rpc('POST',`/plans/${p.id}/start`,start)).duplicate,true);
 let sequence=0,sawD2=false,occurrenceDone=false;
 while(state.nextStep){
  assert.equal(state.nextStep.responsibleUserId,ids.vehicle);
  if(state.pendingChecklist){const body=command('SUBMIT_CHECKLIST',{answers,odometerKm:101+sequence,checkpoint:state.pendingChecklist.checkpoint,occurredAt:new Date(Date.now()-170000+sequence++*1000).toISOString()});state=(await rpc('POST',`/trips/${tripId}/commands`,body)).state;continue;}
  if(state.nextStep.executor===2){sawD2=true;assert.equal(state.nextStep.driverUserId,ids.two);}
  if(sawD2&&!occurrenceDone){const id=randomUUID();state=(await rpc('POST',`/trips/${tripId}/commands`,command('START_OCCURRENCE',{occurrenceId:id,occurrenceType:'MEAL',occurredAt:new Date(Date.now()-170000+sequence++*1000).toISOString()}))).state;state=(await rpc('POST',`/trips/${tripId}/commands`,command('END_OCCURRENCE',{occurrenceId:id,occurredAt:new Date(Date.now()-170000+sequence++*1000).toISOString()}))).state;occurrenceDone=true;}
  state=(await rpc('POST',`/trips/${tripId}/commands`,command('RECORD_STEP',{stageKey:state.nextStep.key,occurredAt:new Date(Date.now()-170000+sequence++*1000).toISOString()}))).state;
 }
 assert.equal(state.status,'ARRIVED');assert.equal(state.events.length,10);assert.ok(state.events.every(event=>event.userId===ids.vehicle));assert.ok(sawD2&&occurrenceDone);assert.ok(state.checklists.some(run=>run.driverNo===2&&run.userId===ids.two));assert.ok(state.checklists.every(run=>run.recordedById===ids.vehicle));assert.equal(state.driver1Id,ids.one);assert.equal(state.driver2Id,ids.two);
 await as('otherVehicle');await assert.rejects(rpc('GET',`/trips/${tripId}`),hasCode('FORBIDDEN'));assert.equal((await sql('select * from public.pull_trips where id=$1',[tripId])).length,0);
 await as('one');await assert.rejects(rpc('POST',`/trips/${tripId}/commands`,command('RECORD_STEP',{stageKey:'LOADING'})),hasCode('WRONG_OPERATOR'));
});

test('fotos, notas e GPS continuam autorizados só para a conta da carreta da viagem',async()=>{
 await clearTrips();await db.exec('reset role;update public.pull_settings set checklist_enabled=false');const p=await plan();await as('vehicle');const state=(await rpc('POST',`/plans/${p.id}/start`,command('START_TRIP'))).state;
 const id=randomUUID(),path=`${state.id}/${ids.vehicle}/${id}.jpg`;
 await sql("insert into storage.objects(bucket_id,name,metadata) values('puxada-anexos',$1,$2)",[path,JSON.stringify({size:100})]);
 const uploaded=await rpc('POST',`/trips/${state.id}/attachments`,{clientId:id,path,sha256:'a'.repeat(64),size:100});assert.equal(uploaded.saved,true);
 const invoice=randomUUID(),pdf=`${state.id}/${ids.vehicle}/${invoice}.pdf`;
 await sql("insert into storage.objects(bucket_id,name,metadata) values('puxada-notas',$1,$2)",[pdf,JSON.stringify({size:200})]);
 assert.equal((await rpc('POST',`/trips/${state.id}/invoices`,{clientId:invoice,path:pdf,sha256:'b'.repeat(64),size:200})).saved,true);
 await rpc('POST',`/trips/${state.id}/tracks`,{points:[{id:randomUUID(),latitude:-6.5,longitude:-37.1,capturedAt:new Date().toISOString(),source:'GPS',accuracy:5}]});
 await as('otherVehicle');await assert.rejects(sql("insert into storage.objects(bucket_id,name,metadata) values('puxada-anexos',$1,'{}')",[`${state.id}/${ids.otherVehicle}/${randomUUID()}.jpg`]),/row-level security/);
 await assert.rejects(rpc('POST',`/trips/${state.id}/tracks`,{points:[]}),hasCode('FORBIDDEN'));
 await as('vehicle');await assert.rejects(sql("insert into storage.objects(bucket_id,name,metadata) values('puxada-anexos',$1,'{}')",[`${state.id}/${ids.otherVehicle}/${randomUUID()}.jpg`]),/row-level security/);
 await assert.rejects(sql('select public.pull_app_vehicle_account($1,$2)',['ABC1D23',A]),/permission denied/);
 await as('one');assert.equal((await rpc('GET','/trips',{}, {scope:'mine'})).filter(trip=>trip.id===state.id).length,0);
 await db.exec('reset role');await sql('delete from public.user_units where user_id=$1',[ids.vehicle]);await as('vehicle');
 await assert.rejects(rpc('GET',`/trips/${state.id}`),/UNIDADE_SEM_ACESSO/);assert.equal((await sql('select * from public.pull_trips where id=$1',[state.id])).length,0);
 await db.exec('reset role');await sql('insert into public.user_units values($1,$2)',[ids.vehicle,A]);
});

test('a transição mantém o fluxo anterior nas placas que ainda não têm conta',async()=>{
 await clearTrips();await db.exec('reset role');const old=(await sql("insert into public.pull_vehicles(plate,carrier,active) values('OLD1A23','Legado',true) returning *"))[0];const p=await plan(old.id);assert.equal(p.operationMode,'DRIVERS');await as('one');const started=await rpc('POST',`/plans/${p.id}/start`,command('START_TRIP'));assert.equal(started.state.operatorUserId,null);assert.equal(started.state.driver2Id,ids.two);assert.equal(started.state.nextStep.responsibleUserId,ids.one);
});

test('a transferência também usa o celular da carreta sem mudar o motorista real',async()=>{await clearTrips();await db.exec('reset role;update public.pull_settings set checklist_enabled=false');const p=await plan(vehicle.id,{type:'TRANSFER',solo:true,driver2Id:null});await as('vehicle');let state=(await rpc('POST',`/plans/${p.id}/start`,command('START_TRIP'))).state;assert.ok((await rpc('GET','/trips',{}, {scope:'mine'})).some(t=>t.id===state.id));while(state.nextStep){assert.equal(state.nextStep.responsibleUserId,ids.vehicle);assert.equal(state.nextStep.driverUserId,ids.one);state=(await rpc('POST',`/trips/${state.id}/commands`,command('RECORD_STEP',{stageKey:state.nextStep.key}))).state;}assert.equal(state.status,'ARRIVED');assert.equal(state.events.length,4);assert.ok(state.events.every(event=>event.userId===ids.vehicle));});

test('o serviço de criação pode consultar placas sem receber permissões para alterá-las',async()=>{
 await db.exec('reset role;create role service_role bypassrls;set role service_role');
 await assert.rejects(sql("select plate,active from public.pull_vehicles where plate='ABC1D23'"),/permission denied/);
 await db.exec('reset role');await db.exec(await read('supabase/migrations/20261201123326_pull_vehicle_admin_read_permission.sql'));
 const [privileges]=await sql("select has_table_privilege('service_role','public.pull_vehicles','INSERT') can_insert,has_table_privilege('service_role','public.pull_vehicles','UPDATE') can_update,has_table_privilege('service_role','public.pull_vehicles','DELETE') can_delete");
 assert.deepEqual(privileges,{can_insert:false,can_update:false,can_delete:false});
 await db.exec('set role service_role');assert.equal((await sql("select plate,active from public.pull_vehicles where plate='ABC1D23'"))[0].active,true);
 await as('vehicle');
});
