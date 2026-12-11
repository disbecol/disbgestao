import {fixedHolidayRest} from './fixed-holidays.ts';
import type {EscalaState,Issue,PersonDuty,PlanDay} from './model';
import {monthDates,plusDays,weekday} from './engine.ts';
import {fixedTeam,personAt,personAvailable} from './person-policy.ts';
import {operationalClosed} from './staffing-policy.ts';
import {vacationAt} from './vacation-policy.ts';

export function mandatoryRest(state:EscalaState,date:string,id:string,row?:PersonDuty){
 return weekday(date)===0||operationalClosed(state.rules,date)||
  state.holidays.some(h=>h.date===date&&h.enabled&&h.kind!=='OPTIONAL'&&!h.operates)||
  (weekday(date)===6||fixedHolidayRest(state,date))&&!!(row?.fixed_team_id||fixedTeam(state,id,date));
}

// Unknown adjacent days contribute only registered closures, Sundays and fixed
// Saturdays. A missing future calendar must never invent an ordinary rest day.
export function baselineMode(state:EscalaState,date:string,id:string):PersonDuty['mode']|undefined{
 const person=state.staff.find(p=>p.id===id);
 if(weekday(date)===0)return 'REST';
 if(!person||!personAvailable(state,person,date))return 'UNAVAILABLE';
 return mandatoryRest(state,date,id)?'REST':'ROUTE';
}

export function extendsRestSequence(date:string,modeAt:(date:string)=>PersonDuty['mode']|undefined){
 if(modeAt(date)==='REST')return false;
 for(let offset=-2;offset<=0;offset++){
  const window=Array.from({length:3},(_,n)=>plusDays(date,offset+n));
  if(window.every(d=>d===date||modeAt(d)==='REST'))return true;
 }
 return false;
}

export function restSequenceIssues(state:EscalaState,month:string,known:Map<string,PlanDay>):Issue[]{
 const last=monthDates(month).at(-1)!,issues:Issue[]=[],ids=new Set([...known.values()].flatMap(d=>d.people?.map(p=>p.person.id)||[]));
 for(const id of ids){
  let run:string[]=[];
  const finish=()=>{
   if(run.length>=3&&run.some(d=>d>=month&&d<=last)&&run.some(d=>!mandatoryRest(state,d,id,personAt(known.get(d),id)))){
    const first=run[0],end=run.at(-1)!,person=run.map(d=>personAt(known.get(d),id)).find(Boolean)?.person;
    issues.push({code:'CONSECUTIVE_REST',severity:'ERROR',date:run.find(d=>d>=month&&d<=last),message:(person?.name||'Colaborador')+': '+run.length+' dias seguidos de descanso, de '+first.split('-').reverse().join('/')+' a '+end.split('-').reverse().join('/')+'. Redistribua as folgas para evitar três dias consecutivos; preserve domingos e fechamentos.'});
   }
   run=[];
  };
  for(let date=plusDays(month,-2);date<=plusDays(last,2);date=plusDays(date,1)){
   const mode=vacationAt(state.staff.find(p=>p.id===id),date)?'UNAVAILABLE':personAt(known.get(date),id)?.mode??baselineMode(state,date,id);
   if(mode==='REST')run.push(date);else finish();
  }
  finish();
 }
 return issues;
}
