import type {EscalaState,MonthPlan,PersonDuty} from './model';

export function intermittentRows(state:EscalaState,date:string):PersonDuty[]{
 return (state.intermittent?.people||[]).filter(p=>p.starts_on<=date).map(p=>{
  const assignment=state.intermittent?.assignments.find(a=>a.date===date&&a.person_id===p.id);
  const mode=assignment?.mode==='ROUTE'?'ROUTE':assignment?.mode==='REST'?'REST':'UNAVAILABLE';
  return {person:{id:p.id,name:p.name,job:p.role==='DRIVER'?'Motorista intermitente':'Ajudante intermitente',profile_id:null},fixed_team_id:null,intermittent:true,manual:mode!=='UNAVAILABLE',mode};
 });
}
// The report overlay must never be passed into the draw or regular MONTH_SAVE.
export function withIntermittentReportRows(state:EscalaState,plan:MonthPlan,rows:(day:MonthPlan['days'][number])=>PersonDuty[]):MonthPlan{
 return {...plan,days:plan.days.map(day=>({...day,people:[...rows(day),...intermittentRows(state,day.date)]}))};
}
