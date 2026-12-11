import type {EscalaState,MonthPlan,PersonDuty} from './model';
import {weekday} from './engine.ts';
import {operationalClosed} from './staffing-policy.ts';

export function intermittentRows(state:EscalaState,date:string):PersonDuty[]{
 return (state.intermittent?.people||[]).filter(p=>p.starts_on<=date).map(p=>{
  const assignment=state.intermittent?.assignments.find(a=>a.date===date&&a.person_id===p.id);
  const transfer=p.kind==='TRANSFER',closed=weekday(date)===0||operationalClosed(state.rules,date)||state.holidays.some(h=>h.enabled&&h.kind!=='OPTIONAL'&&!h.operates&&h.date===date);
  const selected=closed&&(transfer||weekday(date)!==0)?'REST':assignment?.mode??(transfer?(weekday(date)===6?'REST':'ROUTE'):'UNASSIGNED');
  const mode=selected==='ROUTE'?'ROUTE':selected==='REST'?'REST':'UNAVAILABLE';
  return {person:{id:p.id,name:p.name,job:transfer?'Motorista transferidor':p.role==='DRIVER'?'Motorista intermitente':'Ajudante intermitente',profile_id:null},fixed_team_id:null,intermittent:true,transfer,manual:mode!=='UNAVAILABLE',mode};
 });
}
// The report overlay must never be passed into the draw or regular MONTH_SAVE.
export function withIntermittentReportRows(state:EscalaState,plan:MonthPlan,rows:(day:MonthPlan['days'][number])=>PersonDuty[]):MonthPlan{
 return {...plan,days:plan.days.map(day=>({...day,people:[...rows(day),...intermittentRows(state,day.date)]}))};
}
