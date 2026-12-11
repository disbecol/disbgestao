import {describe,it,expect} from 'vitest';
import {escalaFixture} from './escala-fixture';
function individualFixture(){const s=escalaFixture();s.individual_enabled=true;s.teams=s.teams.slice(0,2).map(t=>({...t,fixed_group:true}));s.memberships=s.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL' as const,draw_month:null}));s.staff=s.staff.filter(p=>!['team-8-person-2','team-9-person-2','team-10-person-2'].includes(p.id));return s;}
import {generateMonth,weekday} from '../src/escala/engine';
import {deliveryPeople} from '../src/escala/person-policy';
import {intermittentRows} from '../src/escala/intermittent';
import {deliveryPdfData} from '../src/escala/share-pdf';
import {monthlyScheduleModel} from '../src/escala/monthly-pdf';
import {prepareEscalaDraft} from '../src/escala/draft-policy';

describe('janeiro e transferidores',()=>{
 it('zero folgas úteis e sábados fechados não geram folga automática na semana; inativo não participa',()=>{
  const s=individualFixture();s.holidays=[];s.rules.daily_staffing={mode:'REST',dates:{},weekdays:Object.fromEntries([1,2,3,4,5].map(d=>[d,{drivers:0,helpers:0}])),closed_saturdays:['2027-01-02','2027-01-09','2027-01-16','2027-01-23','2027-01-30']};
  s.plan=generateMonth({...s,rules:{...s.rules,daily_staffing:{mode:'REST',weekdays:{},dates:{}}}},'2027-01-01','before-settings').plan;
  const helper=s.plan.days.find(d=>d.date==='2027-01-06')!.people!.find(p=>/ajudante/i.test(p.person.job))!;helper.mode='REST';helper.manual=true;
  const saturday=s.plan.days.find(d=>d.date==='2027-01-09')!.people!.find(p=>p.person.id===helper.person.id)!;saturday.mode='ROUTE';saturday.manual=true;
  const inactive=s.staff[6];inactive.status='INACTIVE';inactive.vacation_start='2027-01-01';inactive.vacation_end='2027-01-31';
  for(const seed of ['january-1','january-2']){const {plan,issues}=generateMonth(s,'2027-01-01',seed);expect(plan.days.every(d=>!d.people!.some(p=>p.person.id===inactive.id))).toBe(true);for(const d of plan.days)expect(d.people!.every(p=>p.mode===(weekday(d.date)===0||weekday(d.date)===6?'REST':'ROUTE'))).toBe(true);expect(issues.filter(i=>/REST_TARGET|REST_CAPACITY|PERSON_WEEKLY_REST|DOUBLE_REST/.test(i.code))).toEqual([]);}
 });
 it('preserva dezembro salvo mesmo quando janeiro muda cadastro, férias, regras e versão',()=>{
  const s=individualFixture(),saved=generateMonth(s,'2026-12-01','ready').plan;s.plan=saved;const before=structuredClone(saved);saved.algorithm_version='old';before.algorithm_version='old';s.staff[6].status='INACTIVE';s.rules.daily_staffing={mode:'REST',dates:{},weekdays:{'1':{drivers:0,helpers:0}},closed_saturdays:['2027-01-09']};expect(prepareEscalaDraft(s,saved).plan).toEqual(before);expect(saved).toEqual(before);
 });
 it('transferidores têm programação separada e aparecem depois de intermitentes no PDF sem alterar o QLP regular',()=>{
  const s=individualFixture(),plan=generateMonth(s,'2027-02-01','transfer').plan,original=structuredClone(plan);
  s.intermittent={people:[{id:'pablo',name:'PABLO',kind:'TRANSFER',role:'DRIVER',starts_on:'2026-12-14'},{id:'afonso',name:'AFONSO',kind:'TRANSFER',role:'DRIVER',starts_on:'2026-12-14'},{id:'extra',name:'APARECIDO',role:'DRIVER',starts_on:'2026-12-14'}],assignments:[{person_id:'pablo',date:'2027-02-01',mode:'REST',revision:1}]};
  s.staff.push({...s.staff[0],id:'transfer-directory',job:'Motorista transferidor'});expect(deliveryPeople(s).some(p=>p.id==='transfer-directory')).toBe(false);
  expect(intermittentRows(s,'2027-02-01').find(p=>p.person.id==='pablo')?.mode).toBe('REST');expect(intermittentRows(s,'2027-02-02').find(p=>p.person.id==='pablo')?.mode).toBe('ROUTE');expect(intermittentRows(s,'2027-02-07').filter(p=>p.transfer).every(p=>p.mode==='REST')).toBe(true);
  const data=deliveryPdfData(s,plan,'Matriz Caicó'),model=monthlyScheduleModel(data),groups=[...new Set(model.rows.map(r=>r.person.group))];expect(groups.indexOf('Motoristas transferidores')).toBe(groups.indexOf('Motoristas intermitentes')+1);expect(model.rows.filter(r=>r.person.group==='Motoristas transferidores').map(r=>r.person.name)).toEqual(['AFONSO','PABLO']);expect(plan).toEqual(original);
 });
});
