import {afterEach,describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {createElement} from 'react';
import {escalaFixture} from './escala-fixture';
import {monthDates} from '../src/escala/engine';
import type {EscalaState,MonthPlan,PastDay} from '../src/escala/model';
import {closedStaffingDay,closedWeekSaturday,operationalClosed,restGoal,staffingGoal} from '../src/escala/staffing-policy';
import {StaffingSettings} from '../src/escala/staffing-settings';
import {createEscalaService,type EscalaAdapter} from '../src/escala/service';

afterEach(()=>vi.unstubAllGlobals());
const plan=(month:string,status:MonthPlan['status']='DRAFT',revision=2):MonthPlan=>({id:'plan-'+month,month,status,revision,seed:'saved-seed',algorithm_version:'saved-old-version',notes:'Snapshot salvo',approved_at:null,approved_by:null,planning_mode:'INDIVIDUAL',days:monthDates(month).map(date=>({date,kind:'NORMAL',required:9,notes:'',confirmed:true,locked:false,manual:false,duties:[],people:[{person:{id:'driver',name:'Motorista exemplo',job:'Motorista',profile_id:null},mode:'ROUTE',fixed_team_id:null}]}))});
function adapter(states:Record<string,EscalaState>,memory:Record<string,unknown>={}){
 const calls:Record<string,unknown>[]=[],writes:string[]=[],current={unit:'Matriz Caicó',user:{id:'user'}};
 vi.stubGlobal('localStorage',{getItem:(key:string)=>key in memory?JSON.stringify(memory[key]):null,setItem:(key:string)=>writes.push(key)});
 const api:EscalaAdapter={context:()=>({...current,units:[current.unit],profile:{name:'Gestor',role:'ADMIN'},client:{rpc:async(name:string,args:Record<string,unknown>)=>{calls.push({name,...args});return {data:states[String(args.p_month)]||{...escalaFixture(),plan:null},error:null};}}}),hasPermission:()=>true,toast:()=>{},openView:()=>{},download:()=>{}};
 return {api,calls,writes,current};
}

describe('sábado sem operação usa as folgas normais e mantém o cadastro de feriados',()=>{
 it('suspende as metas de segunda a sexta somente na semana do sábado fechado, inclusive na virada de ano',()=>{
  const state=escalaFixture();state.rules.daily_staffing={mode:'REST',weekdays:{'1':{drivers:2,helpers:4}},dates:{'2026-12-29':{drivers:3}},closed_saturdays:['2027-01-02']};
  expect(operationalClosed(state.rules,'2027-01-02')).toBe(true);expect(operationalClosed(state.rules,'2026-12-26')).toBe(false);
  expect(closedWeekSaturday(state.rules,'2026-12-28')).toBe(true);expect(closedWeekSaturday(state.rules,'2027-01-03')).toBe(true);expect(closedWeekSaturday(state.rules,'2027-01-04')).toBe(false);
  expect(restGoal(state.rules,'2026-12-28','DRIVER')).toBeNull();expect(restGoal(state.rules,'2026-12-29','DRIVER')).toBeNull();expect(restGoal(state.rules,'2027-01-04','HELPER')).toBe(4);
  expect(staffingGoal(state.rules,'2027-01-02','DRIVER')).toBe(0);expect(closedStaffingDay(state,'2027-01-02')).toBe(true);expect(closedStaffingDay(state,'2026-12-26')).toBe(false);
  state.rules.daily_staffing.mode='AVAILABLE';expect(staffingGoal(state.rules,'2026-12-28','DRIVER')).toBeNull();expect(staffingGoal(state.rules,'2027-01-04','DRIVER')).toBe(2);
 });
 it('respeita feriados habilitados e operação sem converter o sábado fechado em feriado',()=>{
  const state=escalaFixture();state.rules.daily_staffing={weekdays:{},dates:{},closed_saturdays:['2027-01-02']};state.holidays=[{id:'holiday',date:'2027-01-01',name:'Confraternização',kind:'NATIONAL',source_url:'',automatic:false,enabled:true,operates:false,previous_saturday:true,confirmed:true,revision:1}];
  expect(closedStaffingDay(state,'2027-01-01')).toBe(true);state.holidays[0].operates=true;expect(closedStaffingDay(state,'2027-01-01')).toBe(false);state.holidays[0].operates=false;state.holidays[0].enabled=false;expect(closedStaffingDay(state,'2027-01-01')).toBe(false);expect(state.holidays).toHaveLength(1);expect(state.holidays[0].date).toBe('2027-01-01');
 });
 it('mostra o sábado cadastrado ao editar metas antigas de disponibilidade sem perder a data',()=>{
  const state=escalaFixture();state.rules.daily_staffing={weekdays:{'1':{drivers:8}},dates:{},closed_saturdays:['2027-01-02']};const html=renderToStaticMarkup(createElement(StaffingSettings,{data:state,busy:false,onSave:()=>{}}));
  expect(html).toContain('Sábados sem operação');expect(html).toContain('02/01/2027');expect(html).toContain('Remover sábado sem operação de 2027-01-02');expect(html).toContain('Adicionar sábado');
 });
});

describe('contexto adjacente é um snapshot da mesma unidade, sem geração implícita',()=>{
 it('inclui plano futuro salvo e rascunho local anterior e futuro, sem atualizar o algoritmo ou gravar',async()=>{
  const current={...escalaFixture(),plan:plan('2026-12-01')},prior={...escalaFixture(),plan:plan('2026-11-01')},next={...escalaFixture(),plan:plan('2027-01-01')},localPrior=structuredClone(prior.plan),localNext=structuredClone(next.plan);localPrior.days.at(-1)!.people![0].mode='REST';localNext.days[0].people![0].mode='REST';localNext.days[0].people![0].manual=true;
  const setup=adapter({'2026-12-01':current,'2026-11-01':prior,'2027-01-01':next},{'disb_escala_draft_v1_user|Matriz Caicó_2026-11-01':localPrior,'disb_escala_draft_v1_user|Matriz Caicó_2027-01-01':localNext}),before=structuredClone({prior,next,current});
  const loaded=await createEscalaService(setup.api).load('2026-12-01');expect(loaded.rotation_history?.find(d=>d.date==='2026-11-30')?.people![0].mode).toBe('REST');expect(loaded.adjacent_days?.find(d=>d.date==='2027-01-01')?.people![0]).toMatchObject({mode:'REST',manual:true});expect(loaded.rotation_history?.some(d=>d.date.startsWith('2027'))).toBe(false);expect(setup.calls.map(c=>c.p_month).sort()).toEqual(['2026-11-01','2026-12-01','2027-01-01']);expect(setup.calls.every(c=>c.name==='escala_state'&&c.p_unit==='Matriz Caicó')).toBe(true);expect(setup.writes).toEqual([]);expect({prior,next,current}).toEqual(before);
 });
 it('não usa um rascunho local limpo ou desatualizado e não sobrepõe o mês aprovado',async()=>{
  const current={...escalaFixture(),plan:null},prior={...escalaFixture(),plan:plan('2026-11-01')},next={...escalaFixture(),plan:plan('2027-01-01','APPROVED')},localPrior=structuredClone(prior.plan),localNext=structuredClone(next.plan);localPrior.days.at(-1)!.people![0].mode='REST';localNext.status='DRAFT';localNext.days[0].people![0].mode='REST';
  const memory={'disb_escala_draft_v1_user|Matriz Caicó_2026-11-01':{cleared:true,plan:localPrior},'disb_escala_draft_v1_user|Matriz Caicó_2027-01-01':localNext};const setup=adapter({'2026-12-01':current,'2026-11-01':prior,'2027-01-01':next},memory);let loaded=await createEscalaService(setup.api).load('2026-12-01');expect(loaded.adjacent_days?.find(d=>d.date==='2026-11-30')?.people![0].mode).toBe('ROUTE');expect(loaded.adjacent_days?.find(d=>d.date==='2027-01-01')).toMatchObject({status:'APPROVED'});expect(loaded.adjacent_days?.find(d=>d.date==='2027-01-01')?.people![0].mode).toBe('ROUTE');
  next.plan.status='DRAFT';next.plan.revision=3;loaded=await createEscalaService(setup.api).load('2026-12-01');expect(loaded.adjacent_days?.find(d=>d.date==='2027-01-01')?.people![0].mode).toBe('ROUTE');expect(setup.writes).toHaveLength(0);
 });
 it('mantém contexto adjacente fornecido pelo servidor quando não há mês seguinte salvo',async()=>{
  const day={...plan('2027-01-01').days[0],status:'DRAFT'} as PastDay;day.people![0].mode='REST';const current={...escalaFixture(),plan:null,adjacent_days:[day]},setup=adapter({'2026-12-01':current});const loaded=await createEscalaService(setup.api).load('2026-12-01');expect(loaded.adjacent_days).toEqual([day]);expect(loaded.plan).toBeNull();expect(setup.writes).toEqual([]);
 });
 it('recusa resultados se a unidade mudar durante a leitura',async()=>{
  let unit='Matriz Caicó';const api:EscalaAdapter={context:()=>({unit,units:[],user:{id:'user'},profile:null,client:{rpc:async(_name:string,args:Record<string,unknown>)=>{if(args.p_month==='2026-11-01')unit='Filial Pau dos Ferros';return {data:escalaFixture(),error:null};}}}),hasPermission:()=>true,toast:()=>{},openView:()=>{},download:()=>{}};
  await expect(createEscalaService(api).load('2026-12-01')).rejects.toThrow('A unidade ou sessão foi alterada.');
 });
});
