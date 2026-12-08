import {describe,it,expect} from 'vitest';
import {escalaFixture} from './escala-fixture';
import {generateMonth,plusDays,validatePlan,weekday,officialHolidays} from '../src/escala/engine';
import {dailyPeople,personAt,personRole} from '../src/escala/person-policy';
import {weeklyRest} from '../src/escala/legal-policy';
import {redrawPlan} from '../src/escala/redraw';
import {restGoal,staffingGoal} from '../src/escala/staffing-policy';
import {assignRest} from '../src/escala/rest-assignment';
import type {MonthPlan} from '../src/escala/model';

function fixture(){
 const state=escalaFixture();state.individual_enabled=true;
 state.teams=state.teams.slice(0,2).map(t=>({...t,fixed_group:true}));
 state.memberships=state.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL' as const,draw_month:null}));
 state.staff=state.staff.filter(p=>!['team-8-person-2','team-9-person-2','team-10-person-2'].includes(p.id));
 state.rules.daily_staffing={mode:'REST',weekdays:{'1':{drivers:2,helpers:4},'2':{drivers:1,helpers:2},'3':{drivers:1,helpers:2},'4':{drivers:1,helpers:2},'5':{drivers:1,helpers:2}},dates:{}};
 return state;
}
const rows=(plan:MonthPlan,date:string)=>dailyPeople(plan.days.find(d=>d.date===date)!);
const off=(plan:MonthPlan,date:string,role:'DRIVER'|'HELPER')=>rows(plan,date).filter(p=>personRole(p.person.job)===role&&p.mode==='REST'&&!p.fixed_team_id).length;
const available=(plan:MonthPlan,date:string,role:'DRIVER'|'HELPER')=>rows(plan,date).filter(p=>personRole(p.person.job)===role&&['ROUTE','RESERVE'].includes(p.mode)).length;
const targetIssues=(issues:ReturnType<typeof validatePlan>)=>issues.filter(i=>i.code.startsWith('REST_TARGET_'));

describe('metas de pessoas de folga de segunda a sexta',()=>{
 it('aplica exatamente 2/4 na segunda e 1/2 nos demais dias, mantendo o sábado automático',()=>{
  const state=fixture(),{plan,issues}=generateMonth(state,'2027-02-01','weekday-rest-targets');
  expect(state.staff.filter(p=>personRole(p.job)==='DRIVER')).toHaveLength(10);
  expect(state.staff.filter(p=>personRole(p.job)==='HELPER')).toHaveLength(17);
  expect(issues).toEqual([]);
  for(let start=0;start<28;start+=7){
   for(let d=0;d<5;d++){const date=plusDays('2027-02-01',start+d);expect(off(plan,date,'DRIVER')).toBe(d===0?2:1);expect(off(plan,date,'HELPER')).toBe(d===0?4:2);}
   const saturday=plusDays('2027-02-01',start+5),sunday=plusDays('2027-02-01',start+6);
   expect(available(plan,saturday,'DRIVER')).toBe(6);expect(available(plan,saturday,'HELPER')).toBe(12);
   expect(available(plan,sunday,'DRIVER')).toBe(0);expect(available(plan,sunday,'HELPER')).toBe(0);
   for(const person of state.staff){const week=plan.days.slice(start,start+7);expect(week.filter(day=>weeklyRest(state,day.date,personAt(day,person.id)))).toHaveLength(2);
    if(!personAt(week[0],person.id)!.fixed_team_id){const weekdayOff=week.slice(0,5).some(day=>personAt(day,person.id)!.mode==='REST');expect(personAt(week[5],person.id)!.mode).toBe(weekdayOff?'ROUTE':'REST');}
   }
  }
 });
 it('exceção por data útil substitui a meta do dia e preserva os demais dias e semanas',()=>{
  const state=fixture();state.rules.daily_staffing!.dates={'2027-02-08':{drivers:3,helpers:0}};
  const {plan,issues}=generateMonth(state,'2027-02-01','dated-target');
  expect(targetIssues(issues)).toEqual([]);
  expect(off(plan,'2027-02-01','DRIVER')).toBe(2);expect(off(plan,'2027-02-01','HELPER')).toBe(4);
  expect(off(plan,'2027-02-08','DRIVER')).toBe(3);expect(off(plan,'2027-02-08','HELPER')).toBe(0);
  expect(off(plan,'2027-02-09','DRIVER')).toBe(1);expect(off(plan,'2027-02-09','HELPER')).toBe(2);
  expect(available(plan,'2027-02-13','DRIVER')).toBe(7);expect(available(plan,'2027-02-13','HELPER')).toBe(8);
  expect(off(plan,'2027-02-15','DRIVER')).toBe(2);expect(off(plan,'2027-02-15','HELPER')).toBe(4);
 });
 it('zero significa nenhuma folga útil, sem virar automático nem eliminar as duas folgas da semana',()=>{
  const state=fixture();for(let day=1;day<=5;day++)state.rules.daily_staffing!.weekdays[String(day)]={drivers:0,helpers:0};
  const {plan,issues}=generateMonth(state,'2027-02-01','zero-targets');
  expect(issues).toEqual([]);
  for(const day of plan.days)if(weekday(day.date)>0&&weekday(day.date)<6){expect(off(plan,day.date,'DRIVER')).toBe(0);expect(off(plan,day.date,'HELPER')).toBe(0);}
  expect(available(plan,'2027-02-06','DRIVER')).toBe(0);expect(available(plan,'2027-02-06','HELPER')).toBe(0);
  for(const person of state.staff)expect(plan.days.slice(0,7).filter(day=>weeklyRest(state,day.date,personAt(day,person.id)))).toHaveLength(2);
 });
 it('campos ausentes continuam automáticos por função e sábado/domingo não recebem meta de folga útil',()=>{
  const state=fixture();state.rules.daily_staffing!.weekdays['1']={helpers:4};state.rules.daily_staffing!.dates['2027-02-08']={helpers:0};
  const {plan,issues}=generateMonth(state,'2027-02-01','partial-targets');
  expect(issues).toEqual([]);expect(restGoal(state.rules,'2027-02-01','DRIVER')).toBeNull();expect(restGoal(state.rules,'2027-02-01','HELPER')).toBe(4);
  expect(off(plan,'2027-02-01','DRIVER')).toBe(1);expect(off(plan,'2027-02-01','HELPER')).toBe(4);
  expect(off(plan,'2027-02-08','DRIVER')).toBe(1);expect(off(plan,'2027-02-08','HELPER')).toBe(0);
  expect(restGoal(state.rules,'2027-02-06','DRIVER')).toBeNull();expect(restGoal(state.rules,'2027-02-07','HELPER')).toBeNull();
  expect(staffingGoal(state.rules,'2027-02-01','DRIVER')).toBeNull();expect(staffingGoal(state.rules,'2027-02-07','DRIVER')).toBe(0);
 });
 it('sinaliza metas impossíveis sem criar colaboradores ou cortar o descanso semanal',()=>{
  const state=fixture();state.rules.daily_staffing!.weekdays['1']={drivers:20,helpers:30};const {plan,issues}=generateMonth(state,'2027-02-01','over-capacity');
  expect(off(plan,'2027-02-01','DRIVER')).toBeLessThanOrEqual(8);expect(off(plan,'2027-02-01','HELPER')).toBeLessThanOrEqual(13);
  expect(issues.some(i=>i.code==='REST_TARGET_SHORTAGE'&&i.date==='2027-02-01'&&i.message.includes('motoristas'))).toBe(true);
  expect(issues.some(i=>i.code==='REST_TARGET_SHORTAGE'&&i.date==='2027-02-01'&&i.message.includes('ajudantes'))).toBe(true);
  expect(issues.some(i=>['PERSON_WEEKLY_REST','PERSON_WEEKLY','SUNDAY'].includes(i.code))).toBe(false);
  expect(plan.days.every(day=>day.people?.length===27)).toBe(true);
 });
 it('identifica excesso manual e não conta afastamento como folga',()=>{
  const state=fixture(),leave=state.staff.find(p=>personRole(p.job)==='HELPER'&&!state.memberships.some(m=>m.staff_id===p.id))!;leave.status='LEAVE';
  const {plan,issues}=generateMonth(state,'2027-02-01','leave-target');
  expect(personAt(plan.days[0],leave.id)!.mode).toBe('UNAVAILABLE');expect(off(plan,'2027-02-01','HELPER')).toBe(4);expect(targetIssues(issues)).toEqual([]);
  const altered=structuredClone(plan),extra=altered.days[0].people!.find(p=>!p.fixed_team_id&&p.mode==='ROUTE'&&personRole(p.person.job)==='DRIVER')!;extra.mode='REST';extra.manual=true;extra.weekly_rest=true;
  expect(validatePlan(state,altered).some(i=>i.code==='REST_TARGET_SURPLUS'&&i.date==='2027-02-01'&&i.message.includes('motoristas'))).toBe(true);
 });
 it('feriado útil não ocupa meta de descanso e o sábado usa apenas quem folgou em dia útil comum',()=>{
  const state=fixture();state.holidays=[{id:'holiday',date:'2027-02-08',name:'Feriado de teste',kind:'MUNICIPAL',source_url:'',automatic:false,enabled:true,operates:false,previous_saturday:false,confirmed:true,revision:1}];
  expect(()=>generateMonth(state,'2027-02-01','monday-holiday')).toThrow(/Ajustes para datas específicas/);
  state.rules.daily_staffing!.dates={'2027-02-02':{drivers:2,helpers:3},'2027-02-03':{drivers:2},'2027-02-09':{drivers:0,helpers:0}};
  const {plan,issues}=generateMonth(state,'2027-02-01','monday-holiday');
  expect(issues.filter(i=>['CONSECUTIVE_REST','PERSON_WEEKLY_REST','DOUBLE_REST'].includes(i.code))).toEqual([]);expect(available(plan,'2027-02-08','DRIVER')).toBe(0);expect(available(plan,'2027-02-08','HELPER')).toBe(0);
  // Saturday before a closed Monday would form three consecutive rests.
  // Tuesday after that Monday is also ineligible (Sunday/Monday/Tuesday).
  expect(available(plan,'2027-02-06','DRIVER')).toBe(8);expect(available(plan,'2027-02-06','HELPER')).toBe(13);
  expect(off(plan,'2027-02-09','DRIVER')).toBe(0);expect(off(plan,'2027-02-09','HELPER')).toBe(0);
  expect(issues.some(i=>i.code==='REST_TARGET_SURPLUS')).toBe(false);
  expect(issues.some(i=>i.code==='REST_TARGET_SHORTAGE'&&i.date==='2027-02-09')).toBe(false);
  for(const person of state.staff){const week=plan.days.slice(7,14);expect(week.filter(day=>personAt(day,person.id)!.mode==='REST')).toHaveLength(3);expect(week.filter(day=>weeklyRest(state,day.date,personAt(day,person.id)))).toHaveLength(2);}
 });
 it('preserva o ajuste de uma pessoa sem congelar os outros motoristas e ajudantes daquele dia',()=>{
  const state=fixture(),first=generateMonth(state,'2027-02-01','before-manual').plan,manual=first.days[0].people!.find(p=>!p.fixed_team_id&&personRole(p.person.job)==='HELPER'&&p.mode==='REST')!;
  manual.manual=true;expect(first.days[0].manual).toBe(false);const before=structuredClone(first);
  const changed:Record<'DRIVER'|'HELPER',boolean>={DRIVER:false,HELPER:false};
  for(const seed of ['new-a','new-b','new-c','new-d']){const {plan:next,issues}=generateMonth({...state,plan:redrawPlan(first)},first.month,seed);expect(targetIssues(issues)).toEqual([]);expect(personAt(next.days[0],manual.person.id)).toEqual(manual);
   for(const role of ['DRIVER','HELPER'] as const)changed[role] ||= rows(next,'2027-02-01').some(p=>p.person.id!==manual.person.id&&!p.fixed_team_id&&personRole(p.person.job)===role&&p.mode!==personAt(first.days[0],p.person.id)!.mode);
  }
  expect(changed).toEqual({DRIVER:true,HELPER:true});expect(first).toEqual(before);
 });
});

it('o distribuidor não cria capacidade extra para acomodar pessoas sem vaga',()=>{const people=Array.from({length:5},(_,i)=>({id:'p'+i,days:[{day:1,cost:0}]}));const result=assignRest(people,[1,0,0,0,0,0]);expect(result.flow).toBe(1);expect(result.assignments.size).toBe(1);});
for(const unit of ['Matriz','Filial'])it(unit+': Natal respeita exceções por data em novos sorteios e mantém o padrão das outras semanas',()=>{const state=fixture();state.rules.daily_staffing={mode:'REST',weekdays:Object.fromEntries([1,2,3,4,5].map(d=>[String(d),{drivers:unit==='Matriz'&&[1,5].includes(d)?2:1,helpers:unit==='Matriz'&&[1,5].includes(d)?3:2}])),dates:unit==='Matriz'?{'2026-12-22':{drivers:2,helpers:4},'2026-12-23':{drivers:2,helpers:3},'2026-12-24':{drivers:2,helpers:3}}:{'2026-12-21':{drivers:2,helpers:3},'2026-12-22':{drivers:3,helpers:4},'2026-12-23':{drivers:3,helpers:4},'2026-12-24':{drivers:3,helpers:3}},closed_saturdays:['2027-01-02']};if(unit==='Filial'){state.teams=[];state.memberships=[];const drivers=state.staff.filter(p=>personRole(p.job)==='DRIVER'),helpers=state.staff.filter(p=>personRole(p.job)==='HELPER').slice(0,14);state.staff=[...drivers,{...drivers[0],id:'extra-driver',name:'Motorista adicional'},...helpers];}state.holidays=[...officialHolidays(2026),...officialHolidays(2027)].map((h,i)=>({...h,id:'holiday-'+i,revision:1}));const before=structuredClone(state);for(let n=0;n<20;n++){const {plan,issues}=generateMonth(state,'2026-12-01',unit+'-'+n);expect(issues.filter(i=>/REST_TARGET|REST_CAPACITY|CONSECUTIVE_REST|PERSON_WEEKLY|DOUBLE_REST|SUNDAY/.test(i.code))).toEqual([]);for(const d of plan.days)if(weekday(d.date)>0&&weekday(d.date)<6&&d.date!=='2026-12-25'&&d.date<'2026-12-28')for(const role of ['DRIVER','HELPER'] as const)expect(off(plan,d.date,role)).toBe(restGoal(state.rules,d.date,role));expect(plan.days.find(d=>d.date==='2026-12-26')!.people!.filter(p=>!p.fixed_team_id).every(p=>p.mode==='ROUTE')).toBe(true);}expect(state).toEqual(before);});
