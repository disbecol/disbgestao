import type {Staff,Holiday,Unavailability} from '../escala/model';
import type {WarehouseCapacity,WarehouseContext} from './planning';
export type CapacityInput={month:number;beer_hl:number;nab_hl:number;market_hl:number;counter_hl:number;working_days:number;productivity_hl:number;planned_fleet:number;helper_factor:number;reserve_drivers:number;mode:'VOLUME'|'PLANNED'};
export type Vacation={id:string;staff_id:string;starts_on:string;ends_on:string;status:'DRAFT'|'CONFIRMED'|'CANCELLED';accrual_start:string|null;accrual_end:string|null;entitlement_days:number;sold_days:number;notice_date:string|null;split_agreed:boolean;notes:string;revision:number};
export type Source={filename:string;sha256:string;imported_at?:string;sheets:{name:string;hidden:boolean;formulas:number;errors:number}[];references:{month:number;role:string;name:string;cell:string;sheet:string}[];cells?:{sheet:string;ref:string;value:string|null;formula?:string|null}[];notes:string[]};
export type Forecast={year:number;months:CapacityInput[];source:Source|null;revision:number};
export type VacationRestDay={staff_id:string;date:string;mode:'REST'|'WORK'|'UNAVAILABLE'|'UNKNOWN';source:string};
export type VacationState={staff:Staff[];vacations:Vacation[];forecast:Forecast|null;holidays:Holiday[];unavailable:Unavailability[];warehouse?:WarehouseCapacity|null;warehouse_context?:WarehouseContext|null;planning_token?:string;rest_context?:VacationRestDay[];rest_coverage?:{from:string;to:string}};
export const months=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
export const normalized=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
export function deliveryRole(p:Pick<Staff,'job'|'area'>):'DRIVER'|'HELPER'|null{if(normalized(p.area||'')!=='entrega'||/intermitente/i.test(p.job))return null;return /^motorista/i.test(p.job)?'DRIVER':/^ajudante/i.test(p.job)?'HELPER':null;}
export const activeStaff=(s:Staff)=>!s.deleted_at&&s.status!=='INACTIVE';
export const belongs=(s:Staff,area:string)=>normalized(s.area||'')===normalized(area);
export const daysBetween=(a:string,b:string)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/86400000)+1;
export const shift=(date:string,days:number)=>new Date(Date.parse(date+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);
export const validDay=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
export const overlap=(a:string,b:string,c:string,d:string)=>a<=d&&c<=b;
export function required(input:CapacityInput){const values=[input.beer_hl,input.nab_hl,input.market_hl,input.counter_hl,input.working_days,input.productivity_hl,input.planned_fleet,input.helper_factor,input.reserve_drivers];if(values.some(v=>!Number.isFinite(v)||v<0)||input.working_days<=0||input.productivity_hl<=0||input.helper_factor<=0||input.counter_hl>input.beer_hl+input.nab_hl+input.market_hl)return null;
 const total=input.beer_hl+input.nab_hl+input.market_hl,net=total-input.counter_hl,daily=net/input.working_days,dimension=daily/input.productivity_hl,fleet=input.mode==='PLANNED'?input.planned_fleet:Math.ceil(dimension-1e-9),drivers=Math.ceil(fleet+input.reserve_drivers-1e-9),helpers=Math.ceil((fleet+input.reserve_drivers)*input.helper_factor-1e-9);return {total,net,daily,dimension,fleet,drivers,helpers,uncovered_hl:Math.max(0,net-input.planned_fleet*input.working_days*input.productivity_hl)};}
export function monthlyCapacity(state:VacationState,year:number,month:number){const input=state.forecast?.months.find(m=>m.month===month),need=input?required(input):null,first=`${year}-${String(month).padStart(2,'0')}-01`,last=new Date(Date.UTC(year,month,0,12)).toISOString().slice(0,10),people=state.staff.filter(activeStaff),totals={DRIVER:people.filter(p=>deliveryRole(p)==='DRIVER').length,HELPER:people.filter(p=>deliveryRole(p)==='HELPER').length},peak={DRIVER:0,HELPER:0},periods=state.vacations.filter(v=>v.status!=='CANCELLED'&&overlap(v.starts_on,v.ends_on,first,last));
 for(let d=first;d<=last;d=shift(d,1)){const absent=new Set<string>();for(const v of periods)if(d>=v.starts_on&&d<=v.ends_on)absent.add(v.staff_id);for(const p of people){if(p.status==='LEAVE'||p.status==='VACATION'&&p.vacation_start&&d>=p.vacation_start&&(!p.vacation_end||d<=p.vacation_end))absent.add(p.id);}for(const u of state.unavailable)if(!u.cancelled_at&&u.staff_id&&d>=u.starts_on&&d<=u.ends_on)absent.add(u.staff_id);for(const role of ['DRIVER','HELPER'] as const)peak[role]=Math.max(peak[role],people.filter(p=>deliveryRole(p)===role&&absent.has(p.id)).length);}
 return {input,need,first,last,totals,peak,periods,driver_margin:need?totals.DRIVER-need.drivers-peak.DRIVER:null,helper_margin:need?totals.HELPER-need.helpers-peak.HELPER:null};
}
export function vacationIssues(state:VacationState,value:Vacation,today:string){const issues:string[]=[],n=daysBetween(value.starts_on,value.ends_on);if(!validDay(value.starts_on)||!validDay(value.ends_on)||n<5||n>30)return ['Informe um período de 5 a 30 dias corridos.'];if(state.vacations.some(v=>v.id!==value.id&&v.staff_id===value.staff_id&&v.status!=='CANCELLED'&&overlap(v.starts_on,v.ends_on,value.starts_on,value.ends_on)))issues.push('Já existe férias dessa pessoa no mesmo período.');
 issues.push(...vacationRestIssues(state,value));
 if(!value.accrual_start||!value.accrual_end)issues.push('Informe o período aquisitivo para conferir o saldo e confirmar as férias.');else{const same=state.vacations.filter(v=>v.id!==value.id&&v.status!=='CANCELLED'&&v.staff_id===value.staff_id&&v.accrual_start===value.accrual_start&&v.accrual_end===value.accrual_end),periods=[...same,value],total=periods.reduce((sum,v)=>sum+daysBetween(v.starts_on,v.ends_on),0);if(total+value.sold_days>value.entitlement_days)issues.push('Os períodos e o abono excedem os dias de direito informados.');if(periods.length>3)issues.push('O período aquisitivo tem mais de três parcelas.');if(periods.length>1&&!value.split_agreed)issues.push('Registre a concordância com o fracionamento.');if(periods.length===3&&!periods.some(v=>daysBetween(v.starts_on,v.ends_on)>=14))issues.push('Uma das parcelas deve ter pelo menos 14 dias.');const deadline=new Date(value.accrual_end+'T12:00:00Z');deadline.setUTCFullYear(deadline.getUTCFullYear()+1);if(value.ends_on>deadline.toISOString().slice(0,10))issues.push('O período ultrapassa o prazo concessivo informado.');}
 if(!value.notice_date||daysBetween(value.notice_date,value.starts_on)-1<30)issues.push('Para confirmar, registre o aviso entregue com pelo menos 30 dias de antecedência.');if(value.notice_date&&value.notice_date>today)issues.push('A data de entrega do aviso está no futuro.');return [...new Set(issues)];}
export function suggestions(state:VacationState,year:number,staff:Staff){const role=deliveryRole(staff);if(!role)return [];return months.map((_,i)=>monthlyCapacity(state,year,i+1)).filter(r=>r.need&&(role==='DRIVER'?r.driver_margin:r.helper_margin)!>0).sort((a,b)=>(a.need!.daily-b.need!.daily)||a.first.localeCompare(b.first));}
export function emptyMonths():CapacityInput[]{return months.map((_,i)=>({month:i+1,beer_hl:0,nab_hl:0,market_hl:0,counter_hl:0,working_days:0,productivity_hl:45,planned_fleet:0,helper_factor:1.56,reserve_drivers:0,mode:'VOLUME'}));}

const displayDate=(value:string)=>value.split('-').reverse().join('/');
export function vacationRestIssues(state:VacationState,value:Pick<Vacation,'staff_id'|'starts_on'>,{requireKnown=false}:{requireKnown?:boolean}={}):string[]{
 if(!validDay(value.starts_on)||!value.staff_id)return [];
 const result:string[]=[],unknown:string[]=[];
 for(let offset=0;offset<=2;offset++){
  const day=shift(value.starts_on,offset),holiday=state.holidays.find(h=>h.enabled&&h.kind!=='OPTIONAL'&&h.date===day);
  const rest=state.rest_context?.find(r=>r.staff_id===value.staff_id&&r.date===day);
  const sunday=new Date(day+'T12:00:00Z').getUTCDay()===0;
  if(holiday)result.push(offset===0?`O início coincide com o feriado de ${displayDate(day)} (${holiday.name}).`:`O início antecede o feriado de ${displayDate(day)} (${holiday.name}) em ${offset} dia(s).`);
  else if(sunday||rest?.mode==='REST')result.push(offset===0?`O início coincide com o repouso de ${displayDate(day)}.`:`O início antecede o repouso de ${displayDate(day)} em ${offset} dia(s).`);
  else if(rest?.mode!=='WORK')unknown.push(displayDate(day));
 }
 if(requireKnown&&unknown.length)result.push(`Os repousos individuais de ${unknown.join(', ')} ainda não estão definidos. A conferência do início fica pendente até que essas folgas estejam disponíveis.`);
 return result;
}
export function vacationRestNotices(state:VacationState,value:Pick<Vacation,'staff_id'|'starts_on'>):string[]{const blocking=new Set(vacationRestIssues(state,value));return vacationRestIssues(state,value,{requireKnown:true}).filter(message=>!blocking.has(message));}

export type AdmissionNotice={code:'MISSING_ADMISSION'|'BEFORE_ADMISSION'|'ACCRUAL_ALIGNMENT'|'ACCRUAL_LENGTH'|'NOT_ACQUIRED'|'LEAP_DAY';message:string};
/** Admission checks are informative: leave, resets and individual RH decisions are not inferred. */
export function vacationAdmissionNotices(state:VacationState,value:Vacation):AdmissionNotice[]{
 const person=state.staff.find(p=>p.id===value.staff_id);if(!person)return [];
 const admission=person.admission_date;
 if(!admission||!validDay(admission))return [{code:'MISSING_ADMISSION',message:'Data de admissão não informada. Preencha em Configurações → Cadastro de Equipes para conferir o período aquisitivo.'}];
 const notices:AdmissionNotice[]=[];
 if(validDay(value.starts_on)&&value.starts_on<admission)notices.push({code:'BEFORE_ADMISSION',message:`As férias começam antes da admissão de ${displayDate(admission)}. Confira o cadastro e as datas.`});
 const admissionYear=Number(admission.slice(0,4))+1,admissionMonth=Number(admission.slice(5,7)),admissionDay=Math.min(Number(admission.slice(8)),new Date(Date.UTC(admissionYear,admissionMonth,0)).getUTCDate()),firstAnniversary=`${admissionYear}-${String(admissionMonth).padStart(2,'0')}-${String(admissionDay).padStart(2,'0')}`;
 if(validDay(value.starts_on)&&value.starts_on>=admission&&value.starts_on<firstAnniversary)notices.push({code:'NOT_ACQUIRED',message:`O início previsto é anterior a doze meses da admissão de ${displayDate(admission)}. Confira o direito e o período aquisitivo com o RH.`});
 if(validDay(value.accrual_start||'')){
  const start=value.accrual_start!;
  if(start<admission)notices.push({code:'BEFORE_ADMISSION',message:`O período aquisitivo começa antes da admissão de ${displayDate(admission)}. Confira com o RH.`});
  if(admission.slice(5)==='02-29')notices.push({code:'LEAP_DAY',message:'Admissão em 29/02: confira a referência anual do período aquisitivo com o RH.'});
  else if(start.slice(5)!==admission.slice(5))notices.push({code:'ACCRUAL_ALIGNMENT',message:`O período aquisitivo informado não acompanha a data de admissão (${displayDate(admission)}). Confira o aniversário de ${admission.slice(8)}/${admission.slice(5,7)} com o RH.`});
  if(validDay(value.accrual_end||'')){
   const nextYear=Number(start.slice(0,4))+1,month=Number(start.slice(5,7)),day=Math.min(Number(start.slice(8)),new Date(Date.UTC(nextYear,month,0)).getUTCDate());
   const expected=shift(`${nextYear}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`,-1);
   if(value.accrual_end!==expected)notices.push({code:'ACCRUAL_LENGTH',message:`Pela referência anual, o período iniciado em ${displayDate(start)} termina em ${displayDate(expected)}. Confira o término informado com o RH.`});
  }
 }
 if(validDay(value.starts_on)&&validDay(value.accrual_end||'')&&value.starts_on<=value.accrual_end!&&!notices.some(n=>n.code==='NOT_ACQUIRED'))notices.push({code:'NOT_ACQUIRED',message:'As férias começam antes de encerrar o período aquisitivo informado. Confira as datas e o direito com o RH.'});
 return notices;
}
