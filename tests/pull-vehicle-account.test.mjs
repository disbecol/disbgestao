import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createPullVehicleFixture} from './helpers/pull-vehicle-fixture.mjs';
const fixture=createPullVehicleFixture();
const {db,A,B,ids,read,fn,sql,rpc,as,command,plan,clearTrips}=fixture;
let vehicle,otherVehicle;
const hasCode=code=>error=>String(error.detail||error.message).includes(code);
before(async()=>{await fixture.init();vehicle=fixture.vehicle;otherVehicle=fixture.otherVehicle;});

after(async()=>{if(process.env.DISB_PULL_VEHICLE_PREVIEW==='1'){
 await clearTrips();await db.exec('reset role;update public.pull_settings set checklist_enabled=false');const p=await plan();await as('vehicle');let trip=(await rpc('POST',`/plans/${p.id}/start`,command('START_TRIP'))).state;
 trip=(await rpc('POST',`/trips/${trip.id}/commands`,command('RECORD_STEP',{stageKey:trip.nextStep.key}))).state;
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
 assert.equal(state.operatorUserId,ids.vehicle);assert.equal(state.solo,false);assert.equal(state.driver2Id,ids.two);assert.equal(state.workflowVersion,4);assert.equal((await rpc('POST',`/plans/${p.id}/start`,start)).duplicate,true);
 assert.ok(state.steps.every(step=>step.executor===1&&!step.key.startsWith('DRIVER_SWAP_')));
 let sequence=0,occurrenceDone=false;
 while(state.nextStep){
  assert.equal(state.nextStep.responsibleUserId,ids.vehicle);
  if(state.pendingChecklist){const body=command('SUBMIT_CHECKLIST',{answers,odometerKm:101+sequence,checkpoint:state.pendingChecklist.checkpoint,occurredAt:new Date(Date.now()-170000+sequence++*1000).toISOString()});state=(await rpc('POST',`/trips/${tripId}/commands`,body)).state;continue;}
  assert.equal(state.nextStep.executor,1);assert.equal(state.nextStep.driverUserId,ids.one);
  if(sequence>=2&&!occurrenceDone){const id=randomUUID();state=(await rpc('POST',`/trips/${tripId}/commands`,command('START_OCCURRENCE',{occurrenceId:id,occurrenceType:'MEAL',occurredAt:new Date(Date.now()-170000+sequence++*1000).toISOString()}))).state;state=(await rpc('POST',`/trips/${tripId}/commands`,command('END_OCCURRENCE',{occurrenceId:id,occurredAt:new Date(Date.now()-170000+sequence++*1000).toISOString()}))).state;occurrenceDone=true;}
  state=(await rpc('POST',`/trips/${tripId}/commands`,command('RECORD_STEP',{stageKey:state.nextStep.key,occurredAt:new Date(Date.now()-170000+sequence++*1000).toISOString()}))).state;
 }
 assert.equal(state.status,'ARRIVED');assert.equal(state.events.length,8);assert.ok(state.events.every(event=>event.userId===ids.vehicle));assert.ok(occurrenceDone);assert.equal(state.checklists.length,1);assert.ok(state.checklists.every(run=>run.recordedById===ids.vehicle&&run.driverNo===1));assert.equal(state.driver1Id,ids.one);assert.equal(state.driver2Id,ids.two);
 await as('otherVehicle');await assert.rejects(rpc('GET',`/trips/${tripId}`),hasCode('FORBIDDEN'));assert.equal((await sql('select * from public.pull_trips where id=$1',[tripId])).length,0);
 await as('one');await assert.rejects(rpc('POST',`/trips/${tripId}/commands`,command('RECORD_STEP',{stageKey:'LOADING'})),hasCode('WRONG_OPERATOR'));
});

test('o fechamento semanal da placa exige somente o checklist de retorno, sem gates de troca',async()=>{
 await clearTrips();await db.exec("reset role;update public.pull_settings set checklist_enabled=true;update public.pull_trips set next_started_at=ended_at where status='ARRIVED'");
 const p=await plan(undefined,{weekPosition:'LAST'});await as('vehicle');let state=(await rpc('POST',`/plans/${p.id}/start`,command('START_TRIP'))).state;
 const answers=state.checklistQuestions.map(q=>({questionId:q.id,answer:'OK'}));
 assert.equal(state.checklists.length,0);assert.equal(state.checklistRequirements.length,1);assert.equal(state.checklistRequirements[0].afterAction,'ARRIVE_SUPPORT_RETURN');
 const requirements=await sql('select * from public.pull_checklist_requirements($1)',[state.id]);assert.equal(requirements.length,1);assert.equal(requirements[0].after_action,'ARRIVE_SUPPORT_RETURN');assert.equal(requirements[0].driver_no,1);
 await assert.rejects(rpc('POST',`/trips/${state.id}/commands`,command('RECORD_STEP',{stageKey:'DRIVER_SWAP_OUT'})),hasCode('STEP_OUT_OF_SEQUENCE'));
 while(state.nextStep.key!=='ARRIVE_UNIT')state=(await rpc('POST',`/trips/${state.id}/commands`,command('RECORD_STEP',{stageKey:state.nextStep.key}))).state;
 assert.equal(state.pendingChecklist.checkpoint,'D1_UNIT_LAST');
 await assert.rejects(rpc('POST',`/trips/${state.id}/commands`,command('RECORD_STEP',{stageKey:'ARRIVE_UNIT'})),hasCode('CHECKLIST_PENDING'));
 state=(await rpc('POST',`/trips/${state.id}/commands`,command('SUBMIT_CHECKLIST',{checkpoint:state.pendingChecklist.checkpoint,odometerKm:500,answers}))).state;
 const finish=command('RECORD_STEP',{stageKey:'ARRIVE_UNIT'});state=(await rpc('POST',`/trips/${state.id}/commands`,finish)).state;
 assert.equal(state.status,'ARRIVED');assert.equal(state.events.length,8);assert.equal(state.checklists.length,1);assert.equal((await rpc('POST',`/trips/${state.id}/commands`,finish)).duplicate,true);
 await assert.rejects(sql('select public.pull_app_freeze($1)',[state.id]),/permission denied/);
 await assert.rejects(sql('select public.pull_app_start($1,$2)',[p.id,JSON.stringify(command('START_TRIP'))]),/permission denied/);
});

test('aplicar a versão contínua preserva e conclui uma viagem de placa V3 já iniciada',async()=>{
 const legacy=createPullVehicleFixture({continuous:false});await legacy.init();
 try{
  const p=await legacy.plan();await legacy.as('vehicle');const questions=(await legacy.rpc('GET','/catalog')).questions,answers=questions.map(q=>({questionId:q.id,answer:'OK'}));
  let state=(await legacy.rpc('POST',`/plans/${p.id}/start`,legacy.command('START_TRIP',{answers,odometerKm:100}))).state;
  assert.equal(state.workflowVersion,3);assert.equal(state.steps.length,10);
  await legacy.db.exec('reset role');const before=(await legacy.sql('select * from public.pull_app_runtime where trip_id=$1',[state.id]))[0];
  await legacy.db.exec(await legacy.read('supabase/migrations/20261208193701_pull_vehicle_continuous_cycle.sql'));
  assert.deepEqual((await legacy.sql('select * from public.pull_app_runtime where trip_id=$1',[state.id]))[0],before);
  await legacy.as('vehicle');state=await legacy.rpc('GET','/trips/'+state.id);
  let sawD2=false;
  while(state.nextStep){
   if(state.nextStep.executor===2)sawD2=true;
   const payload=state.pendingChecklist?{kind:'SUBMIT_CHECKLIST',checkpoint:state.pendingChecklist.checkpoint,odometerKm:110,answers}:{kind:'RECORD_STEP',stageKey:state.nextStep.key};
   state=(await legacy.rpc('POST',`/trips/${state.id}/commands`,legacy.command(payload.kind,payload))).state;
  }
  assert.equal(state.status,'ARRIVED');assert.equal(state.workflowVersion,3);assert.equal(state.events.length,10);assert.ok(sawD2);assert.ok(state.checklists.some(row=>row.driverNo===2));assert.ok(state.events.every(row=>row.userId===legacy.ids.vehicle));
 }finally{await legacy.db.close();}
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

test('saída sem confirmação pode ser recuperada pelo recibo; saída antiga não gravada exige nova confirmação',async()=>{
 await clearTrips();await db.exec("reset role;update public.pull_settings set checklist_enabled=false;update public.pull_trips set next_started_at=ended_at where status='ARRIVED'");
 const p=await plan();await as('vehicle');const body=command('START_TRIP');
 const committed=await rpc('POST',`/plans/${p.id}/start`,body);
 const recovered=await rpc('GET',`/commands/${body.commandId}`);assert.equal(recovered.tripId,committed.tripId);assert.equal(recovered.state.events.length,1);
 assert.equal((await rpc('POST',`/plans/${p.id}/start`,body)).duplicate,true);
 await clearTrips();const next=await plan();await as('vehicle');const previous=(await rpc('GET','/trips',{}, {scope:'mine'})).length;
 await assert.rejects(rpc('POST',`/plans/${next.id}/start`,command('START_TRIP',{occurredAt:new Date(Date.now()-6*60000).toISOString()})),hasCode('START_REQUEST_EXPIRED'));
 assert.equal((await rpc('GET','/trips',{}, {scope:'mine'})).length,previous);
});
