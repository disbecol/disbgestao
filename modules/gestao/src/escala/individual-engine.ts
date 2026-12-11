import {fixedHolidayRest} from './fixed-holidays.ts';
import {vacationAt,vacationLabel} from './vacation-policy.ts';
import type {EscalaState,Issue,MonthPlan,PersonDuty,PlanDay,Staff} from './model';
import {monthDates,plusDays,weekday,teamMembers,preservedMode,legalWeeklyMinutes} from './engine.ts';
import {dailyPeople,deliveryPeople,fixedTeam,personAt,personAvailable,personRole} from './person-policy.ts';
import {restLedger} from './fairness.ts';
import {weeklyRest,legalRuleIssues} from './legal-policy.ts';
import {assignRest,balanceRestWeek,type RestChoice} from './rest-assignment.ts';
import {staffingGoal,restGoal,operationalClosed,closedWeekSaturday,type DailyStaffing} from './staffing-policy.ts';
import {baselineMode,extendsRestSequence,restSequenceIssues} from './rest-sequences.ts';
export const INDIVIDUAL_ALGORITHM='escala-individual-8-strict-rest-targets';
type RestRole='DRIVER'|'HELPER';
type RestIncrease={date:string;role:RestRole;before:number;after:number};
export class RestCapacityError extends Error {
 readonly week:string;readonly role:'DRIVER'|'HELPER';readonly missing:number;readonly increases:readonly RestIncrease[];
 constructor(week:string,role:'DRIVER'|'HELPER',missing:number,increases:readonly RestIncrease[]=[]){super('Semana de '+week.split('-').reverse().join('/')+': faltam '+missing+' vaga(s) de folga para '+(role==='DRIVER'?'motoristas':'ajudantes')+' sem exceder as quantidades configuradas nem formar três descansos seguidos. Revise as quantidades em Configurações → Ajustes para datas específicas. Não foi criada uma nova distribuição; os ajustes atuais foram mantidos.');this.name='RestCapacityError';this.week=week;this.role=role;this.missing=missing;this.increases=increases;}
}
const startWeek=(date:string)=>plusDays(date,-((weekday(date)+6)%7));
const works=(d:PersonDuty|undefined)=>d?.mode==='ROUTE'||d?.mode==='RESERVE';
const closed=(s:EscalaState,date:string)=>operationalClosed(s.rules,date)||s.holidays.some(h=>h.date===date&&h.enabled&&h.kind!=='OPTIONAL'&&!h.operates);
function tie(seed:string,value:string){let n=2166136261;for(const c of seed+'|'+value)n=Math.imul(n^c.charCodeAt(0),16777619);return (n>>>0)%17;}
export function generateIndividualMonth(state:EscalaState,month:string,seed:string,balance?:{weeks:ReadonlySet<string>;reference:MonthPlan},from=month,allowPartialDraft=false){
 if(state.plan&&state.plan.status!=='DRAFT')throw Error('Desbloqueie a escala aprovada antes de realizar outro sorteio.');
 const roster=deliveryPeople(state),dates=monthDates(month),end=dates.at(-1)!,known=new Map([...(state.rotation_history||[]),...state.history,...(state.adjacent_days||[])].filter(d=>d.date<month||d.date>end).map(d=>[d.date,d])),stored=new Map((state.plan?.days||[]).map(d=>[d.date,d])),days:PlanDay[]=[];
 for(const date of dates.filter(date=>date<from)){
  const prior=stored.get(date);
  if(!prior)throw Error('Carregue a escala já registrada até 13/12 antes de sortear a partir de 14/12.');
  const kept=structuredClone(prior);days.push(kept);known.set(date,kept);
 }
 const ledger=restLedger(state,[...known.values()].filter(d=>d.date<from).sort((a,b)=>a.date.localeCompare(b.date)));
 const teamIds=state.teams.filter(t=>t.active&&!t.deleted_at&&(t.fixed_group||state.memberships.some(m=>m.team_id===t.id&&m.origin==='MANUAL'))).map(t=>t.id);
 for(let start=startWeek(from);start<=end;start=plusDays(start,7)){
  const week=Array.from({length:7},(_,n)=>plusDays(start,n)),peopleByDay=new Map<string,PersonDuty[]>(),protectedPeople=new Set<string>();
  for(const date of week){const prior=known.get(date),original=stored.get(date);
   if(original?.locked){const people=structuredClone(dailyPeople(original));for(const p of people)protectedPeople.add(date+'|'+p.person.id);peopleByDay.set(date,people);continue;}
   const people=roster.map(p=>{const old=personAt(original,p.id),historical=personAt(prior,p.id);if((date<month||date>end)&&historical){protectedPeople.add(date+'|'+p.id);return structuredClone(historical);}const fixed=fixedTeam(state,p.id,date),dow=weekday(date),mode=dow===0?'REST':!personAvailable(state,p,date)?'UNAVAILABLE':closed(state,date)||fixed&&(dow===6||fixedHolidayRest(state,date))?'REST':'ROUTE';
    if(fixed&&fixedHolidayRest(state,date)&&old&&!old.completed)return {...structuredClone(old),fixed_team_id:fixed,mode,weekly_rest:dow===0||dow===6} as PersonDuty;
    // An explicitly closed Saturday establishes a complete Mon-Fri week.
    // Apply it only during a requested redraw; locked/actual history stays intact.
    if(original&&old&&!old.completed&&closedWeekSaturday(state.rules,date)){
     return {...structuredClone(old),fixed_team_id:fixed,mode,weekly_rest:mode==='REST'&&(dow===0||dow===6)} as PersonDuty;
    }
    if(original&&(original.locked||original.manual||old?.manual||old?.completed)&&old){protectedPeople.add(date+'|'+p.id);const copy=structuredClone(old);if(!old.completed&&!original.locked){copy.fixed_team_id=fixed;if(dow===0)copy.mode='REST';}return copy;}
    return {person:{id:p.id,name:p.name,job:p.job,profile_id:p.profile_id},fixed_team_id:fixed,mode,completed:false,weekly_rest:mode==='REST'&&(dow===0||dow===6)} as PersonDuty;
   });for(const old of original?dailyPeople(original):[])if(old.completed&&!people.some(p=>p.person.id===old.person.id))people.push(structuredClone(old));peopleByDay.set(date,people);
  }
  for(const role of ['DRIVER','HELPER'] as const){
   const capacity=role==='DRIVER'?1:2,pool=roster.filter(p=>personRole(p.job)===role&&!week.some(d=>fixedTeam(state,p.id,d))),limits=Array.from({length:5},(_,i)=>{const people=peopleByDay.get(week[i])||[],goal=staffingGoal(state.rules,week[i],role),offTarget=restGoal(state.rules,week[i],role),resting=people.filter(a=>pool.some(p=>p.id===a.person.id&&personAvailable(state,p,week[i]))&&weeklyRest(state,week[i],a)).length;return Math.max(0,offTarget!=null?offTarget-resting:goal==null?capacity-resting:people.filter(a=>personRole(a.person.job)===role&&works(a)).length-goal);});
   const choices:RestChoice[]=pool.flatMap(p=>{
    if(week.slice(0,6).some(d=>weeklyRest(state,d,d<month?personAt(known.get(d),p.id):peopleByDay.get(d)?.find(a=>a.person.id===p.id))))return [];
    const modeAt=(date:string)=>vacationAt(p,date)?'UNAVAILABLE':peopleByDay.get(date)?.find(a=>a.person.id===p.id)?.mode??personAt(known.get(date),p.id)?.mode??(stored.get(date)?.locked||stored.get(date)?.manual||personAt(stored.get(date),p.id)?.manual||personAt(stored.get(date),p.id)?.completed?personAt(stored.get(date),p.id)?.mode:undefined)??baselineMode(state,date,p.id);
    // Do not consume the only rest available next week: a Saturday off would
    // make its sole eligible Monday unsafe. Future manual work is immutable.
    const needsNextMonday=()=>{
     const next=Array.from({length:6},(_,i)=>plusDays(week[5],i+2));
     const protectedAt=(date:string)=>known.has(date)||stored.get(date)?.locked||stored.get(date)?.manual||personAt(stored.get(date),p.id)?.manual||personAt(stored.get(date),p.id)?.completed;
     if(next.some(date=>weeklyRest(state,date,protectedAt(date)?personAt(known.get(date)??stored.get(date),p.id):{person:{id:p.id,name:p.name,job:p.job,profile_id:p.profile_id},fixed_team_id:fixedTeam(state,p.id,date),mode:baselineMode(state,date,p.id)!,weekly_rest:weekday(date)===6})))return false;
     const hasCapacity=(date:string)=>{
      if(weekday(date)===6)return true;
      const future=roster.filter(other=>personRole(other.job)===role).map(other=>{
       const row=personAt(known.get(date),other.id)??personAt(stored.get(date),other.id),saved=known.has(date)||stored.get(date)?.locked||stored.get(date)?.manual||row?.manual||row?.completed;
       return {person:other,fixed_team_id:fixedTeam(state,other.id,date),mode:saved&&row?row.mode:baselineMode(state,date,other.id)};
      });
      const resting=future.filter(row=>!row.fixed_team_id&&row.mode==='REST'&&personAvailable(state,row.person,date)).length,target=restGoal(state.rules,date,role),goal=staffingGoal(state.rules,date,role);
      return target!=null?target>resting:goal==null?capacity>resting:future.filter(row=>row.mode==='ROUTE'||row.mode==='RESERVE').length>goal;
     };
     const eligible=next.filter(date=>!protectedAt(date)&&personAvailable(state,p,date)&&(!closed(state,date)||weekday(date)===6)&&hasCapacity(date)&&!extendsRestSequence(date,modeAt));
     return eligible.length===1&&eligible[0]===next[0];
    };
    const allowed=week.slice(0,6).flatMap((date,index)=>{const assignment=peopleByDay.get(date)!.find(a=>a.person.id===p.id)!;if(date<month||closed(state,date)&&weekday(date)!==6||protectedPeople.has(date+'|'+p.id)||assignment.mode==='UNAVAILABLE'||!personAvailable(state,p,date)||extendsRestSequence(date,modeAt)||index===5&&needsNextMonday())return [];const dow=index+1,score=ledger.score([p.id],dow),privileged=dow===1||dow===6;return [{day:dow,cost:(privileged?(2*score.privileged+1)*10000:0)+(privileged?(dow===1?score.mondays:score.saturdays)*100:score.same*20)+tie(seed,start+'|'+p.id+'|'+dow)}];});return allowed.length?[{id:p.id,days:allowed}]:[];
   });
   const maxWeekday=assignRest(choices.map(p=>({...p,days:p.days.filter(d=>d.day<6).map(d=>({...d,cost:0}))})),[...limits,0]).flow;
   const saturdayGoal=staffingGoal(state.rules,week[5],role),saturdayLimit=saturdayGoal==null?choices.length:Math.max(0,(peopleByDay.get(week[5])||[]).filter(a=>personRole(a.person.job)===role&&works(a)).length-saturdayGoal);
   let result=assignRest(choices,[...limits,Math.min(choices.length-maxWeekday,saturdayLimit)]);
   // A protected Saturday or absence may make maximum weekday coverage
   // infeasible. Keep daily limits and report anyone without a possible rest.
   if(result.flow<choices.length)result=assignRest(choices,[...limits,saturdayLimit]);
   // If staffing and weekly rest are incompatible, keep the weekly rest and
   // flag the staffing shortfall for review rather than silently overworking.
   if(result.flow<choices.length)result=assignRest(choices,[...limits,choices.length]);
   if(balance?.weeks.has(start)){
    const saturday=balance.reference.days.find(day=>day.date===week[5]);
    const eligible=week.slice(0,5).map(date=>date>=month&&date<=end&&!closed(state,date)&&!closedWeekSaturday(state.rules,date));
    if(saturday&&eligible.some(Boolean)){
     const countRest=(date:string,rows:PersonDuty[])=>rows.filter(d=>!d.fixed_team_id&&personRole(d.person.job)===role&&weeklyRest(state,date,d)).length;
     const fixed=week.slice(0,5).map(date=>countRest(date,peopleByDay.get(date)||[]));
     const saturdayCount=countRest(week[5],dailyPeople(saturday))-countRest(week[5],peopleByDay.get(week[5])||[]);
     // Keep duties outside the editable weekdays unchanged.
     const candidates=choices.map(p=>({...p,days:p.days.filter(d=>d.day===6||eligible[d.day-1])}));
     const even=balanceRestWeek(candidates,fixed,eligible,saturdayCount);
     if(even)result=even;
    }
   }
   // Configured weekday quantities are hard limits. A failed draw must keep
   // the previous draft and request date-specific adjustments, never overflow.
   if(result.flow<choices.length&&!allowPartialDraft){
    const eligible=week.slice(0,5).flatMap((date,i)=>date>=month&&date<=end&&!closed(state,date)&&!closedWeekSaturday(state.rules,date)?[i+1]:[]);
    const preview=state.rules.daily_staffing?.mode==='REST'&&eligible.length
     ?assignRest(choices,[...limits,choices.length],eligible):null;
    const increases:RestIncrease[]=preview?.flow===choices.length?[...preview.extra].flatMap(([dow,extra])=>{
     const date=week[dow-1],before=restGoal(state.rules,date,role)??capacity;
     const after=before+extra;
     return after<=1000?[{date,role,before,after}]:[];
    }):[];
    throw new RestCapacityError(start,role,choices.length-result.flow,increases);
   }
   for(const [id,dow]of result.assignments){const date=week[dow-1],assignment=peopleByDay.get(date)!.find(p=>p.person.id===id)!;assignment.mode='REST';assignment.weekly_rest=true;}
  }
  for(const date of week.filter(d=>d>=month&&d<=end)){
   const original=stored.get(date),holiday=state.holidays.find(h=>h.date===date&&h.enabled&&h.kind!=='OPTIONAL'),people=peopleByDay.get(date)!;
   const day:PlanDay={date,kind:holiday?'HOLIDAY':weekday(date)===0?'SUNDAY':weekday(date)===6?'SATURDAY':'NORMAL',required:weekday(date)>0&&weekday(date)<6&&!closed(state,date)?state.rules.weekday_routes:0,notes:original?.notes||'',confirmed:original?.confirmed??true,locked:original?.locked||false,manual:original?.manual||false,people,duties:teamIds.map(id=>({team_id:id,mode:preservedMode(state,state.teams.find(t=>t.id===id)!,date),truck_id:null,members:teamMembers(state,id,date)}))};
   days.push(day);known.set(date,day);ledger.remember(day);
  }
 }
 const plan:MonthPlan={id:state.plan?.id||'',month,status:'DRAFT',planning_mode:'INDIVIDUAL',revision:state.plan?.revision||0,seed,algorithm_version:INDIVIDUAL_ALGORITHM,notes:state.plan?.notes||'',approved_at:null,approved_by:null,days};
 const reconciled:Issue[]=plan.days.flatMap(day=>dailyPeople(day).flatMap(row=>{
  const old=personAt(stored.get(day.date),row.person.id);
  return old?.manual&&!old.completed&&!day.locked&&old.mode!==row.mode&&closedWeekSaturday(state.rules,day.date)?[{code:'MANUAL_RECONCILED',severity:'WARN' as const,date:day.date,message:row.person.name+': ajuste manual revisto no novo rascunho porque o sábado desta semana está sem operação. Confira o dia.'}]:[];
 }));
 return {plan,issues:[...validateIndividualPlan(state,plan),...reconciled]};
}
export function validateIndividualPlan(state:EscalaState,plan:MonthPlan):Issue[]{
 const issues:Issue[]=legalRuleIssues(state.rules),add=(code:string,message:string,date?:string)=>issues.push({code,message,date,severity:'ERROR'}),roster=deliveryPeople(state),known=new Map([...(state.rotation_history||[]),...state.history,...(state.adjacent_days||[]),...plan.days].map(d=>[d.date,d])),rules=state.rules;
 if(!rules.collective_reference||!rules.reviewed_on)add('RULES_REVIEW','Revise as regras de jornada antes de aprovar.');
 if(rules.work_minutes>rules.daily_limit+rules.overtime_minutes||rules.break_minutes<60||rules.start_minute+rules.work_minutes+rules.break_minutes>1440||1440-rules.work_minutes-rules.break_minutes<rules.min_rest_minutes)add('WORK_RULES','Revise a jornada, o almoço e o intervalo entre jornadas.');
 if(rules.max_week_days>5||!rules.sunday_rest)add('REST_RULES','Use no máximo cinco dias de trabalho e descanso aos domingos.');
 for(const day of plan.days){
  const rows=dailyPeople(day),ids=new Set<string>();for(const row of rows){if(ids.has(row.person.id))add('DUPLICATE_STAFF','Colaborador repetido no mesmo dia.',day.date);ids.add(row.person.id);const person=state.staff.find(p=>p.id===row.person.id);if(weekday(day.date)===0&&works(row))add('SUNDAY','Todos devem folgar no domingo.',day.date);const vacation=vacationAt(person,day.date);if(person&&works(row)&&vacation)add('VACATION_WORK',person.name+': '+vacationLabel(vacation).toLocaleLowerCase('pt-BR')+' nesta data. Revise a escala ou o período cadastrado.',day.date);else if(person&&works(row)&&!personAvailable(state,person,day.date))add('UNAVAILABLE',person.name+': indisponível nesta data.',day.date);if(row.fixed_team_id&&!row.completed){const expected=weekday(day.date)===0?'REST':person&&!personAvailable(state,person,day.date)?'UNAVAILABLE':weekday(day.date)===6||closed(state,day.date)||fixedHolidayRest(state,day.date)?'REST':'ROUTE';if(!vacation&&row.mode!==expected){if(row.manual&&['ROUTE','REST'].includes(row.mode)&&['ROUTE','REST'].includes(expected))add('FIXED_TEAM_SCHEDULE',row.person.name+': ajuste manual fora da folga fixa de sábado e domingo.',day.date);else add('FIXED_TEAM_SCHEDULE',row.person.name+': equipe fixa trabalha de segunda a sexta e folga sábado e domingo.',day.date);}}}
  if(operationalClosed(rules,day.date)&&rows.some(works))add('CLOSED_SATURDAY','Sábado sem operação: remova os colaboradores escalados ou revise o fechamento nas configurações.',day.date);
  if(roster.some(p=>!ids.has(p.id)))add('MISSING_PERSON','Há colaboradores sem situação definida nesta data.',day.date);
  if(weekday(day.date)>0&&!closed(state,day.date))for(const role of ['DRIVER','HELPER'] as const){const group=rows.filter(p=>personRole(p.person.job)===role),count=group.filter(p=>!p.fixed_team_id&&p.mode==='REST'&&roster.some(person=>person.id===p.person.id&&personAvailable(state,person,day.date))).length,available=group.filter(works).length,goal=staffingGoal(rules,day.date,role),offTarget=restGoal(rules,day.date,role),label=role==='DRIVER'?'motoristas':'ajudantes';if(offTarget!=null){if(count<offTarget)add('REST_TARGET_SHORTAGE','Folgas de '+label+': '+count+' de folga; configurado '+offTarget+'. Faltam '+(offTarget-count)+'.',day.date);else if(count>offTarget)add('REST_TARGET_SURPLUS','Folgas de '+label+': '+count+' de folga; configurado '+offTarget+'. Excedem '+(count-offTarget)+'.',day.date);}else if(goal==null){if(weekday(day.date)<6&&!closedWeekSaturday(rules,day.date)&&count>(role==='DRIVER'?1:2))add('REST_CAPACITY','Há '+count+' '+label+' de folga neste dia; o limite diário é '+(role==='DRIVER'?1:2)+'. Revise a distribuição.',day.date);}else if(available<goal)add('QLP_SHORTAGE','QLP de '+label+': '+available+' disponíveis; configurado '+goal+'. Faltam '+(goal-available)+'.',day.date);else if(available>goal)issues.push({code:'QLP_SURPLUS',message:'QLP de '+label+': '+available+' disponíveis; configurado '+goal+'. Revise a distribuição das folgas.',date:day.date,severity:'WARN'});}
  if(rules.weekly_minutes>legalWeeklyMinutes(day.date))add('LEGAL_TRANSITION','Revise o limite semanal vigente nas configurações.',day.date);
 }
 for(const p of roster)for(let start=startWeek(plan.month);start<=plan.days.at(-1)!.date;start=plusDays(start,7)){
  const week=Array.from({length:7},(_,i)=>({date:plusDays(start,i),duty:personAt(known.get(plusDays(start,i)),p.id)})),present=week.filter(d=>d.duty),off=present.filter(d=>d.duty?.mode==='REST'&&!vacationAt(p,d.date)),worked=present.filter(d=>works(d.duty)),ordinary=off.filter(d=>weekday(d.date)>0&&weeklyRest(state,d.date,d.duty)),weeklyOff=off.filter(d=>weeklyRest(state,d.date,d.duty));
  if(present.length===7&&!week.some(d=>vacationAt(p,d.date))&&!present.some(d=>d.duty?.mode==='UNAVAILABLE')&&weeklyOff.length<2)add('PERSON_WEEKLY_REST',p.name+': tem apenas '+weeklyOff.length+' folga'+(weeklyOff.length===1?'':'s')+' na semana de '+start.split('-').reverse().join('/')+' a '+week[6].date.split('-').reverse().join('/')+'. Ajuste para garantir duas folgas.',week[6].date);
  if(!week.some(d=>d.duty?.fixed_team_id)&&ordinary.some(d=>weekday(d.date)<6)&&ordinary.some(d=>weekday(d.date)===6))add('DOUBLE_REST',p.name+': quem folga na semana deve estar disponível no sábado.',week[5].date);
  if(!week.some(d=>d.duty?.fixed_team_id)&&ordinary.length>1)add('DOUBLE_REST',p.name+': tem '+ordinary.length+' folgas entre segunda e sábado na semana de '+start.split('-').reverse().join('/')+'. Revise as folgas extras.',week[5].date);
  if(worked.length>5||worked.reduce((sum,d)=>sum+(d.duty?.work_minutes??rules.work_minutes),0)>rules.weekly_minutes+rules.overtime_minutes*worked.length)add('PERSON_WEEKLY',p.name+': dias ou horas de trabalho acima do limite semanal.',week[6].date);
 }
 issues.push(...restSequenceIssues(state,plan.month,known));
 return issues;
}

// Work on a copy. Do not offer an adjustment unless the normal (strict)
// generator accepts it with the same seed and without new rest conflicts.
export function previewRestAdjustment(state:EscalaState,month:string,seed:string,from=month){
 const original=state.rules.daily_staffing;
 if(original?.mode!=='REST')return null;
 const rules:DailyStaffing=structuredClone(original);
 const changes=new Map<string,RestIncrease>();
 function revise(change:RestIncrease){
  const key=change.role==='DRIVER'?'drivers':'helpers',id=change.date+'|'+key;
  const before=changes.get(id)?.before??change.before;
  rules.dates[change.date]={...rules.dates[change.date],[key]:change.after};
  changes.set(id,{...change,before});
 }
 function finish(dailyStaffing:DailyStaffing,edits:RestIncrease[],result:ReturnType<typeof generateIndividualMonth>){
  const weeks=new Set(edits.map(c=>startWeek(c.date)));
  const rows=result.plan.days.flatMap(({date})=>!weeks.has(startWeek(date))||weekday(date)<1||weekday(date)>5||closed(state,date)||closedWeekSaturday(state.rules,date)?[]: (['DRIVER','HELPER'] as const).map(role=>{
   const fallback=role==='DRIVER'?1:2;
   return {date,role,before:restGoal(state.rules,date,role)??fallback,after:restGoal({daily_staffing:dailyStaffing},date,role)??fallback};
  }));
  return {dailyStaffing,changes:edits,rows,result};
 }
 for(let attempt=0;attempt<20;attempt++){
  try{
   const result=generateIndividualMonth({...state,rules:{...state.rules,daily_staffing:rules}},month,seed,undefined,from);
   if(!changes.size)return null;
   const touched=new Set([...changes.values()].map(change=>startWeek(change.date)));
   const relevant=result.issues.filter(issue=>issue.severity==='ERROR'&&issue.date&&touched.has(startWeek(issue.date)));
   if(relevant.some(issue=>/^(REST_TARGET_SURPLUS|REST_CAPACITY|CONSECUTIVE_REST|PERSON_WEEKLY|DOUBLE_REST|SUNDAY|UNAVAILABLE|CLOSED_SATURDAY)/.test(issue.code)))return null;
   // An affected week may be short for one role and overconfigured for
   // another. Exact targets must reflect the verified, attainable counts.
   const shortages=new Set(relevant.filter(issue=>issue.code==='REST_TARGET_SHORTAGE').map(issue=>issue.date));
   if(shortages.size){
    const roster=new Map(deliveryPeople(state).map(person=>[person.id,person]));
    let changed=false;
    for(const day of result.plan.days.filter(day=>shortages.has(day.date))){
     for(const role of ['DRIVER','HELPER'] as const){
      const before=restGoal({daily_staffing:rules},day.date,role);
      if(before===null)continue;
      const after=dailyPeople(day).filter(duty=>{
       const person=roster.get(duty.person.id);
       return !duty.fixed_team_id&&duty.mode==='REST'&&personRole(duty.person.job)===role&&!!person&&personAvailable(state,person,day.date);
      }).length;
      if(after<before){revise({date:day.date,role,before,after});changed=true;}
     }
    }
    if(!changed)return null;
    continue;
   }
   const invalidRest=/^(REST_TARGET|REST_CAPACITY|CONSECUTIVE_REST|PERSON_WEEKLY|DOUBLE_REST|SUNDAY|UNAVAILABLE|CLOSED_SATURDAY)/;
   // Use the first feasible draw to hold Saturday coverage constant, then
   // refine the entire affected workweek, not just the additional slots.
   try{
    const even=generateIndividualMonth({...state,rules:{...state.rules,daily_staffing:rules}},month,seed,{weeks:touched,reference:result.plan},from);
    const refined=structuredClone(original),refinedChanges:RestIncrease[]=[];
    const roster=new Map(deliveryPeople(state).map(person=>[person.id,person]));
    for(const day of even.plan.days){
     if(!touched.has(startWeek(day.date))||weekday(day.date)<1||weekday(day.date)>5||closed(state,day.date)||closedWeekSaturday(state.rules,day.date))continue;
     for(const role of ['DRIVER','HELPER'] as const){
      const before=restGoal(state.rules,day.date,role)??(role==='DRIVER'?1:2);
      const after=dailyPeople(day).filter(duty=>{
       const person=roster.get(duty.person.id);
       return !duty.fixed_team_id&&duty.mode==='REST'&&personRole(duty.person.job)===role&&!!person&&personAvailable(state,person,day.date);
      }).length;
      if(after!==before){
       const key=role==='DRIVER'?'drivers':'helpers';
       refined.dates[day.date]={...refined.dates[day.date],[key]:after};
       refinedChanges.push({date:day.date,role,before,after});
      }
     }
    }
    const strict=generateIndividualMonth({...state,rules:{...state.rules,daily_staffing:refined}},month,seed,undefined,from);
    if(refinedChanges.length&&!strict.issues.some(issue=>issue.severity==='ERROR'&&issue.date&&touched.has(startWeek(issue.date))&&invalidRest.test(issue.code)))return finish(refined,refinedChanges,strict);
   }catch(error){if(!(error instanceof RestCapacityError))throw error;}
   const effective=[...changes.values()].filter(change=>change.before!==change.after);
   return effective.length?finish(rules,effective.sort((a,b)=>a.date.localeCompare(b.date)||a.role.localeCompare(b.role)),result):null;
  }catch(error){
   if(!(error instanceof RestCapacityError)||!error.increases.length)return null;
   for(const increase of error.increases)revise(increase);
  }
 }
 return null;
}
