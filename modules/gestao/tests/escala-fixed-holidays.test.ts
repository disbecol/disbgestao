import {describe,it,expect} from 'vitest';
import {escalaFixture} from './escala-fixture';
import {generateMonth,preservedMode,weekday} from '../src/escala/engine';
import {personAvailabilityKind} from '../src/escala/rest-status';
import {deliveryPdfData} from '../src/escala/share-pdf';
import {intermittentRows} from '../src/escala/intermittent';
import {assignIndividualDay} from '../src/escala/day-assignment';
import {weeklyRest} from '../src/escala/legal-policy';
function fixture(unit='Matriz Caicó'){
 const s=escalaFixture();s.individual_enabled=true;s.rules.unit=unit;s.teams=s.teams.slice(0,2).map(t=>({...t,fixed_group:true}));s.memberships=s.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL' as const,draw_month:null}));
 s.holidays=[{id:'h',date:'2027-02-10',name:'Feriado de teste',kind:'MUNICIPAL',enabled:true,operates:true,automatic:false,previous_saturday:true,confirmed:true,source_url:'',revision:1}];return s;
}
describe('feriados das equipes fixas da Matriz e sábados fechados',()=>{
 for(const unit of ['Matriz Caicó','Filial Pau dos Ferros'])it(unit+': libera fixos no feriado com operação e classifica a folga no calendário/PDF',()=>{
  const s=fixture(unit),{plan,issues}=generateMonth(s,'2027-02-01','operating-holiday'),day=plan.days.find(d=>d.date==='2027-02-10')!,fixed=day.people!.filter(p=>p.fixed_team_id);expect(fixed).toHaveLength(6);expect(fixed.every(p=>p.mode==='REST')).toBe(true);expect(day.people!.some(p=>!p.fixed_team_id&&p.mode==='ROUTE')).toBe(true);expect(issues.filter(i=>i.code==='FIXED_TEAM_SCHEDULE')).toEqual([]);
  expect(personAvailabilityKind(s,day,fixed[0])).toBe('holiday-rest');expect(weeklyRest(s,day.date,fixed[0])).toBe(false);expect(deliveryPdfData(s,plan,unit).days.find(d=>d.date===day.date)!.entries[fixed[0].person.id].mode).toBe('HOLIDAY');expect(()=>assignIndividualDay(s,plan,{person:fixed[0].person.id,from:day.date,to:day.date,mode:'ROUTE'})).toThrow(/feriados/);
 });
 it('novo sorteio corrige trabalho manual de fixo em feriado, preservando trabalho realizado e dias bloqueados',()=>{
  const s=fixture(),plan=generateMonth(s,'2027-02-01','original').plan;s.plan=plan;const day=plan.days.find(d=>d.date==='2027-02-10')!,rows=day.people!.filter(p=>p.fixed_team_id);rows[0].mode='ROUTE';rows[0].manual=true;rows[1].mode='ROUTE';rows[1].completed=true;const next=generateMonth(s,plan.month,'again').plan;expect(next.days.find(d=>d.date===day.date)!.people!.find(p=>p.person.id===rows[0].person.id)!.mode).toBe('REST');expect(next.days.find(d=>d.date===day.date)!.people!.find(p=>p.person.id===rows[1].person.id)).toEqual(rows[1]);day.locked=true;expect(generateMonth(s,plan.month,'locked').plan.days.find(d=>d.date===day.date)!.people).toEqual(day.people);
 });
 it('não amplia a regra para outra unidade nem transforma data desabilitada ou ponto facultativo em folga fixa',()=>{
  const branch=fixture('Unidade fictícia');expect(preservedMode(branch,branch.teams[0],'2027-02-10')).toBe('ROUTE');const s=fixture();s.holidays[0].enabled=false;expect(preservedMode(s,s.teams[0],'2027-02-10')).toBe('ROUTE');s.holidays[0].enabled=true;s.holidays[0].kind='OPTIONAL';expect(preservedMode(s,s.teams[0],'2027-02-10')).toBe('ROUTE');
 });
 it('sábado fechado sobrepõe programação antiga de intermitentes, sem fechar o sábado com adiantamento',()=>{
  const s=fixture();s.rules.daily_staffing={mode:'REST',weekdays:{},dates:{},closed_saturdays:['2027-01-09']};s.intermittent={people:[{id:'aparecido',name:'APARECIDO',role:'DRIVER',starts_on:'2026-12-14'}],assignments:[{person_id:'aparecido',date:'2027-01-09',mode:'ROUTE',revision:1},{person_id:'aparecido',date:'2026-12-26',mode:'ROUTE',revision:1}]};expect(intermittentRows(s,'2027-01-09')[0].mode).toBe('REST');expect(intermittentRows(s,'2026-12-26')[0].mode).toBe('ROUTE');expect(weekday('2027-01-09')).toBe(6);
 });
});
