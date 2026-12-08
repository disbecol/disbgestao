import {afterEach,describe,expect,it,vi} from 'vitest';
import 'fake-indexeddb/auto';
import {forceCloseDatabase} from 'fake-indexeddb';
import {ApiError,api} from '../src/lib/api';
import {IndexedDbPersistence,TripStore,type Transport} from '../src/lib/offline';
import type {CommandReceipt,TripCommand,TripSnapshot} from '../src/lib/core';

const copy=<T>(value:T):T=>structuredClone(value);
const at='2026-12-08T10:00:00.000Z';
function state():TripSnapshot{
 const steps=['START_TRIP','ARRIVE_FACTORY','ARRIVE_UNIT'].map((key,index)=>({key,label:key,order:index+1,executor:1 as const}));
 return {id:'trip',code:'test',unitId:'unit',unitName:'Matriz',type:'PULL',status:'IN_PROGRESS',plate:'ABC1D23',carrier:'Test',destination:'Test',driver1Id:'d1',driver1Name:'One',driver2Id:'d2',driver2Name:'Two',solo:false,operationMode:'VEHICLE',operatorUserId:'plate',operatorName:'ABC1D23',revision:1,workflowVersion:2,steps,events:[],occurrences:[],checklists:[],attachments:[],invoices:[],routePoints:[],nextStep:{...steps[0],responsibleUserId:'plate'},pendingChecklist:null,checklistRequired:false};
}
function server(){
 let current=state();const receipts=new Map<string,CommandReceipt>(),calls:TripCommand[]=[];
 const transport:Transport={load:async()=>copy(current),receipt:async id=>{const receipt=receipts.get(id);if(!receipt)throw new ApiError('NOT_FOUND','not found',undefined,404);return copy(receipt);},send:async(_id,command)=>{
  calls.push(copy(command));if(receipts.has(command.commandId))return copy(receipts.get(command.commandId)!);
  const step=current.steps.find(row=>row.key===command.stageKey)!;current.events.push({id:command.commandId,stageKey:step.key,label:step.label,order:step.order,userId:'plate',userName:'ABC1D23',occurredAt:command.occurredAt,location:command.location,locationStatus:command.locationStatus});current.revision++;
  const next=current.steps.find(row=>!current.events.some(event=>event.stageKey===row.key));current.nextStep=next?{...next,responsibleUserId:'plate'}:null;
  const receipt={commandId:command.commandId,tripId:'trip',revision:current.revision,duplicate:false,state:copy(current)};receipts.set(command.commandId,receipt);return copy(receipt);
 }};return {transport,calls,receipts};
}
async function setup(){const remote=server(),name='integrity-'+crypto.randomUUID(),persistence=new IndexedDbPersistence(name),store=new TripStore(persistence,remote.transport,()=>true,()=>Date.parse(at));await store.configure('plate');await store.load('trip');return {remote,name,persistence,store};}
async function confirmedStart(remote:ReturnType<typeof server>){
 const command:TripCommand={kind:'RECORD_STEP',stageKey:'START_TRIP',commandId:crypto.randomUUID(),deviceId:'start',deviceSequence:1,occurredAt:at,dependsOnCommandIds:[],location:null,locationStatus:'Unavailable'};
 return remote.transport.send('trip',command);
}
async function until(predicate:()=>boolean){for(let n=0;n<100&&!predicate();n++)await new Promise(resolve=>setTimeout(resolve,0));expect(predicate()).toBe(true);}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

describe('integridade operacional em IndexedDB real',()=>{
 it('confirmação de início já recebida permite continuar offline sem GET adicional e sobrevive à reabertura',async()=>{
  const remote=server(),receipt=await confirmedStart(remote),name='start-receipt-'+crypto.randomUUID();let online=true;const load=vi.spyOn(remote.transport,'load'),store=new TripStore(new IndexedDbPersistence(name),remote.transport,()=>online);await store.configure('plate');
  await store.acceptStartReceipt(receipt,receipt.commandId);online=false;expect((await store.load('trip'))!.nextStep!.key).toBe('ARRIVE_FACTORY');expect(load).not.toHaveBeenCalled();
  const reopened=new TripStore(new IndexedDbPersistence(name),remote.transport,()=>false);await reopened.configure('plate');expect(reopened.listSnapshots()).toHaveLength(1);await reopened.enqueue('trip',{kind:'RECORD_STEP',stageKey:'ARRIVE_FACTORY'});expect(reopened.pending('trip')).toHaveLength(1);expect(reopened.getSnapshot('trip')!.nextStep!.key).toBe('ARRIVE_UNIT');expect(load).not.toHaveBeenCalled();
 });
 it.each(['wrong-command','wrong-trip','wrong-revision','missing-start','other-owner'])('início com recibo inconsistente não entra no cache: %s',async(fault)=>{
  const remote=server(),receipt=await confirmedStart(remote),expected=receipt.commandId,store=new TripStore(new IndexedDbPersistence('start-invalid-'+crypto.randomUUID()),remote.transport,()=>false);await store.configure('plate');
  if(fault==='wrong-command')receipt.commandId=crypto.randomUUID();if(fault==='wrong-trip')receipt.tripId='other';if(fault==='wrong-revision')receipt.revision++;if(fault==='missing-start')receipt.state.events=[];if(fault==='other-owner')receipt.state.operatorUserId='other';
  await expect(store.acceptStartReceipt(receipt,expected)).rejects.toMatchObject({code:'INVALID_RECEIPT'});expect(store.listSnapshots()).toEqual([]);
 });
 it('falha de quota ao salvar recibo de início não anuncia cache pronto e pode ser recuperada',async()=>{
  const remote=server(),receipt=await confirmedStart(remote),store=new TripStore(new IndexedDbPersistence('start-quota-'+crypto.randomUUID()),remote.transport,()=>false);await store.configure('plate');const put=IDBObjectStore.prototype.put;vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:Parameters<IDBObjectStore['put']>){if(this.name==='users')throw new DOMException('storage full','QuotaExceededError');return put.apply(this,args);});
  await expect(store.acceptStartReceipt(receipt,receipt.commandId)).rejects.toMatchObject({name:'QuotaExceededError'});expect(store.listSnapshots()).toEqual([]);vi.restoreAllMocks();await store.acceptStartReceipt(receipt,receipt.commandId);expect(store.listSnapshots()).toHaveLength(1);
 });
 it('recibo de início antigo e cópias externas não alteram snapshot mais novo nem fila posterior',async()=>{
  const remote=server(),receipt=await confirmedStart(remote),store=new TripStore(new IndexedDbPersistence('start-version-'+crypto.randomUUID()),remote.transport,()=>true);await store.configure('plate');await store.acceptStartReceipt(receipt,receipt.commandId);await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'ARRIVE_FACTORY'});await store.sync();await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'ARRIVE_UNIT'});
  await store.acceptStartReceipt(receipt,receipt.commandId);expect(store.getSnapshot('trip')!.revision).toBe(3);expect(store.pending('trip')).toHaveLength(1);expect(store.getSnapshot('trip')!.events).toHaveLength(3);const snapshots=store.listSnapshots();snapshots[0].events=[];receipt.state.events=[];expect(store.getSnapshot('trip')!.events).toHaveLength(3);
 });
 it('persiste o clique antes do GPS e impede envio até concluir a captura',async()=>{
  const {store,remote,persistence}=await setup();const entry=await store.beginLocationCommand('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'});
  expect((await persistence.read('plate'))!.queue[entry.commandId]).toMatchObject({preparingLocation:true,command:{occurredAt:at,location:null,locationStatus:'Unavailable'}});
  expect(store.getSnapshot('trip')!.events).toHaveLength(1);await store.sync();expect(remote.calls).toHaveLength(0);
  const fix={latitude:-6,longitude:-37,accuracy:15,capturedAt:at,source:'GPS' as const};await store.completeLocationCommand(entry.commandId,{location:fix,locationStatus:'Captured'});await store.sync();
  expect(remote.calls).toHaveLength(1);expect(remote.calls[0]).toMatchObject({commandId:entry.commandId,occurredAt:at,location:fix,locationStatus:'Captured'});expect(store.pending('trip')).toHaveLength(0);
 });
 it('reabrir durante a busca GPS recupera a etapa e sincroniza sem posição, com o mesmo UUID e horário',async()=>{
  const {store,remote,name}=await setup();const entry=await store.beginLocationCommand('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'});
  const restored=new TripStore(new IndexedDbPersistence(name),remote.transport,()=>true);await restored.configure('plate');expect(restored.getSnapshot('trip')!.events).toHaveLength(1);await restored.sync();
  expect(restored.pending('trip')).toHaveLength(0);expect(remote.calls[0]).toMatchObject({commandId:entry.commandId,deviceSequence:entry.command.deviceSequence,occurredAt:at,location:null,locationStatus:'Unavailable'});
  await store.completeLocationCommand(entry.commandId,{location:null,locationStatus:'TimedOut'});expect((await new IndexedDbPersistence(name).read('plate'))!.queue).toEqual({});
 });
 it('uma confirmação GPS tardia nunca altera um envelope cuja primeira tentativa já ocorreu',async()=>{
  const {store,remote,name}=await setup();const entry=await store.beginLocationCommand('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'});
  const restored=new TripStore(new IndexedDbPersistence(name),remote.transport,()=>true);await restored.configure('plate');const send=remote.transport.send;remote.transport.send=async(id,command)=>{await send(id,command);throw new ApiError('NETWORK','lost after commit');};await restored.sync();
  const original=JSON.stringify(restored.pending('trip')[0].command);await store.completeLocationCommand(entry.commandId,{location:{latitude:1,longitude:2,capturedAt:at,source:'GPS'},locationStatus:'Captured'});
  expect(JSON.stringify((await new IndexedDbPersistence(name).read('plate'))!.queue[entry.commandId].command)).toBe(original);await restored.retry(entry.commandId);expect(restored.pending('trip')).toHaveLength(0);expect(remote.calls).toHaveLength(1);
 });
 it('falha de quota na transação do clique não avança a tela nem envia a etapa',async()=>{
  const {store,remote}=await setup(),put=IDBObjectStore.prototype.put;vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:Parameters<IDBObjectStore['put']>){if(this.name==='users')throw new DOMException('storage full','QuotaExceededError');return put.apply(this,args);});
  await expect(store.beginLocationCommand('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'})).rejects.toMatchObject({name:'QuotaExceededError'});expect(store.getSnapshot('trip')!.events).toHaveLength(0);expect(store.listPending()).toEqual([]);expect(remote.calls).toHaveLength(0);
 });
 it('uma primeira abertura de IndexedDB que falha pode ser tentada novamente na mesma instância',async()=>{
  const remote=server(),store=new TripStore(new IndexedDbPersistence('retry-open-'+crypto.randomUUID()),remote.transport,()=>true);vi.spyOn(indexedDB,'open').mockImplementationOnce(()=>{throw new DOMException('temporary denial','SecurityError');});
  await expect(store.configure('plate')).rejects.toMatchObject({name:'SecurityError'});await store.configure('plate');await store.load('trip');await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'});expect(store.pending('trip')).toHaveLength(1);
 });
 it('fechamento inesperado de IndexedDB reconecta sem perder os comandos já salvos',async()=>{
  const {store,persistence}=await setup();const entry=await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'}),database=await (persistence as any).connection;forceCloseDatabase(database);await new Promise(resolve=>setTimeout(resolve,0));expect((await persistence.read('plate'))!.queue[entry.commandId].command.commandId).toBe(entry.commandId);await store.sync();expect(store.pending('trip')).toHaveLength(0);
 });
 it.each(['missing-revision','wrong-revision','missing-event','missing-array'])('não apaga comando quando o recibo está inconsistente: %s',async(fault)=>{
  const {store,remote}=await setup(),real=remote.transport.send;const entry=await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'});
  remote.transport.send=async(id,command)=>{const receipt=await real(id,command);if(fault==='missing-revision')delete (receipt.state as any).revision;if(fault==='wrong-revision')receipt.state.revision++;if(fault==='missing-event')receipt.state.events=[];if(fault==='missing-array')delete (receipt.state as any).events;return receipt;};await store.sync();
  expect(store.pending('trip')).toHaveLength(1);expect(store.pending('trip')[0]).toMatchObject({status:'PENDING',errorCode:'INVALID_RECEIPT'});expect(store.getSnapshot('trip')!.events).toHaveLength(1);await store.retry(entry.commandId);expect(store.pending('trip')).toHaveLength(0);expect(remote.calls).toHaveLength(1);
 });
 it('snapshot HTTP inválido e estado de erro inválido não contaminam o estado durável',async()=>{
  const {store,remote,persistence}=await setup();remote.transport.load=async()=>({...state(),revision:50,events:undefined} as unknown as TripSnapshot);await expect(store.load('trip')).rejects.toMatchObject({code:'INVALID_STATE'});expect((await persistence.read('plate'))!.snapshots.trip.revision).toBe(1);
  await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'});remote.transport.send=async()=>{throw new ApiError('CONFLICT','changed',{...state(),revision:50,events:null},409);};await store.sync();expect(store.pending('trip')[0].status).toBe('CONFLICT');expect(store.getSnapshot('trip')!.revision).toBe(1);
 });
 it('401 mantém o registro local até restaurar a sessão e não perde a etapa',async()=>{
  const {store,remote}=await setup(),send=remote.transport.send;const entry=await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'});remote.transport.send=async()=>{throw new ApiError('UNAUTHORIZED','session expired',undefined,401);};await store.sync();expect(store.pending('trip')[0].status).toBe('PENDING');remote.transport.send=send;await store.retry(entry.commandId);expect(store.pending('trip')).toHaveLength(0);expect(remote.calls).toHaveLength(1);
 });
 it('sair e entrar novamente não deixa uma sincronização antiga bloquear a nova sessão',async()=>{
  const {store,remote}=await setup(),send=remote.transport.send;let release!:()=>void;const stalled=new Promise<void>(resolve=>release=resolve);remote.transport.send=async(id,command)=>{const receipt=await send(id,command);await stalled;return receipt;};
  await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'START_TRIP'});const previous=store.sync();await until(()=>remote.calls.length===1);await store.configure(null);await store.configure('plate');await store.sync();expect(store.pending('trip')).toHaveLength(0);release();await previous;expect(remote.calls).toHaveLength(1);
 });
});
it('requisição previamente cancelada não inicia POST nem no fetch nem na ponte compartilhada',async()=>{
 const abort=new AbortController();abort.abort();const fetcher=vi.fn(),bridge=vi.fn();vi.stubGlobal('fetch',fetcher);await expect(api.post('/trips/trip/commands',{kind:'RECORD_STEP'},{signal:abort.signal})).rejects.toMatchObject({code:'CANCELLED'});expect(fetcher).not.toHaveBeenCalled();
 vi.stubGlobal('window',{parent:{DISB_PULL_APP:{request:bridge}}});await expect(api.post('/trips/trip/commands',{kind:'RECORD_STEP'},{signal:abort.signal})).rejects.toMatchObject({code:'CANCELLED'});expect(bridge).not.toHaveBeenCalled();
});
