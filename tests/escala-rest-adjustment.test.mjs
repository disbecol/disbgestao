import test from 'node:test';
import assert from 'node:assert/strict';
import {drawStart} from '../modules/gestao/src/escala/draw-window.ts';
import {escalaFixture} from '../modules/gestao/tests/escala-fixture.ts';
import {generateMonth,officialHolidays} from '../modules/gestao/src/escala/engine.ts';
import {previewRestAdjustment,RestCapacityError} from '../modules/gestao/src/escala/individual-engine.ts';
import {restGoal} from '../modules/gestao/src/escala/staffing-policy.ts';
import {personAt,personRole} from '../modules/gestao/src/escala/person-policy.ts';
import {assignRest,balanceRestWeek} from '../modules/gestao/src/escala/rest-assignment.ts';

const month='2026-12-01';
function fixture(unit){
 const state=escalaFixture();
 state.individual_enabled=true;
 if(unit==='Matriz'){
  state.teams=state.teams.slice(0,2).map(t=>({...t,fixed_group:true}));
  state.memberships=state.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL',draw_month:null}));
  state.staff=state.staff.filter(p=>!['team-8-person-2','team-9-person-2','team-10-person-2'].includes(p.id));
 }else{
  state.teams=[];state.memberships=[];
  const drivers=state.staff.filter(p=>personRole(p.job)==='DRIVER'),helpers=state.staff.filter(p=>personRole(p.job)==='HELPER').slice(0,14);
  state.staff=[...drivers,{...drivers[0],id:'extra-driver',name:'Motorista adicional'},...helpers];
 }
 state.rules.daily_staffing={mode:'REST',weekdays:Object.fromEntries([1,2,3,4,5].map(d=>[String(d),{drivers:unit==='Matriz'&&[1,5].includes(d)?2:1,helpers:unit==='Matriz'&&[1,5].includes(d)?3:2}])),dates:{'2026-12-10':{drivers:1}},closed_saturdays:['2027-01-02']};
 state.holidays=[...officialHolidays(2026),...officialHolidays(2027)].map((h,i)=>({...h,id:'holiday-'+i,revision:1}));
 return state;
}
for(const unit of ['Matriz','Filial'])test(unit+': propõe vagas do Natal, valida o sorteio e não altera os dados de origem',()=>{
 const state=fixture(unit),before=structuredClone(state),seed='natal-'+unit;
 assert.throws(()=>generateMonth(state,month,seed),RestCapacityError);
 const preview=previewRestAdjustment(state,month,seed);
 assert.ok(preview);
 assert.deepEqual(state,before);
 assert.deepEqual(preview.dailyStaffing.weekdays,before.rules.daily_staffing.weekdays);
 assert.deepEqual(preview.dailyStaffing.dates['2026-12-10'],{drivers:1});
 assert.ok(preview.changes.every(c=>c.date>='2026-12-21'&&c.date<='2026-12-24'&&c.after>c.before));
 for(const c of preview.changes)assert.equal(restGoal({...state.rules,daily_staffing:preview.dailyStaffing},c.date,c.role),c.after);
 for(const role of ['DRIVER','HELPER']){
  const totals=preview.rows.filter(c=>c.role===role).map(c=>c.after);
  assert.equal(totals.length,4);
  assert.ok(Math.max(...totals)-Math.min(...totals)<=1,`${role}: ${totals}`);
 }
 const accepted=generateMonth({...state,rules:{...state.rules,daily_staffing:preview.dailyStaffing}},month,seed);
 assert.deepEqual(accepted,preview.result);
 assert.ok(!accepted.issues.some(i=>/^(REST_TARGET|REST_CAPACITY|CONSECUTIVE_REST|PERSON_WEEKLY|DOUBLE_REST|SUNDAY)/.test(i.code)));
 const dated={...state,rules:{...state.rules,daily_staffing:preview.dailyStaffing}};
 assert.equal(previewRestAdjustment(dated,month,seed),null);
});
test('mantém folga manual e registro concluído depois de aceitar uma sugestão',()=>{
 const state=fixture('Matriz'),seed='protected-natal';
 const initial=previewRestAdjustment(state,month,seed);
 assert.ok(initial);
 const draft=structuredClone(initial.result.plan);
 const manual=draft.days.find(d=>d.date==='2026-12-10').people.find(p=>p.mode==='REST'&&!p.fixed_team_id);
 manual.manual=true;
 const completed=draft.days.find(d=>d.date==='2026-12-11').people.find(p=>p.mode==='ROUTE');
 completed.completed=true;
 const working={...state,plan:draft};
 const suggestion=previewRestAdjustment(working,month,seed);
 assert.ok(suggestion);
 for(const [date,duty] of [['2026-12-10',manual],['2026-12-11',completed]])assert.deepEqual(personAt(suggestion.result.plan.days.find(d=>d.date===date),duty.person.id),duty);
});
test('o cálculo prefere ocupar as vagas já existentes antes de propor vaga extra',()=>{
 const people=[{id:'a',days:[{day:1,cost:99},{day:2,cost:0}]},{id:'b',days:[{day:2,cost:0}]}];
 const result=assignRest(people,[1,0,0,0,0,0],[1,2]);
 assert.equal(result.flow,2);
 assert.deepEqual([...result.extra],[[2,1]]);
 assert.equal(result.assignments.get('a'),1);
 assert.equal(assignRest(people,[1,0,0,0,0,0]).flow,1);
});

test('Pau dos Ferros: sugere +3 vagas para motoristas e ajusta metas para 14 ajudantes',()=>{
 const state=fixture('Filial');
 state.rules.daily_staffing.weekdays=Object.fromEntries([1,2,3,4,5].map(d=>[String(d),{drivers:2,helpers:4}]));
 state.rules.daily_staffing.dates=Object.fromEntries([21,22,23,24].map(d=>['2026-12-'+d,{drivers:2,helpers:4}]));
 const before=structuredClone(state);
 for(const seed of ['filial','producao-1','producao-2','producao-3']){
  assert.throws(()=>generateMonth(state,month,seed),e=>e instanceof RestCapacityError&&e.missing===3);
  const p=previewRestAdjustment(state,month,seed);
  assert.ok(p);
  const net=role=>p.changes.filter(c=>c.role===role).reduce((n,c)=>n+c.after-c.before,0);
  assert.equal(net('DRIVER'),3);assert.equal(net('HELPER'),-2);
  assert.deepEqual(p.rows.filter(c=>c.role==='DRIVER').map(c=>c.after).sort(),[2,3,3,3]);
  assert.deepEqual(p.rows.filter(c=>c.role==='HELPER').map(c=>c.after).sort(),[3,3,4,4]);
  assert.ok(p.changes.every(c=>c.date>='2026-12-21'&&c.date<='2026-12-24'));
  assert.ok(!p.result.issues.some(i=>i.date>='2026-12-21'&&i.date<='2026-12-27'&&/REST_TARGET|CONSECUTIVE_REST|PERSON_WEEKLY|DOUBLE_REST/.test(i.code)));
  assert.deepEqual(state,before);
 }
});

test('minimiza o pico mesmo com todas as preferências no mesmo dia e preserva o sábado',()=>{
 const choices=Array.from({length:9},(_,i)=>({id:String(i),days:[{day:1,cost:0},{day:2,cost:90},{day:3,cost:90},{day:4,cost:90},{day:5,cost:0},{day:6,cost:100}]}));
 const fixed=[1,0,0,0,0];
 const result=balanceRestWeek(choices,fixed,[true,true,true,true,false],1);
 assert.ok(result);
 const assigned=[...result.assignments.values()];
 assert.equal(assigned.filter(d=>d===6).length,1);
 assert.equal(assigned.filter(d=>d===5).length,0);
 assert.deepEqual(fixed.slice(0,4).map((n,i)=>n+assigned.filter(d=>d===i+1).length).sort(),[2,2,2,3]);
});

for(const unit of ['Matriz','Filial'])test(unit+': sorteia dezembro a partir do dia 14 sem tocar nos primeiros 13 dias',()=>{
 const state=fixture(unit),from=drawStart(month),seed='corte-'+unit;
 const saved=previewRestAdjustment(state,month,'saved-'+unit);
 assert.ok(saved);
 const prior=structuredClone(saved.result.plan);
 prior.days.find(d=>d.date==='2026-12-12').notes='Registro existente';
 const original=structuredClone(prior.days.slice(0,13));
 const input={...state,plan:prior};
 // One immovable week before the cutover cannot trigger a new suggestion.
 for(const d of ['07','08','09','10','11'])state.rules.daily_staffing.dates['2026-12-'+d]={drivers:0,helpers:0};
 const preview=previewRestAdjustment(input,month,seed,from);
 assert.ok(preview);
 assert.ok(preview.changes.length&&preview.changes.every(c=>c.date>=from));
 assert.deepEqual(preview.result.plan.days.slice(0,13),original);
 const next=generateMonth({...input,rules:{...state.rules,daily_staffing:preview.dailyStaffing}},month,seed,from);
 assert.equal(next.plan.days.length,31);
 assert.deepEqual(next.plan.days.slice(0,13),original);
 assert.ok(next.plan.days.filter(d=>d.date>='2026-12-14'&&d.date<='2026-12-20').every(d=>d.people.length));
 assert.deepEqual(prior.days.slice(0,13),original);
});
test('em janeiro, volta a sortear o mês inteiro',()=>{
 const state=fixture('Filial'),january='2027-01-01',from=drawStart(january);
 delete state.rules.daily_staffing;
 assert.equal(from,january);
 assert.equal(drawStart('2027-12-01'),'2027-12-01');
 const {plan}=generateMonth(state,january,'jan-full',from);
 assert.equal(plan.days.length,31);
 assert.equal(plan.days[0].date,january);
 assert.ok(plan.days[0].people.length);
});
