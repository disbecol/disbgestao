import {fixedHolidayRest} from './fixed-holidays.ts';
import type {EscalaState,MonthPlan} from './model';
import type {RestDrop} from './use-rest-board';
import {weekday} from './engine';
import {dailyPeople,fixedTeam,personAt,personAvailable} from './person-policy';
import {holidayRest} from './rest-status';
import {operationalClosed} from './staffing-policy';

// A board drop edits just the destination day. Weekly constraints remain
// reviewable issues in the draft rather than forcing a swap with a colleague.
export function assignIndividualDay(data:EscalaState,plan:MonthPlan,drop:RestDrop):MonthPlan{
 if(plan.planning_mode!=='INDIVIDUAL'||plan.status!=='DRAFT')throw Error('A escala está protegida.');
 if(drop.mode!=='REST'&&drop.mode!=='ROUTE')throw Error('Solte em Disponíveis ou De folga no dia desejado.');
 const origin=plan.days.find(d=>d.date===drop.from),destination=plan.days.find(d=>d.date===drop.to),source=personAt(origin,drop.person),current=personAt(destination,drop.person);
 if(!origin||!destination||!source||!current)throw Error('Escolha um dia deste mês com a escala da pessoa.');
 for(const [day,assignment]of [[origin,source],[destination,current]] as const){
  if(assignment.fixed_team_id&&fixedHolidayRest(data,day.date))throw Error('Equipes fixas da Matriz ficam de folga nos feriados.');
  if(day.locked||assignment.completed)throw Error('Este dia ou a situação realizada está protegido.');
  if(weekday(day.date)===0||holidayRest(data,day,'REST'))throw Error('O descanso de domingo e feriado está protegido.');
  if(operationalClosed(data.rules,day.date))throw Error('Este sábado está sem operação. Revise o fechamento nas configurações antes de escalar alguém.');
  if(!['REST','ROUTE','RESERVE'].includes(assignment.mode))throw Error('A pessoa está indisponível nesta data.');
 }
 const person=data.staff.find(p=>p.id===drop.person);
 if(!person||!personAvailable(data,person,drop.to))throw Error('A pessoa está indisponível no dia de destino.');
 if(current.mode===drop.mode||drop.mode==='ROUTE'&&current.mode==='RESERVE')throw Error('A pessoa já está nessa situação no dia escolhido.');
 const day={...destination,people:dailyPeople(destination).map(row=>row===current?{...row}:row)},assignment=personAt(day,drop.person)!;
 assignment.mode=drop.mode==='ROUTE'&&!current.fixed_team_id&&source.mode==='RESERVE'?'RESERVE':drop.mode;
 assignment.weekly_rest=drop.mode==='REST';assignment.manual=true;
 return {...plan,days:plan.days.map(d=>d===destination?day:d)};
}

// A fixed crew is an atomic edit: no one moves if a member who needs a
// change is unavailable, protected, or no longer part of this team.
export function assignFixedTeamDay(data:EscalaState,plan:MonthPlan,drop:RestDrop):MonthPlan{
 const team=drop.team;
 if(!team||!data.teams.some(t=>t.id===team&&t.active&&!t.deleted_at))throw Error('Equipe fixa não encontrada.');
 const from=plan.days.find(d=>d.date===drop.from),to=plan.days.find(d=>d.date===drop.to);
 if(!from||!to)throw Error('Escolha dois dias da escala deste mês.');
 const origin=dailyPeople(from).filter(row=>row.fixed_team_id===team),destination=dailyPeople(to).filter(row=>row.fixed_team_id===team);
 if(!destination.length||destination.length!==origin.length||destination.some(row=>fixedTeam(data,row.person.id,drop.to)!==team||!origin.some(p=>p.person.id===row.person.id)))throw Error('A composição da equipe mudou entre as datas.');
 const changing=destination.filter(row=>drop.mode==='REST'?row.mode!=='REST':!['ROUTE','RESERVE'].includes(row.mode));
 if(!changing.length)throw Error('A equipe já está nessa situação no dia escolhido.');
 return changing.reduce((next,row)=>assignIndividualDay(data,next,{...drop,person:row.person.id}),plan);
}
