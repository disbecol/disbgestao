import {describe,it,expect} from 'vitest';
import {escalaFixture} from './escala-fixture';
import {generateMonth,validatePlan,weekday,plusDays} from '../src/escala/engine';
import {dailyPeople,personRole} from '../src/escala/person-policy';
import {weeklyRest} from '../src/escala/legal-policy';
import {monthlyRestCounts} from '../src/escala/rest-counts';
import {moveIndividualRest} from '../src/escala/individual-move';
import {prepareEscalaDraft} from '../src/escala/draft-policy';
export function individualFixture(){const state=escalaFixture();state.individual_enabled=true;state.teams=state.teams.slice(0,2).map(t=>({...t,fixed_group:true}));state.memberships=state.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL',draw_month:null}));state.staff=state.staff.filter(p=>!['team-8-person-2','team-9-person-2','team-10-person-2'].includes(p.id));return state;}
describe('folgas individuais com somente duas equipes fixas',()=>{
 it('só inclui novos colaboradores ao sortear explicitamente, preservando a escala salva',()=>{const state=individualFixture(),plan=generateMonth(state,'2027-02-01','initial').plan;state.staff.push({...state.staff[7],id:'new-helper',name:'Novo colaborador',job:'Ajudante'});const prepared=prepareEscalaDraft(state,plan);expect(prepared.updated).toBe(false);expect(prepared.plan).toEqual(plan);const next=generateMonth({...state,plan},plan.month,'explicit-draw').plan;expect(next.days.every(d=>d.people?.some(p=>p.person.id==='new-helper'))).toBe(true);expect(state.teams).toHaveLength(2);expect(state.memberships).toHaveLength(6);});
 it('usa todos os 27 colaboradores sem exigir equipes para os demais e respeita os limites por função',()=>{
  const state=individualFixture(),before=structuredClone(state),{plan,issues}=generateMonth(state,'2027-02-01','individual');expect(issues).toEqual([]);expect(state).toEqual(before);expect(plan.planning_mode).toBe('INDIVIDUAL');
  for(const day of plan.days){expect(day.people).toHaveLength(27);expect(day.duties).toHaveLength(2);const rest=dailyPeople(day).filter(p=>!p.fixed_team_id&&p.mode==='REST');if(weekday(day.date)>0&&weekday(day.date)<6){expect(rest.filter(p=>personRole(p.person.job)==='DRIVER')).toHaveLength(1);expect(rest.filter(p=>personRole(p.person.job)==='HELPER')).toHaveLength(2);}if(weekday(day.date)===0)expect(dailyPeople(day).every(p=>p.mode==='REST')).toBe(true);}
  for(let day=0;day<28;day+=7)for(const p of state.staff){const week=plan.days.slice(day,day+7).map(d=>dailyPeople(d).find(a=>a.person.id===p.id)!);expect(week.filter(d=>d.mode==='REST')).toHaveLength(2);if(week[0].fixed_team_id)expect(week[5].mode).toBe('REST');else expect(week[5].mode).toBe(week.slice(0,5).some(d=>d.mode==='REST')?'ROUTE':'REST');}
 });
 it('balanceia segundas e sábados no acumulado de dois meses dentro de cada função',()=>{
  for(const seed of ['a','b','c']){const state=individualFixture(),february=generateMonth(state,'2027-02-01',seed).plan;state.rotation_history=february.days;const march=generateMonth(state,'2027-03-01',seed+'march').plan,counts=monthlyRestCounts(state,{...march,days:[...february.days,...march.days.filter(d=>d.date<='2027-03-28')]}).filter(p=>!p.preserved);
   for(const role of ['DRIVER','HELPER']){const group=counts.filter(p=>personRole(p.person.job)===role);expect(Math.max(...group.map(p=>p.privileged))-Math.min(...group.map(p=>p.privileged))).toBeLessThanOrEqual(1);}
  }
 });
 it('mantém duas folgas semanais e feriado de fim de semana sem folga adicional, evitando pontes',()=>{
  for(const date of ['2027-02-10','2027-02-13','2027-02-14']){
   const state=individualFixture();state.holidays=[{id:'h',date,name:'Teste',kind:'MUNICIPAL',source_url:'',automatic:false,enabled:true,operates:false,previous_saturday:false,confirmed:true,revision:1}];
   const {plan,issues}=generateMonth(state,'2027-02-01','natural');
   expect(issues.filter(i=>['CONSECUTIVE_REST','PERSON_WEEKLY_REST','DOUBLE_REST'].includes(i.code))).toEqual([]);
   for(const person of state.staff){
    const week=plan.days.slice(7,14),normal=week.filter(d=>weeklyRest(state,d.date,d.people!.find(p=>p.person.id===person.id)));
    expect(normal).toHaveLength(2);
    if(date==='2027-02-10')expect(normal.some(d=>d.date===date)).toBe(false);
    else if(date==='2027-02-13')expect(normal.map(d=>d.date)).toEqual(['2027-02-13','2027-02-14']);
    const overlap=normal.some(d=>d.date===date);
    expect(week.filter(d=>d.people!.find(p=>p.person.id===person.id)?.mode==='REST')).toHaveLength(overlap?2:3);
   }
  }
 });
 it('valida acordo para compensação acima de 8h, transição semanal e descansos mínimos',()=>{
  const state=individualFixture(),plan=generateMonth(state,'2027-02-01','legal').plan;state.rules.work_minutes=504;state.rules.daily_limit=504;state.rules.weekly_minutes=2520;expect(validatePlan(state,plan).some(i=>i.code==='DAILY_COMPENSATION')).toBe(true);state.rules.daily_compensation=true;expect(validatePlan(state,plan)).toEqual([]);const future=generateMonth(state,'2028-02-01','40hours').plan;expect(validatePlan(state,future).some(i=>i.code==='LEGAL_TRANSITION')).toBe(true);state.rules.min_rest_minutes=600;expect(validatePlan(state,plan).some(i=>i.code==='REST_BASELINE')).toBe(true);
 });
 it('rejeita folgas acima do limite e quem foi colocado de folga na semana e no sábado',()=>{const state=individualFixture(),plan=generateMonth(state,'2027-02-01','invalid').plan;const helper=dailyPeople(plan.days[0]).find(p=>!p.fixed_team_id&&personRole(p.person.job)==='HELPER'&&p.mode==='ROUTE')!;plan.days[0].people!.find(p=>p.person.id===helper.person.id)!.mode='REST';plan.days[5].people!.find(p=>p.person.id===helper.person.id)!.mode='REST';const issues=validatePlan(state,plan);expect(issues.some(i=>i.code==='REST_CAPACITY')).toBe(true);expect(issues.some(i=>i.code==='DOUBLE_REST')).toBe(true);});
 it('mantém o domingo e duas folgas quando o mês começa no meio da semana',()=>{const state=individualFixture(),nov=generateMonth(state,'2026-11-01','nov').plan;state.rotation_history=nov.days;const dec=generateMonth(state,'2026-12-01','dec').plan;for(const p of state.staff){const week=[nov.days.at(-1)!,...dec.days.slice(0,6)];expect(week.filter(d=>dailyPeople(d).find(a=>a.person.id===p.id)?.mode==='REST')).toHaveLength(2);}expect(validatePlan(state,dec).filter(i=>['DOUBLE_REST','PERSON_WEEKLY_REST','REST_CAPACITY'].includes(i.code))).toEqual([]);});
 it('troca duas pessoas da mesma função sem mexer nas equipes fixas ou duplicar a folga semanal',()=>{const state=individualFixture(),plan=generateMonth(state,'2027-02-01','move').plan,before=structuredClone(plan),first=dailyPeople(plan.days[0]).find(p=>!p.fixed_team_id&&p.mode==='REST'&&personRole(p.person.job)==='HELPER')!,second=dailyPeople(plan.days[1]).find(p=>!p.fixed_team_id&&p.mode==='REST'&&personRole(p.person.job)==='HELPER')!;expect(()=>moveIndividualRest(state,plan,first.person.id,'2027-02-01','2027-02-02')).toThrow(/limite diário/);const moved=moveIndividualRest(state,plan,first.person.id,'2027-02-01','2027-02-02',second.person.id);expect(validatePlan(state,moved)).toEqual([]);expect(moved.days[0].people!.find(p=>p.person.id===first.person.id)?.mode).toBe('ROUTE');expect(moved.days[1].people!.find(p=>p.person.id===first.person.id)?.mode).toBe('REST');expect(plan).toEqual(before);expect(()=>moveIndividualRest(state,plan,first.person.id,'2027-02-01','2027-02-07')).toThrow(/segunda e sábado/);});
});
