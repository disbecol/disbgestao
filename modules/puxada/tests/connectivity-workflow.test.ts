import {beforeAll,afterAll,describe,it,expect} from 'vitest';
import 'fake-indexeddb/auto';
import {createPullVehicleFixture} from '../../../tests/helpers/pull-vehicle-fixture.mjs';
import {TripStore,IndexedDbPersistence,type Transport} from '../src/lib/offline';
import {ApiError} from '../src/lib/api';
import type {TripCommand,TripSnapshot,CommandReceipt,LocationStatus,CommandPayload} from '../src/lib/core';

const database=createPullVehicleFixture();
beforeAll(()=>database.init(),30000);afterAll(()=>database.db.close());
const modes=['online','offline','slow','drop-before-commit','drop-after-commit','alternating-signal'] as const;
type Mode=typeof modes[number];
const variants=[{name:'dupla contínua',type:'PULL',solo:false,stages:8},{name:'solo',type:'PULL',solo:true,stages:6},{name:'transferência',type:'TRANSFER',solo:true,stages:4}];
const locationStatuses:LocationStatus[]=['Captured','Denied','TimedOut','Unavailable'];
function postgresError(error:any){let detail;try{detail=JSON.parse(error.detail);}catch{/* Preserve unexpected SQL failures for diagnosis. */}return detail?.code?new ApiError(detail.code,detail.detail,detail.state,detail.status):error;}
async function rpc(method:string,path:string,body:unknown={}){try{return await database.rpc(method,path,body);}catch(error){throw postgresError(error);}}
class FaultNetwork {
 connected=true;clock=Date.now()-120000;calls:TripCommand[]=[];receipts=0;failures=0;private seen=new Set<string>();
 constructor(readonly mode:Mode){}
 transport:Transport={load:async id=>{if(!this.connected)throw new ApiError('NETWORK','Sem conexão');return rpc('GET','/trips/'+id);},receipt:async id=>{this.receipts++;if(!this.connected)throw new ApiError('NETWORK','Sem conexão');return rpc('GET','/commands/'+id);},send:async(id,command)=>{
  this.calls.push(structuredClone(command));if(!this.connected)throw new ApiError('NETWORK','Sem conexão');
  const first=!this.seen.has(command.commandId);this.seen.add(command.commandId);
  if(this.mode==='slow')await new Promise(resolve=>setTimeout(resolve,8));
  const loseBefore=first&&(this.mode==='drop-before-commit'||this.mode==='alternating-signal'&&command.deviceSequence%2===0);
  if(loseBefore){await Promise.resolve();this.connected=false;this.failures++;throw new ApiError('NETWORK','Conexão caiu antes da gravação');}
  const result=await rpc('POST','/trips/'+id+'/commands',command);
  if(first&&(this.mode==='drop-after-commit'||this.mode==='alternating-signal')){this.connected=false;this.failures++;throw new ApiError('NETWORK','Servidor gravou, mas a resposta foi perdida');}
  return result as CommandReceipt;
 }};
}

describe('viagem completa: IndexedDB real + comandos SQL da conta da placa',()=>{
 for(const variant of variants)for(const mode of modes)for(const gps of ['alternado','sem GPS'])it(`${variant.name}: ${mode}, ${gps}, reabertura e sincronização sem duplicar`,async()=>{
  await database.clearTrips();await database.db.exec("reset role;update public.pull_settings set checklist_enabled=true;update public.pull_trips set next_started_at=ended_at where status='ARRIVED'");
  const plan=await database.plan(undefined,{type:variant.type,solo:variant.solo});await database.as('vehicle');
  const questions=(await rpc('GET','/catalog')).questions,answers=questions.map((q:any)=>({questionId:q.id,answer:'OK',observation:''}));
  // Starting a plan still requires connectivity; the durable outbox below covers the active cycle.
  const network=new FaultNetwork(mode),initial=await rpc('POST',`/plans/${plan.id}/start`,database.command('START_TRIP',{answers,odometerKm:100,occurredAt:new Date(network.clock-1000).toISOString()}));
  const id=initial.tripId,name='pull-connectivity-'+crypto.randomUUID(),makeStore=()=>new TripStore(new IndexedDbPersistence(name),network.transport,()=>network.connected,()=>network.clock);
  let store=makeStore();await store.configure(database.ids.vehicle);await store.load(id);network.connected=mode!=='offline';
  const expected=new Map<string,TripCommand>();let ordinal=0,occurrenceDone=false,reopened=false;
  const save=async(payload:CommandPayload)=>{
   network.clock+=1000;const locationStatus=gps==='sem GPS'?'Unavailable':locationStatuses[ordinal%locationStatuses.length];ordinal++;
   const location=locationStatus==='Captured'?{latitude:-6.45,longitude:-37.1,accuracy:15,capturedAt:new Date(network.clock).toISOString(),source:'GPS' as const}:null;
   const entry=await store.enqueue(id,{...payload,location,locationStatus});expected.set(entry.commandId,entry.command);
   if(mode!=='offline')await store.sync();
   if(!reopened&&ordinal>=3){await store.configure(null);store=makeStore();await store.configure(database.ids.vehicle);reopened=true;}
  };
  for(let safety=0;safety<80;safety++){
   const state=store.getSnapshot(id)!;if(!state.nextStep)break;
   expect(state.nextStep.responsibleUserId).toBe(database.ids.vehicle);
   if(state.pendingChecklist){await save({kind:'SUBMIT_CHECKLIST',checkpoint:state.pendingChecklist.checkpoint,odometerKm:100+ordinal,answers});continue;}
   if(!occurrenceDone&&ordinal>=2){const start=await store.enqueue(id,{kind:'START_OCCURRENCE',occurrenceType:'MEAL',location:null,locationStatus:'Unavailable',occurredAt:new Date(network.clock).toISOString()});expected.set(start.commandId,start.command);const occurrenceId=start.command.occurrenceId!;await save({kind:'END_OCCURRENCE',occurrenceId});occurrenceDone=true;continue;}
   await save({kind:'RECORD_STEP',stageKey:state.nextStep.key});
  }
  expect(store.getSnapshot(id)!.nextStep).toBeNull();expect(reopened).toBe(true);
  if(mode==='offline'){expect(store.getSnapshot(id)!.pendingCompletion).toBe(true);expect(network.calls).toHaveLength(0);expect((await rpc('GET','/trips/'+id)).events).toHaveLength(1);}
  for(let attempts=0;store.pending(id).length&&attempts<100;attempts++){network.connected=true;network.clock+=60000;await store.sync();}
  const pending=store.pending(id);expect(pending.map(row=>({kind:row.kind,stage:row.command.stageKey,error:row.error}))).toEqual([]);
  await store.load(id);const final=store.getSnapshot(id)!;expect(final.status).toBe('ARRIVED');expect(final.events).toHaveLength(variant.stages);expect(new Set(final.events.map(event=>event.stageKey)).size).toBe(variant.stages);
  expect(final.operatorUserId).toBe(database.ids.vehicle);expect(final.workflowVersion).toBe(4);expect(final.events.every(event=>event.userId===database.ids.vehicle)).toBe(true);expect(final.driver1Id).toBe(database.ids.one);if(!variant.solo)expect(final.driver2Id).toBe(database.ids.two);
  expect(final.steps.every(step=>step.executor===1&&!step.key.startsWith('DRIVER_SWAP_'))).toBe(true);
  expect(final.checklists.length).toBeGreaterThan(0);expect(final.checklists.every((row:any)=>row.recordedById===database.ids.vehicle&&row.driverNo===1)).toBe(true);
  expect(final.occurrences).toHaveLength(1);expect(final.occurrences[0].status).toBe('CLOSED');
  for(const command of expected.values()){
   const saved=await rpc('GET','/commands/'+command.commandId);expect(saved.commandId).toBe(command.commandId);expect(saved.tripId).toBe(id);
   if(command.kind==='RECORD_STEP'){const event=final.events.find(event=>event.stageKey===command.stageKey)!;expect(new Date(event.occurredAt).toISOString()).toBe(command.occurredAt);expect(event.locationStatus).toBe(command.locationStatus);if(!command.location)expect(event.location).toBeNull();}
  }
  for(const sent of network.calls)expect(sent).toEqual(expected.get(sent.commandId));
  const durable=new TripStore(new IndexedDbPersistence(name),network.transport,()=>false);await durable.configure(database.ids.vehicle);expect(durable.getSnapshot(id)!.status).toBe('ARRIVED');expect(durable.listPending()).toEqual([]);
  if(mode.includes('drop')||mode==='alternating-signal'){expect(network.failures).toBeGreaterThan(0);expect(network.receipts).toBeGreaterThan(0);}
 },30000);
});
