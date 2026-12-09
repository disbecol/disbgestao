import {drawStart} from './draw-window';
import type {EscalaState,MonthPlan} from './model';
import {manualCrew} from './crew-policy';
import {dailyPeople,fixedTeam} from './person-policy';
import {specialSaturday,weekday} from './engine';

// Compatibility with older callers: a redraw always preserves manual edits.
// Starting over is a separate, explicit clear action rather than a draw option.
export function redrawPlan(plan:MonthPlan|null,_preserveManual=true):MonthPlan|null{
 if(plan&&plan.status!=='DRAFT')throw Error('Desbloqueie a escala antes de sortear novamente.');
 return plan;
}

export type ClearedDraft={plan:MonthPlan;protectedDays:number;protectedAssignments:number};
export function clearDraftPlan(state:EscalaState,plan:MonthPlan):ClearedDraft{
 if(plan.status!=='DRAFT')throw Error('Desbloqueie a escala antes de limpar o rascunho.');
 const next=structuredClone(plan),individual=plan.planning_mode==='INDIVIDUAL'||!!state.individual_enabled;
 let protectedDays=0,protectedAssignments=0;
 next.seed='';next.notes='';next.approved_at=null;next.approved_by=null;
 next.days=next.days.map(day=>{
  if(day.locked||day.date<drawStart(plan.month)){protectedDays++;protectedAssignments+=individual?dailyPeople(day).length:day.duties.length;return day;}
  const people=(individual?dailyPeople(day):day.people||[]).filter(row=>row.completed||!!fixedTeam(state,row.person.id,day.date));
  const duties=day.duties.filter(duty=>duty.completed||manualCrew(state,duty.team_id,plan.month));
  protectedAssignments+=individual?people.length:duties.length;
  const completed=people.some(row=>row.completed)||duties.some(duty=>duty.completed),holiday=state.holidays.find(h=>h.enabled&&h.kind!=='OPTIONAL'&&h.date===day.date),dow=weekday(day.date);
  return {...day,manual:false,notes:completed?day.notes:'',required:dow>0&&dow<6&&(!holiday||holiday.operates)?state.rules.weekday_routes:0,confirmed:completed?day.confirmed:!holiday?.operates&&!specialSaturday(state,day.date).length,duties,...(individual||day.people?{people}:{})};
 });
 return {plan:next,protectedDays,protectedAssignments};
}
