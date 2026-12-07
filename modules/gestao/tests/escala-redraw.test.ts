import {describe,it,expect} from 'vitest';
import {escalaFixture} from './escala-fixture';
import {generateMonth} from '../src/escala/engine';
import {clearDraftPlan,redrawPlan} from '../src/escala/redraw';
import {personAt} from '../src/escala/person-policy';

function individual(){const state=escalaFixture();state.individual_enabled=true;state.teams=state.teams.slice(0,2).map(t=>({...t,fixed_group:true}));state.memberships=state.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL' as const,draw_month:null}));return state;}

describe('resorteio e limpeza explícita do rascunho',()=>{
 it('mantém todos os ajustes manuais no novo sorteio, inclusive em chamadas antigas com opção false',()=>{
  const state=individual(),first=generateMonth(state,'2027-02-01','first').plan;first.days.forEach(day=>day.manual=true);const before=structuredClone(first);
  for(const base of [redrawPlan(first),redrawPlan(first,false),redrawPlan(first,true)]){
   const next=generateMonth({...state,plan:base},first.month,'second').plan;
   expect(next.days.map(day=>day.people)).toEqual(first.days.map(day=>day.people));
   expect(base).toBe(first);
  }
  expect(first).toEqual(before);
 });
 it('continua refazendo motoristas e ajudantes em dias automáticos',()=>{
  const state=individual(),first=generateMonth(state,'2027-02-01','first').plan,next=generateMonth({...state,plan:redrawPlan(first)},first.month,'second').plan;
  for(const job of ['Motorista','Ajudante']){
   const rests=(plan:typeof first)=>plan.days.flatMap(d=>d.people!.filter(p=>!p.fixed_team_id&&p.person.job===job&&p.mode==='REST').map(p=>d.date+'|'+p.person.id));
   expect(rests(next)).not.toEqual(rests(first));
  }
 });
 it('limpa distribuição e remanejamentos locais mantendo mês, revisão, equipes fixas, bloqueios e realizados',()=>{
  const state=individual(),first=generateMonth(state,'2027-02-01','first').plan;first.id='saved-month';first.revision=9;first.notes='Nota do rascunho';first.days.forEach(d=>{d.manual=true;d.notes='Nota local';});first.days[1].locked=true;
  const completed=first.days[2].people!.find(p=>!p.fixed_team_id&&p.mode==='ROUTE')!;completed.completed=true;completed.work_minutes=420;const before=structuredClone(first),stateBefore=structuredClone(state);
  const result=clearDraftPlan(state,first),cleared=result.plan;
  expect(cleared.id).toBe(first.id);expect(cleared.revision).toBe(9);expect(cleared.month).toBe(first.month);expect(cleared.seed).toBe('');expect(cleared.notes).toBe('');expect(cleared.days).toHaveLength(28);
  expect(cleared.days[1]).toEqual(first.days[1]);expect(personAt(cleared.days[2],completed.person.id)).toEqual(completed);expect(cleared.days[2].notes).toBe('Nota local');
  for(const [i,day]of cleared.days.entries())if(i!==1){expect(day.manual).toBe(false);if(i!==2)expect(day.notes).toBe('');expect(day.people!.every(p=>p.fixed_team_id||p.completed)).toBe(true);expect(day.duties).toHaveLength(2);}
  expect(result.protectedDays).toBe(1);expect(result.protectedAssignments).toBe(30+27*6+1);expect(first).toEqual(before);expect(state).toEqual(stateBefore);
  const next=generateMonth({...state,plan:cleared},cleared.month,'after-clear').plan;expect(next.days.every(d=>d.people!.length===30)).toBe(true);expect(personAt(next.days[2],completed.person.id)).toEqual(completed);expect(next.days[1]).toEqual(first.days[1]);
 });
 it('deixa vazio um rascunho sem fixos e não reaproveita seus ajustes ao gerar novamente',()=>{
  const state=escalaFixture();state.individual_enabled=true;state.memberships=[];state.teams=[];const first=generateMonth(state,'2027-02-01','first').plan;first.days.forEach(d=>d.manual=true);
  const result=clearDraftPlan(state,first);expect(result.protectedAssignments).toBe(0);expect(result.protectedDays).toBe(0);expect(result.plan.days.every(d=>!d.people?.length&&!d.duties.length&&!d.manual)).toBe(true);
  const next=generateMonth({...state,plan:result.plan},first.month,'second').plan;expect(next.days.every(d=>d.people?.length===30)).toBe(true);
 });
 it('no modo por equipes preserva realizadas e equipes manuais, sem alterar cadastros',()=>{
  const state=escalaFixture();state.memberships.filter(m=>m.team_id==='team-1').forEach(m=>{m.origin='MANUAL';});const first=generateMonth(state,'2027-02-01','first').plan;first.days[0].duties[2].completed=true;first.days[0].notes='Rota realizada';first.days[1].locked=true;const before=structuredClone(state),result=clearDraftPlan(state,first);
  expect(result.plan.days[0].duties.map(d=>d.team_id)).toEqual(['team-1','team-3']);expect(result.plan.days[0].duties[1]).toEqual(first.days[0].duties[2]);expect(result.plan.days[0].notes).toBe('Rota realizada');expect(result.plan.days[1]).toEqual(first.days[1]);expect(result.plan.days[2].duties.map(d=>d.team_id)).toEqual(['team-1']);expect(state).toEqual(before);
 });
 it('leva realizações de um calendário legado para a base individual da próxima geração',()=>{
  const state=escalaFixture(),first=generateMonth(state,'2027-02-01','legacy').plan,completed=first.days[0].duties[2];completed.completed=true;completed.work_minutes=420;state.individual_enabled=true;
  const cleared=clearDraftPlan(state,first).plan;
  for(const member of completed.members)expect(personAt(cleared.days[0],member.id)).toMatchObject({person:member,mode:completed.mode,completed:true,work_minutes:420});
  const next=generateMonth({...state,plan:cleared},first.month,'individual').plan;
  for(const member of completed.members)expect(personAt(next.days[0],member.id)).toEqual(personAt(cleared.days[0],member.id));
 });
 it('recusa limpar ou ressortear escalas aprovadas e bloqueadas',()=>{
  const state=individual(),plan=generateMonth(state,'2027-02-01','first').plan;
  for(const status of ['APPROVED','LOCKED'] as const){const protectedPlan={...plan,status};expect(()=>clearDraftPlan(state,protectedPlan)).toThrow(/Desbloqueie/);expect(()=>redrawPlan(protectedPlan)).toThrow(/Desbloqueie/);}
  expect(redrawPlan(null)).toBeNull();
 });
});
