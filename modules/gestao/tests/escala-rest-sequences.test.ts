import {describe,it,expect} from 'vitest';
import {escalaFixture} from './escala-fixture';
import {generateMonth,officialHolidays,plusDays,validatePlan,weekday} from '../src/escala/engine';
import {dailyPeople,personAt,personRole} from '../src/escala/person-policy';
import {weeklyRest} from '../src/escala/legal-policy';
import {extendsRestSequence,mandatoryRest} from '../src/escala/rest-sequences';
import {prepareEscalaDraft} from '../src/escala/draft-policy';
import {RestCapacityError} from '../src/escala/individual-engine';
import {restLedger} from '../src/escala/fairness';
import type {EscalaState,MonthPlan,PlanDay} from '../src/escala/model';

function fixture(){
 const s=escalaFixture();s.individual_enabled=true;
 s.teams=s.teams.slice(0,2).map(t=>({...t,fixed_group:true}));
 s.memberships=s.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL' as const,draw_month:null}));
 s.staff=s.staff.filter(p=>!['team-8-person-2','team-9-person-2','team-10-person-2'].includes(p.id));
 s.holidays=[...officialHolidays(2026),...officialHolidays(2027)].map((h,i)=>({...h,id:'h'+i,revision:1}));
 s.rules.daily_staffing={mode:'REST',weekdays:{'1':{drivers:2,helpers:3},'2':{drivers:1,helpers:2},'3':{drivers:1,helpers:2},'4':{drivers:1,helpers:2},'5':{drivers:2,helpers:3}},dates:{}};
 for(const date of ['2026-11-17','2026-12-22','2026-12-29']){s.rules.daily_staffing!.dates[date]={drivers:2,helpers:4};s.rules.daily_staffing!.dates[plusDays(date,1)]={drivers:2,helpers:3};s.rules.daily_staffing!.dates[plusDays(date,2)]={drivers:2,helpers:3};}
 return s;
}
function noAvoidableRun(s:EscalaState,days:PlanDay[]){
 const known=new Map(days.map(d=>[d.date,d]));
 for(const p of s.staff)for(const day of days){
  const window=[day.date,plusDays(day.date,1),plusDays(day.date,2)];
  if(window.every(d=>personAt(known.get(d),p.id)?.mode==='REST'))expect(window.every(d=>mandatoryRest(s,d,p.id,personAt(known.get(d),p.id))),p.name+' '+window.join(',')).toBe(true);
 }
}
function twoWeeklyRests(s:EscalaState,plan:MonthPlan){
 for(let start=plan.days[0].date;start<=plan.days.at(-1)!.date;start=plusDays(start,1))if(weekday(start)===1){
  const week=plan.days.filter(d=>d.date>=start&&d.date<=plusDays(start,6));
  if(week.length!==7)continue;
  for(const p of s.staff)expect(week.filter(d=>weeklyRest(s,d.date,personAt(d,p.id))).length,p.name+' '+start).toBeGreaterThanOrEqual(2);
 }
}
describe('descanso contínuo nas viradas e nos feriados cadastrados',()=>{
 it('rejeita sáb/dom/seg e qualquer extensão, sem contar afastamento como folga',()=>{
  const mode=(d:string)=>['2026-12-05','2026-12-06'].includes(d)?'REST' as const:'ROUTE' as const;
  expect(extendsRestSequence('2026-12-07',mode)).toBe(true);
  expect(extendsRestSequence('2026-12-04',mode)).toBe(true);
  expect(extendsRestSequence('2026-12-08',mode)).toBe(false);
  expect(extendsRestSequence('2026-12-05',mode)).toBe(false);
  expect(extendsRestSequence('2026-12-07',d=>d==='2026-12-06'?'REST':'UNAVAILABLE')).toBe(false);
 });
 it('evita três descansos programáveis de novembro a janeiro e mantém duas folgas em toda semana completa',()=>{
  for(const seed of ['fair-a','fair-b','fair-c']){
   const s=fixture(),all:PlanDay[]=[];
   for(const month of ['2026-11-01','2026-12-01','2027-01-01']){
    const {plan,issues}=generateMonth(s,month,seed+month);
    expect(issues.filter(i=>['CONSECUTIVE_REST','PERSON_WEEKLY_REST','SUNDAY'].includes(i.code))).toEqual([]);
    twoWeeklyRests(s,plan);all.push(...plan.days);s.rotation_history=[...all];
   }
   noAvoidableRun(s,all);
  }
 });
 it('feriado de sexta exige ajuste explícito por data, sem exceder a meta nem tirar a segunda folga',()=>{
  const s=fixture(),before=structuredClone(s);s.rules.daily_staffing!.dates={};expect(()=>generateMonth(s,'2026-12-01','christmas')).toThrow(RestCapacityError);expect(s.rules.daily_staffing!.dates).toEqual({});s.rules.daily_staffing!.dates=before.rules.daily_staffing!.dates;const {plan,issues}=generateMonth(s,'2026-12-01','christmas');
  for(const p of s.staff.filter(p=>!s.memberships.some(m=>m.staff_id===p.id)))expect(personAt(plan.days.find(d=>d.date==='2026-12-26'),p.id)?.mode).toBe('ROUTE');
  expect(issues.some(i=>i.code==='REST_TARGET_SURPLUS')).toBe(false);
  expect(issues.some(i=>['CONSECUTIVE_REST','PERSON_WEEKLY_REST'].includes(i.code))).toBe(false);
  twoWeeklyRests(s,plan);noAvoidableRun(s,plan.days);
 });
 it('não usa feriado desativado, opcional ou com operação como fechamento',()=>{
  const s=fixture();s.holidays=s.holidays.filter(h=>h.date==='2026-12-25');
  for(const patch of [{enabled:false},{kind:'OPTIONAL' as const},{operates:true}]){
   const edited={...s,holidays:s.holidays.map(h=>({...h,...patch}))};
   expect(mandatoryRest(edited,'2026-12-25',s.staff.at(-1)!.id)).toBe(false);
  }
 });
 it('usa o futuro salvo na virada do ano sem alterar o outro mês',()=>{
  const s=fixture(),january=generateMonth(s,'2027-01-01','future').plan;
  const p=s.staff.find(p=>p.id==='team-3-person-0')!;
  const day=january.days.find(d=>d.date==='2027-01-04')!;
  personAt(day,p.id)!.mode='REST';personAt(day,p.id)!.manual=true;
  s.adjacent_days=january.days;const before=structuredClone(january);
  const december=generateMonth(s,'2026-12-01','before-future').plan;
  expect(s.adjacent_days).toEqual(before.days);
  noAvoidableRun(s,[...december.days,...january.days.slice(0,3)]);
 });
 it('preserva folga manual conflitante e identifica a pessoa e a sequência para revisão',()=>{
  const s=fixture(),plan=generateMonth(s,'2027-02-01','manual').plan,p=s.staff.find(p=>p.id==='team-3-person-0')!;
  for(const date of ['2027-02-06','2027-02-08']){const row=personAt(plan.days.find(d=>d.date===date),p.id)!;row.mode='REST';row.manual=true;row.weekly_rest=true;}
  const next=generateMonth({...s,plan},plan.month,'manual-again');
  expect(personAt(next.plan.days[5],p.id)?.mode).toBe('REST');
  expect(personAt(next.plan.days[7],p.id)?.mode).toBe('REST');
  expect(next.issues.some(i=>i.code==='CONSECUTIVE_REST'&&i.message.includes(p.name)&&i.message.includes('06/02/2027'))).toBe(true);
 });
 it('respeita sábado sem operação e não acrescenta folga extra antes ou depois do bloco obrigatório',()=>{
  const s=fixture();s.rules.daily_staffing!.closed_saturdays=['2027-01-02'];
  const dec=generateMonth(s,'2026-12-01','closure-dec').plan;s.rotation_history=dec.days;
  const {plan,issues}=generateMonth(s,'2027-01-01','closure-jan');
  expect(dailyPeople(plan.days[1]).every(p=>p.mode==='REST')).toBe(true);
  expect(dailyPeople(plan.days[3]).filter(p=>p.mode==='REST')).toHaveLength(0);
  expect(dailyPeople(dec.days.find(d=>d.date==='2026-12-31')!).some(p=>p.mode==='REST')).toBe(false);
  expect(issues.some(i=>['CONSECUTIVE_REST','PERSON_WEEKLY_REST','DOUBLE_REST'].includes(i.code))).toBe(false);
  noAvoidableRun(s,[...dec.days,...plan.days]);
 });
 it('fechamento operacional não é privilégio individual e trabalho nesse sábado fica pendente',()=>{
  const s=fixture();s.rules.daily_staffing!.closed_saturdays=['2027-02-06'];
  const plan=generateMonth(s,'2027-02-01','closed').plan;
  expect(plan.days.slice(0,5).every(d=>dailyPeople(d).every(p=>p.mode==='ROUTE'))).toBe(true);
  const p=s.staff.at(-1)!;
  expect(restLedger(s,plan.days.slice(0,7)).score([p.id],6).privileged).toBe(0);
  personAt(plan.days[5],p.id)!.mode='ROUTE';
  expect(validatePlan(s,plan).some(i=>i.code==='CLOSED_SATURDAY')).toBe(true);
 });
 it('feriado na segunda evita o sábado anterior mesmo ao gerar o mês isolado',()=>{
  const s=fixture();s.holidays=[{...s.holidays[0],date:'2027-03-01',name:'Feriado cadastrado',enabled:true,operates:false}];
  s.rules.daily_staffing!.dates['2027-02-23']={drivers:2,helpers:3};
  const {plan,issues}=generateMonth(s,'2027-02-01','next-holiday');
  expect(dailyPeople(plan.days.find(d=>d.date==='2027-02-27')!).filter(p=>!p.fixed_team_id).every(p=>p.mode==='ROUTE')).toBe(true);
  expect(issues.some(i=>i.code==='CONSECUTIVE_REST')).toBe(false);
 });
 it('reserva a segunda quando é a única opção da semana seguinte, em vez de criar falso impossível',()=>{
  const s=fixture();s.holidays=[];delete s.rules.daily_staffing;
  const plan=generateMonth(s,'2027-02-01','repro1').plan,p=s.staff.find(p=>p.id==='team-3-person-0')!;
  for(const day of plan.days.filter(d=>d.date>='2027-02-09'&&d.date<='2027-02-13')){
   const row=personAt(day,p.id)!;row.mode='ROUTE';row.manual=true;row.weekly_rest=false;
  }
  const next=generateMonth({...s,plan},plan.month,'repro1');
  expect(personAt(next.plan.days[5],p.id)?.mode).toBe('ROUTE');
  expect(personAt(next.plan.days[7],p.id)?.mode).toBe('REST');
  expect(next.issues.some(i=>i.code==='PERSON_WEEKLY_REST'&&i.message.includes(p.name))).toBe(false);
  twoWeeklyRests(s,next.plan);noAvoidableRun(s,next.plan.days);
 });
 it('considera a capacidade da próxima semana antes de conceder o sábado anterior',()=>{
  const s=fixture();s.holidays=[];for(let day=1;day<=5;day++)s.rules.daily_staffing!.weekdays[String(day)]={drivers:1,helpers:2};
  for(const date of ['2027-02-09','2027-02-10','2027-02-11','2027-02-12'])s.rules.daily_staffing!.dates[date]={drivers:0};
  const plan=generateMonth(s,'2027-02-01','capac5').plan,p=s.staff.find(p=>p.id==='team-3-person-0')!;
  const manual=personAt(plan.days.find(d=>d.date==='2027-02-13'),p.id)!;manual.mode='ROUTE';manual.manual=true;manual.weekly_rest=false;
  const next=generateMonth({...s,plan},plan.month,'capac5');
  expect(personAt(next.plan.days[5],p.id)?.mode).toBe('ROUTE');expect(personAt(next.plan.days[7],p.id)?.mode).toBe('REST');
  expect(next.issues.filter(i=>['REST_TARGET_SURPLUS','PERSON_WEEKLY_REST','CONSECUTIVE_REST'].includes(i.code))).toEqual([]);
 });
});

it('recuperação de versão antiga mantém o rascunho quando as metas de feriado precisam ser revistas',()=>{const state=fixture(),old=generateMonth(state,'2027-02-01','old').plan;old.algorithm_version='escala-individual-7-rest-sequences';state.holidays.push({...state.holidays[0],id:'feb-friday',date:'2027-02-05',name:'Feriado de teste',enabled:true,operates:false});state.rules.daily_staffing!.dates={};const before=structuredClone(old),prepared=prepareEscalaDraft(state,old);expect(prepared.updated).toBe(false);expect(prepared.blocked).toMatch(/Ajustes para datas específicas/);expect(prepared.plan?.days).toEqual(before.days);expect(old).toEqual(before);});
