import {describe,it,expect} from 'vitest';
import {escalaFixture} from './escala-fixture';
import {warehouseFixture} from './warehouse-fixture';
import {generateMonth,available,weekday,validatePlan} from '../src/escala/engine';
import {personAvailable} from '../src/escala/person-policy';
import {vacationAt,vacationBetween} from '../src/escala/vacation-policy';
import {comparisonWeeks} from '../src/escala/comparison-weeks';
import {monthlyRestCounts} from '../src/escala/rest-counts';
import {restLedger} from '../src/escala/fairness';
import {generateWarehouse,validateWarehouse,setWarehouseAssignment,warehouseAvailable} from '../src/warehouse/engine';
import {deliveryPdfData,warehousePdfData} from '../src/escala/share-pdf';
import {monthlyScheduleModel} from '../src/escala/monthly-pdf';
import {warehouseCsv} from '../src/warehouse/reports';

const period=(starts_on:string,ends_on:string,status:'DRAFT'|'CONFIRMED'|'CANCELLED'='DRAFT')=>({starts_on,ends_on,status});
function delivery(){const s=escalaFixture();s.individual_enabled=true;s.teams=s.teams.slice(0,2).map(t=>({...t,fixed_group:true}));s.memberships=s.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL' as const,draw_month:null}));return s;}
const deliveryRow=(plan:ReturnType<typeof generateMonth>['plan'],date:string,id:string)=>plan.days.find(d=>d.date===date)!.people!.find(p=>p.person.id===id)!;
const warehouseRow=(plan:ReturnType<typeof generateWarehouse>,date:string,id:string)=>plan.days.find(d=>d.date===date)!.people.find(p=>p.person.id===id)!;

describe('férias na escala',()=>{
 it('considera limites inclusivos, vários períodos, cancelamento e o cadastro legado',()=>{
  const p={status:'ACTIVE',vacations:[period('2026-12-07','2026-12-13'),period('2026-12-21','2027-01-03','CONFIRMED'),period('2026-12-14','2026-12-20','CANCELLED')]};
  expect(vacationAt(p,'2026-12-06')).toBeUndefined();expect(vacationAt(p,'2026-12-07')?.status).toBe('DRAFT');expect(vacationAt(p,'2026-12-13')).toBeTruthy();expect(vacationAt(p,'2026-12-14')).toBeUndefined();expect(vacationAt(p,'2027-01-03')?.status).toBe('CONFIRMED');expect(vacationBetween(p,'2027-01-01','2027-01-31')).toBe(true);
  expect(vacationAt({status:'VACATION',vacation_start:'2026-12-10',vacation_end:'2026-12-12'},'2026-12-11')?.status).toBe('CONFIRMED');
 });
 it('Entrega não escala férias planejadas ou confirmadas nem confunde férias da equipe fixa com folga extra',()=>{
  const s=delivery(),driver=s.staff[6],helper=s.staff[7],fixed=s.staff[0];driver.vacations=[period('2026-12-07','2026-12-13')];helper.vacations=[period('2026-12-14','2026-12-20','CONFIRMED'),period('2026-12-28','2027-01-03')];fixed.vacations=[period('2026-12-07','2026-12-13','CONFIRMED')];const result=generateMonth(s,'2026-12-01','delivery-vacations');
  for(const p of [driver,helper,fixed])for(const d of result.plan.days)if(vacationAt(p,d.date)){expect(personAvailable(s,p,d.date)).toBe(false);expect(deliveryRow(result.plan,d.date,p.id).mode).toBe(weekday(d.date)===0?'REST':'UNAVAILABLE');}
  expect(result.issues.filter(i=>['PERSON_WEEKLY_REST','DOUBLE_REST','FIXED_TEAM_SCHEDULE','VACATION_WORK'].includes(i.code))).toEqual([]);
  const next=generateMonth({...s,plan:null,history:result.plan.days},'2027-01-01','delivery-vacations-next').plan;expect(deliveryRow(next,'2027-01-02',helper.id).mode).toBe('UNAVAILABLE');
 });
 it('preserva dia manual do calendário legado e identifica o integrante em férias',()=>{const s=escalaFixture();s.memberships.slice(0,6).forEach(m=>{m.origin='MANUAL';m.draw_month=null;});s.plan=generateMonth(s,'2026-12-01','legacy-before-vacation').plan;const day=s.plan.days.find(d=>d.date==='2026-12-08')!;day.manual=true;const before=structuredClone(day.duties.find(d=>d.team_id===s.teams[0].id)!);s.staff[0].vacations=[period('2026-12-07','2026-12-13')];const next=generateMonth(s,'2026-12-01','legacy-after-vacation');expect(next.plan.days.find(d=>d.date===day.date)!.duties.find(d=>d.team_id===s.teams[0].id)).toEqual(before);expect(next.issues.some(i=>i.code==='VACATION_WORK'&&i.date===day.date&&i.message.includes(s.staff[0].name))).toBe(true);});
 it('não retira a semana inteira de quem tem só um dia de férias e mantém a pessoa cancelada no sorteio',()=>{
  const s=delivery(),p=s.staff[7],cancelled=s.staff[10];p.vacations=[period('2026-12-09','2026-12-09')];cancelled.vacations=[period('2026-12-07','2026-12-13','CANCELLED')];const {plan,issues}=generateMonth(s,'2026-12-01','partial-vacation'),week=plan.days.filter(d=>d.date>='2026-12-07'&&d.date<='2026-12-13');
  expect(deliveryRow(plan,'2026-12-09',p.id).mode).toBe('UNAVAILABLE');expect(week.filter(d=>['ROUTE','RESERVE'].includes(deliveryRow(plan,d.date,p.id).mode)).length).toBeGreaterThanOrEqual(3);expect(week.filter(d=>deliveryRow(plan,d.date,cancelled.id).mode==='UNAVAILABLE')).toHaveLength(0);expect(issues.some(i=>i.code==='PERSON_WEEKLY_REST'&&i.message.includes(p.name))).toBe(false);
 });
 it('preserva manual, realizado e bloqueado; aponta pelo nome o trabalho conflitante sem advertência falsa de uma folga',()=>{
  const s=delivery(),p=s.staff[6],first=generateMonth(s,'2026-12-01','protected-vacations').plan;s.plan=structuredClone(first);p.vacations=[period('2026-12-07','2026-12-13')];
  const manual=deliveryRow(s.plan,'2026-12-08',p.id);manual.mode='ROUTE';manual.manual=true;const actual=deliveryRow(s.plan,'2026-12-09',p.id);actual.mode='ROUTE';actual.completed=true;const locked=s.plan.days.find(d=>d.date==='2026-12-10')!;locked.locked=true;deliveryRow(s.plan,locked.date,p.id).mode='ROUTE';
  const before=structuredClone(s.plan),next=generateMonth(s,'2026-12-01','redraw-vacations');expect(deliveryRow(next.plan,'2026-12-08',p.id)).toEqual(deliveryRow(before,'2026-12-08',p.id));expect(deliveryRow(next.plan,'2026-12-09',p.id)).toEqual(deliveryRow(before,'2026-12-09',p.id));expect(next.plan.days.find(d=>d.date===locked.date)!.people).toEqual(locked.people);expect(next.issues.filter(i=>i.code==='VACATION_WORK'&&i.message.includes(p.name))).toHaveLength(3);expect(next.issues.some(i=>i.code==='PERSON_WEEKLY_REST'&&i.message.includes(p.name)&&i.date==='2026-12-13')).toBe(false);
 });
 it('comparador, totais e equilíbrio não tratam férias como folgas privilegiadas',()=>{
  const s=delivery(),p=s.staff[7];p.vacations=[period('2026-12-07','2026-12-13')];const plan=generateMonth(s,'2026-12-01','vacation-views').plan;deliveryRow(plan,'2026-12-07',p.id).mode='REST';const week=comparisonWeeks({state:s,plan},p.id).find(w=>w.start==='2026-12-07')!;expect(week.invalid).toBe(false);expect(week.unavailable).toBe(7);expect(week.dates[0].label).toBe('Férias planejadas');expect(week.dates.every(d=>!d.weeklyRest)).toBe(true);expect(validatePlan(s,plan).some(i=>i.date==='2026-12-07'&&i.code==='REST_CAPACITY')).toBe(false);
  const isolated={...plan,days:plan.days.filter(d=>d.date>='2026-12-07'&&d.date<='2026-12-13')};expect(monthlyRestCounts(s,isolated).find(r=>r.person.id===p.id)!.total).toBe(0);expect(restLedger(s,isolated.days).score([p.id],1).privileged).toBe(0);expect(available({...s,memberships:[{...s.memberships[0],staff_id:p.id,team_id:s.teams[0].id}]},s.teams[0],'2026-12-07')).toBe(false);
 });
 for(const mode of ['AUTO','CYCLE'] as const)it('Armazém '+mode+' exclui férias dos três cargos, cobre apenas com pessoas disponíveis e dispensa aviso semanal de férias',()=>{
  const s=warehouseFixture();s.config!.planning_mode=mode;const people=[s.staff.find(p=>p.role==='CHECKER')!,s.staff.find(p=>p.role==='FORKLIFT')!,s.staff.find(p=>p.role==='HELPER')!];for(const [i,p]of people.entries())p.vacations=[period('2026-12-14','2026-12-20',i%2?'CONFIRMED':'DRAFT')];const plan=generateWarehouse(s,'2026-12-01','warehouse-vacations-'+mode);
  for(const p of people)for(const d of plan.days.filter(d=>d.date>='2026-12-14'&&d.date<='2026-12-20')){expect(warehouseAvailable(p,d.date)).toBe(false);expect(warehouseRow(plan,d.date,p.id).mode).toBe(weekday(d.date)===0?'REST':'UNAVAILABLE');}expect(validateWarehouse(s,plan).filter(i=>i.date==='2026-12-20'&&i.code==='WEEKLY_REST')).toEqual([]);
 });
 it('Armazém preserva trabalho protegido em férias, sinaliza o conflito e recusa um remanejamento para o período',()=>{
  const s=warehouseFixture();s.config!.planning_mode='AUTO';const p=s.staff.find(p=>p.role==='HELPER')!,first=generateWarehouse(s,'2026-12-01','warehouse-before-vacation');s.plan=first;p.vacations=[period('2026-12-14','2026-12-20')];const manual=warehouseRow(first,'2026-12-15',p.id);manual.mode='WORK';manual.shift_id=s.config!.helper_shift;manual.manual=true;const actual=warehouseRow(first,'2026-12-16',p.id);actual.mode='WORK';actual.shift_id=s.config!.helper_shift;actual.completed=true;const locked=first.days.find(d=>d.date==='2026-12-17')!;locked.locked=true;warehouseRow(first,locked.date,p.id).mode='WORK';warehouseRow(first,locked.date,p.id).shift_id=s.config!.helper_shift;
  const plan=generateWarehouse(s,'2026-12-01','warehouse-after-vacation',false);expect(warehouseRow(plan,'2026-12-15',p.id)).toEqual(manual);expect(warehouseRow(plan,'2026-12-16',p.id)).toEqual(actual);expect(plan.days.find(d=>d.date===locked.date)).toEqual(locked);expect(validateWarehouse(s,plan).filter(i=>i.code==='VACATION_WORK'&&i.person===p.id)).toHaveLength(3);expect(validateWarehouse(s,plan).some(i=>i.code==='WEEKLY_REST'&&i.person===p.id&&i.date==='2026-12-20')).toBe(false);expect(()=>setWarehouseAssignment(s,plan,p.id,'2026-12-18','WORK')).toThrow(/protegido/);
 });
 it('PDFs e CSV identificam férias mesmo no domingo e o quadro mensal não soma férias como folgas',()=>{
  const s=delivery(),p=s.staff[7];p.vacations=[period('2026-12-01','2026-12-31')];const plan=generateMonth(s,'2026-12-01','vacation-pdf').plan,data=deliveryPdfData(s,plan,'Matriz Caicó'),warehouse=warehouseFixture(),helper=warehouse.staff.find(p=>p.role==='HELPER')!;helper.vacations=[period('2026-12-01','2026-12-31','CONFIRMED')];const wp=generateWarehouse(warehouse,'2026-12-01','vacation-pdf-wh'),wd=warehousePdfData(warehouse,wp,'Matriz Caicó');
  for(const [pdf,id,label]of [[data,p.id,'Férias planejadas'],[wd,helper.id,'Férias']] as const){expect(pdf.days.find(d=>d.date==='2026-12-20')!.entries[id]).toEqual({mode:'UNAVAILABLE',label,vacation:true});const model=monthlyScheduleModel(pdf),person=model.rows.find(r=>r.person.id===id)!;expect(person.rest).toBe(0);expect(person.cells[model.dates.indexOf('2026-12-20')].code).toBe('Fér');}expect(warehouseCsv(wp,warehouse)).toContain('"Férias"');
 });
});
