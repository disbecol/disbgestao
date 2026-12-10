import {drawStart,withSavedDrawPrefix} from './draw-window.ts';
import type {EscalaState,MonthPlan} from './model';
import {ALGORITHM,generateMonth,monthDates,teamMembers} from './engine.ts';
import {refreshPlanMembers} from './composition.ts';
import {INDIVIDUAL_ALGORITHM,RestCapacityError} from './individual-engine.ts';
import {deliveryPeople,fixedTeam} from './person-policy.ts';

export function prepareEscalaDraft(state:EscalaState,plan:MonthPlan|null,preserveManualPrefix=false){
 if(!plan||plan.status!=='DRAFT')return {plan,updated:false};
 if(!preserveManualPrefix)plan=withSavedDrawPrefix(plan,state.plan);
 const from=drawStart(plan.month),previous=new Map(plan.days.filter(d=>d.date<from).map(d=>[d.date,d]));
 const next=refreshPlanMembers(state,plan),refreshed={...next,days:next.days.map(day=>previous.get(day.date)??day)};
 const algorithm=state.individual_enabled?INDIVIDUAL_ALGORITHM:ALGORITHM;
 const roster=deliveryPeople(state),changedRoster=state.individual_enabled&&plan.planning_mode==='INDIVIDUAL'&&plan.days.some(day=>day.date>=from&&!day.locked&&(roster.some(p=>!day.people?.some(a=>a.person.id===p.id))||day.people?.some(a=>!a.completed&&(!roster.some(p=>p.id===a.person.id)||a.fixed_team_id!==fixedTeam(state,a.person.id,day.date)))));
 if((from!==plan.month&&monthDates(plan.month).some(date=>date<from&&!previous.has(date)))||(plan.algorithm_version===algorithm&&!changedRoster)||(state.individual_enabled?!roster.length:state.teams.some(t=>t.active&&!t.deleted_at&&!teamMembers(state,t.id,plan.month).length)))return {plan:refreshed,updated:false};
 try{return {plan:generateMonth({...state,plan:refreshed},plan.month,plan.seed+'|'+algorithm,from).plan,updated:true,blocked:undefined};}catch(error){if(error instanceof RestCapacityError)return {plan:refreshed,updated:false,blocked:error.message};throw error;}
}
