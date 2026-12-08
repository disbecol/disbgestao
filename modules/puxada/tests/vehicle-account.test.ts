import {describe,it,expect} from 'vitest';
import {TripStore,MemoryPersistence,type Transport} from '../src/lib/offline';
import {planCanStart,tripParticipant,checklistOwner} from '../src/lib/ownership';
import type {TripSnapshot} from '../src/lib/core';

function fixture(continuous=false):TripSnapshot{
 const steps=['START_TRIP','ARRIVE_SUPPORT_OUT','DRIVER_SWAP_OUT','ARRIVE_FACTORY','LOADING','CONFERENCE','LEAVE_FACTORY','ARRIVE_SUPPORT_RETURN','DRIVER_SWAP_RETURN','ARRIVE_UNIT'].map((key,index)=>({key,label:key,order:(index+1)*10,executor:(continuous||index<2||index>7?1:2) as 1|2})).filter(step=>!continuous||!step.key.startsWith('DRIVER_SWAP_'));
 return {id:'trip',code:'PUX-TEST',unitId:'unit',unitName:'Matriz',type:'PULL',status:'IN_PROGRESS',plate:'ABC1D23',carrier:'Empresa',destination:'Fábrica',driver1Id:'driver-one',driver1Name:'Motorista Um',driver2Id:'driver-two',driver2Name:'Motorista Dois',solo:false,operatorUserId:'vehicle',operatorName:'ABC1D23',operationMode:'VEHICLE',revision:1,workflowVersion:continuous?4:3,steps,events:[{id:'start',stageKey:'START_TRIP',label:'Saída',order:10,userId:'vehicle',userName:'ABC1D23',occurredAt:'2026-11-30T10:00:00Z',location:null,locationStatus:'TimedOut'}],occurrences:[],checklists:[],attachments:[],invoices:[],routePoints:[],nextStep:{...steps[1],responsibleUserId:'vehicle',responsibleName:'ABC1D23'},pendingChecklist:null,checklistRequired:false,checklistApplies:false};
}
async function storeFor(state:TripSnapshot,persistence=new MemoryPersistence()){
 let online=true;
 const transport:Transport={load:async()=>structuredClone(state),send:async()=>{throw Error('Must remain offline');},receipt:async()=>{throw Error('Must remain offline');}};
 const store=new TripStore(persistence,transport,()=>online,()=>new Date('2026-11-30T11:00:00Z').getTime());
 await store.configure('vehicle');await store.load(state.id);online=false;return store;
}
describe('celular da carreta',()=>{
 it('conserva a versão 3 de uma dupla já iniciada, inclusive suas etapas antigas',async()=>{
  const state=fixture(),store=await storeFor(state);let d2=false;
  while(store.getSnapshot('trip')?.nextStep){const next=store.getSnapshot('trip')!.nextStep!;expect(next.responsibleUserId).toBe('vehicle');if(next.executor===2)d2=true;await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:next.key,location:null,locationStatus:'TimedOut'});}
  const result=store.getSnapshot('trip')!;expect(d2).toBe(true);expect(result.events).toHaveLength(10);expect(result.events.every(event=>event.userId==='vehicle')).toBe(true);expect(result.driver1Id).toBe('driver-one');expect(result.driver2Id).toBe('driver-two');expect(result.solo).toBe(false);expect(result.pendingCompletion).toBe(true);
  const pending=store.pending('trip');expect(pending).toHaveLength(9);expect(pending.at(-1)!.command.dependsOnCommandIds).toHaveLength(8);
 });
 it('conclui um novo ciclo contínuo offline, preservando os dois participantes sem troca de motorista',async()=>{
  const state=fixture(true),store=await storeFor(state);
  while(store.getSnapshot('trip')?.nextStep){const next=store.getSnapshot('trip')!.nextStep!;expect(next.responsibleUserId).toBe('vehicle');expect(next.executor).toBe(1);expect(next.key).not.toMatch(/^DRIVER_SWAP_/);await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:next.key,location:null,locationStatus:'Unavailable'});}
  const result=store.getSnapshot('trip')!;expect(result.workflowVersion).toBe(4);expect(result.events).toHaveLength(8);expect(result.events.map(event=>event.stageKey)).toContain('ARRIVE_SUPPORT_RETURN');expect(result.events.every(event=>event.userId==='vehicle')).toBe(true);expect(result.driver1Id).toBe('driver-one');expect(result.driver2Id).toBe('driver-two');expect(result.pendingCompletion).toBe(true);expect(store.pending('trip')).toHaveLength(7);
 });
 it('preenche o checklist de D2 pelo veículo e preserva o motorista avaliado e o autor',async()=>{
  const state=fixture();state.events.push({id:'support',stageKey:'ARRIVE_SUPPORT_OUT',label:'Apoio',order:20,userId:'vehicle',userName:'ABC1D23',occurredAt:'2026-11-30T10:05:00Z',location:null,locationStatus:'TimedOut'});state.nextStep={...state.steps[2],responsibleUserId:'vehicle'};state.checklistRequired=true;state.checklistApplies=true;state.checklistQuestions=[{id:'q',text:'Freios?',active:true}];state.checklistRequirements=[{checkpoint:'D2_START',driverNo:2,gateStage:'DRIVER_SWAP_OUT',afterAction:'ARRIVE_SUPPORT_OUT'}];
  const store=await storeFor(state);expect(checklistOwner(store.getSnapshot('trip')!)).toBe('vehicle');
  await store.enqueue('trip',{kind:'SUBMIT_CHECKLIST',checkpoint:'D2_START',odometerKm:100,answers:[{questionId:'q',answer:'OK'}]});
  const row=store.getSnapshot('trip')!.checklists[0];expect(row.userId).toBe('driver-two');expect(row.recordedById).toBe('vehicle');expect(store.getSnapshot('trip')!.pendingChecklist).toBe(null);
 });
 it('isola o cache e impede motoristas pessoais de operar uma viagem atribuída à carreta',async()=>{
  const state=fixture(),store=await storeFor(state);expect(tripParticipant(state,'driver-one')).toBe(false);expect(tripParticipant(state,'vehicle')).toBe(true);await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'ARRIVE_SUPPORT_OUT'});await store.configure('other-account');expect(store.getSnapshot('trip')).toBe(null);expect(store.listPending()).toHaveLength(0);await store.configure('vehicle');expect(store.listPending()).toHaveLength(1);
 });
 it('inicia somente pela conta da mesma placa, incluindo placas antigas e Mercosul',()=>{
  const user={id:'vehicle',username:'abc1d23',role:'VEHICLE'},plan={operationMode:'VEHICLE',operatorUserId:'vehicle',plate:'ABC-1D23',driver1Id:'driver-one'};expect(planCanStart(user,plan)).toBe(true);expect(planCanStart({...user,username:'XYZ2E34'},plan)).toBe(false);expect(planCanStart({...user,role:'DRIVER'},plan)).toBe(false);expect(planCanStart({...user,username:'owe0499'},{...plan,plate:'OWE0499'})).toBe(true);
 });
});
