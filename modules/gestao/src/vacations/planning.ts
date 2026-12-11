import type {Staff} from '../escala/model';
import {activeStaff,belongs,daysBetween,deliveryRole,months,normalized,overlap,required,shift,vacationRestIssues,type Vacation,type VacationState} from './model';

export const warehouseRoles=['CHECKER','FORKLIFT','WAREHOUSE_HELPER'] as const;
export type WarehouseRole=typeof warehouseRoles[number];
export const roleLabels:Record<string,string>={DRIVER:'Motoristas',HELPER:'Ajudantes',CHECKER:'Conferentes',FORKLIFT:'Empilhadores',WAREHOUSE_HELPER:'Ajudantes de armazém'};
export type WarehouseCapacity={revision:number;config:{reference_daily_hl:number;roles:{role:WarehouseRole;reference_staff:number;minimum:number}[];coverage:{role:WarehouseRole;shift_id:string;minimum:number}[];equipment:{id:'FORKLIFT'|'PALLET';available:number;reference_units:number;availability:number}[];months:{month:number;extra_hl:number;working_days:number}[];notes:string}};
export type WarehouseContext={people:Record<string,{base_shift:string}>;helper_shift:string;shifts:{id:string;name:string}[]};
export function viewRole(p:Pick<Staff,'job'|'area'>):string{
 const job=normalized(p.job);
 if(belongs(p as Staff,'Entrega'))return /^motorista/.test(job)?'DRIVER':/^ajudante/.test(job)?'HELPER':'OTHER:'+job;
 if(belongs(p as Staff,'Armazém'))return job.includes('conferente')?'CHECKER':job.includes('empilh')?'FORKLIFT':job.includes('ajudante')?'WAREHOUSE_HELPER':'OTHER:'+job;
 return 'OTHER:'+job;
}
export function roleOptions(people:Staff[],area:string){const order=area==='Entrega'?['DRIVER','HELPER']:warehouseRoles;const ids=[...order,...new Set(people.filter(p=>activeStaff(p)&&belongs(p,area)).map(viewRole))];return [...new Set(ids)].map(id=>({id,label:roleLabels[id]||people.find(p=>viewRole(p)===id)?.job||'Outros'}));}
export function warehouseShift(state:VacationState,p:Staff){return state.warehouse_context?.people[p.person_id||'']?.base_shift||(viewRole(p)==='WAREHOUSE_HELPER'?state.warehouse_context?.helper_shift:null)||'UNASSIGNED';}
export function warehouseDaily(state:VacationState,month:number,config?:WarehouseCapacity['config']){
 const volume=state.forecast?.months.find(m=>m.month===month),input=config?.months.find(m=>m.month===month);
 if(!volume)return null;
 const days=input?.working_days??volume.working_days,total=volume.beer_hl+volume.nab_hl+volume.market_hl+(input?.extra_hl||0);
 return days>0&&Number.isFinite(total)&&total>=0?{total,days,daily:total/days}:null;
}
export function initialWarehouse(state:VacationState):WarehouseCapacity{
 const staff=state.staff.filter(p=>activeStaff(p)&&belongs(p,'Armazém'));
 const config:WarehouseCapacity['config']={reference_daily_hl:Math.max(0,...months.map((_,i)=>warehouseDaily(state,i+1)?.daily||0)),roles:warehouseRoles.map(role=>({role,reference_staff:staff.filter(p=>viewRole(p)===role&&!/intermitente/i.test(p.job)).length,minimum:1})),coverage:[],equipment:[{id:'FORKLIFT',available:0,reference_units:0,availability:100},{id:'PALLET',available:0,reference_units:0,availability:100}],months:months.map((_,i)=>({month:i+1,extra_hl:0,working_days:state.forecast?.months.find(m=>m.month===i+1)?.working_days||0})),notes:'Estimativa por referência. Validar produtividade e cobertura antes de confirmar férias.'};
 for(const role of warehouseRoles)for(const id of new Set(staff.filter(p=>viewRole(p)===role).map(p=>warehouseShift(state,p))))config.coverage.push({role,shift_id:id,minimum:1});
 return {revision:0,config};
}
export function warehouseNeeds(state:VacationState,month:number,capacity=state.warehouse){
 if(!capacity)return null;const c=capacity.config,volume=warehouseDaily(state,month,c);
 if(!volume||!Number.isFinite(c.reference_daily_hl)||c.reference_daily_hl<=0)return null;
 const ratio=volume.daily/c.reference_daily_hl;
 return {volume,ratio,roles:c.roles.map(r=>({...r,need:Math.max(r.minimum,Math.ceil(r.reference_staff*ratio-1e-9),c.coverage.filter(s=>s.role===r.role).reduce((a,s)=>a+s.minimum,0))})),equipment:c.equipment.map(e=>({...e,need:e.reference_units>0&&e.availability>0?Math.ceil(e.reference_units*ratio/(e.availability/100)-1e-9):null}))};
}
export function absentOn(state:VacationState,p:Staff,date:string){
 return p.status==='LEAVE'||p.status==='VACATION'&&(!p.vacation_start||date>=p.vacation_start&&(!p.vacation_end||date<=p.vacation_end))||state.vacations.some(v=>v.staff_id===p.id&&v.status!=='CANCELLED'&&v.starts_on<=date&&v.ends_on>=date)||state.unavailable.some(u=>!u.cancelled_at&&u.staff_id===p.id&&u.starts_on<=date&&u.ends_on>=date);
}
export function warehouseMonth(state:VacationState,year:number,month:number){
 const need=warehouseNeeds(state,month),first=`${year}-${String(month).padStart(2,'0')}-01`,last=new Date(Date.UTC(year,month,0,12)).toISOString().slice(0,10),staff=state.staff.filter(p=>activeStaff(p)&&belongs(p,'Armazém')&&!/intermitente/i.test(p.job));
 const roles=warehouseRoles.map(role=>{const people=staff.filter(p=>viewRole(p)===role),n=need?.roles.find(r=>r.role===role)?.need;let peak=0;for(let d=first;d<=last;d=shift(d,1))peak=Math.max(peak,people.filter(p=>absentOn(state,p,d)).length);return {role,total:people.length,peak,need:n,margin:n===undefined?null:people.length-peak-n};});
 return {need,roles};
}
export type PlanResult={periods:Vacation[];pending:{person:Staff;reason:string}[];preserved:Staff[];signature:string};
function restSignature(state:VacationState){let hash=2166136261;for(const day of state.rest_context||[])for(const char of [day.staff_id,day.date,day.mode,day.source].join('|'))hash=Math.imul(hash^char.charCodeAt(0),16777619);return (state.rest_context?.length||0)+':'+(hash>>>0).toString(16);}
export function planSignature(state:VacationState){return JSON.stringify({staff:state.staff.map(p=>[p.id,p.revision,p.status,p.job,p.area,p.admission_date,p.vacation_start,p.vacation_end]),vacations:state.vacations,unavailable:state.unavailable,holidays:state.holidays,forecast:state.forecast,warehouse:state.warehouse,context:state.warehouse_context,rests:restSignature(state)});}
export function generateVacations(state:VacationState,year:number,area:'Todas'|'Entrega'|'Armazém',duration:number,today:string):PlanResult{
 const result:PlanResult={periods:[],pending:[],preserved:[],signature:planSignature(state)},first=`${year}-01-01`,last=`${year}-12-31`,earliest=shift(today,30)>first?shift(today,30):first;
 const people=state.staff.filter(p=>activeStaff(p)&&(area==='Todas'?belongs(p,'Entrega')||belongs(p,'Armazém'):belongs(p,area))).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 if(![15,20,30].includes(duration))throw Error('Escolha 15, 20 ou 30 dias para a proposta.');
 const working={...state,vacations:[...state.vacations]};
 const roster=state.staff.filter(activeStaff),availability=new Map<string,Map<string,number>>();
 for(let d=first;d<=last;d=shift(d,1)){const counts=new Map<string,number>();for(const p of roster)if(!/intermitente/i.test(p.job)&&!absentOn(working,p,d)){const role=belongs(p,'Entrega')?deliveryRole(p):viewRole(p);if(!role)continue;counts.set(role,(counts.get(role)||0)+1);if(belongs(p,'Armazém')){const key=role+'@'+warehouseShift(state,p);counts.set(key,(counts.get(key)||0)+1);}}availability.set(d,counts);}
 const delivery=new Map(months.map((_,i)=>[i+1,state.forecast?.months.find(m=>m.month===i+1)]).map(([m,input])=>[m,typeof input==='object'&&input?required(input):null])),warehouse=new Map(months.map((_,i)=>[i+1,warehouseNeeds(state,i+1)]));
 const ordered=people.map(person=>({person,windows:[] as {start:string;end:string;score:number}[],reason:''}));
 for(const item of ordered){const p=item.person,wh=belongs(p,'Armazém'),role=wh?viewRole(p):deliveryRole(p);
  if(state.vacations.some(v=>v.staff_id===p.id&&v.status!=='CANCELLED'&&overlap(v.starts_on,v.ends_on,first,last))){result.preserved.push(p);continue;}
  if(p.status!=='ACTIVE'){item.reason='Colaborador afastado ou em férias: revise a disponibilidade.';continue;}
  if(!role||role.startsWith('OTHER:')||/intermitente/i.test(p.job)){item.reason='Cargo sem dimensionamento fixo; programe individualmente.';continue;}
  if(wh&&!state.warehouse){item.reason='Salve as premissas do Armazém antes de gerar.';continue;}
  if(wh&&warehouseShift(state,p)==='UNASSIGNED'){item.reason='Defina o turno principal na Escala do Armazém.';continue;}
  for(let start=earliest;shift(start,duration-1)<=last;start=shift(start,1)){
   if(vacationRestIssues(state,{staff_id:p.id,starts_on:start},{requireKnown:false}).length)continue;
   if(!state.rest_context&&wh&&role==='CHECKER'&&warehouseShift(state,p)==='CHECK_AM'&&new Date(start+'T12:00:00Z').getUTCDay()===1)continue;
   const end=shift(start,duration-1);let score=0,valid=true;
   for(let d=start;d<=end;d=shift(d,1)){
    if(absentOn(state,p,d)){valid=false;break;}
    const m=Number(d.slice(5,7)),counts=availability.get(d)!,c=wh?warehouse.get(m):null,n=wh?c?.roles.find(r=>r.role===role)?.need:role==='DRIVER'?delivery.get(m)?.drivers:delivery.get(m)?.helpers;
    if(n===undefined||n===null||(counts.get(role)||0)-1<n){valid=false;break;}
    if(wh){const min=state.warehouse!.config.coverage.find(r=>r.role===role&&r.shift_id===warehouseShift(state,p))?.minimum;if(min===undefined||(counts.get(role+'@'+warehouseShift(state,p))||0)-1<min||c?.equipment.some(e=>e.need===null||e.need>e.available)){valid=false;break;}}
    score+=wh?c!.volume.daily:delivery.get(m)!.daily;
   }
   if(valid)item.windows.push({start,end,score:score/duration});
  }
  if(!item.windows.length)item.reason=wh?'Sem janela com capacidade, equipamentos e cobertura por turno suficientes. Revise as premissas ou planeje substituição.':'Sem janela com QLP suficiente durante todo o período. Revise a capacidade ou planeje substituição.';
 }
 ordered.sort((a,b)=>a.windows.length-b.windows.length||a.person.name.localeCompare(b.person.name,'pt-BR'));
 for(const item of ordered){const p=item.person;if(result.preserved.some(s=>s.id===p.id))continue;
  const wh=belongs(p,'Armazém'),role=wh?viewRole(p):deliveryRole(p)!;
  const choice=item.windows.sort((a,b)=>a.score-b.score||a.start.localeCompare(b.start)).find(w=>{for(let d=w.start;d<=w.end;d=shift(d,1)){const counts=availability.get(d)!,m=Number(d.slice(5,7)),need=wh?warehouse.get(m)?.roles.find(r=>r.role===role)?.need:role==='DRIVER'?delivery.get(m)?.drivers:delivery.get(m)?.helpers;if(need===undefined||(counts.get(role)||0)-1<need)return false;if(wh&&(counts.get(role+'@'+warehouseShift(state,p))||0)-1<(state.warehouse!.config.coverage.find(c=>c.role===role&&c.shift_id===warehouseShift(state,p))?.minimum??Infinity))return false;}return true;});
  if(!choice){result.pending.push({person:p,reason:item.reason||'As janelas disponíveis foram ocupadas por outros períodos. Revise a cobertura ou fracionamento.'});continue;}
  const value:Vacation={id:crypto.randomUUID(),staff_id:p.id,starts_on:choice.start,ends_on:choice.end,status:'DRAFT',accrual_start:null,accrual_end:null,entitlement_days:30,sold_days:0,notice_date:null,split_agreed:false,notes:`Proposta automática de ${duration} dias. Conferir saldo e período aquisitivo com o RH antes de confirmar.`,revision:0};result.periods.push(value);working.vacations.push(value);
  for(let d=choice.start;d<=choice.end;d=shift(d,1)){const c=availability.get(d)!;c.set(role,(c.get(role)||0)-1);if(wh){const key=role+'@'+warehouseShift(state,p);c.set(key,(c.get(key)||0)-1);}}
 }
 return result;
}
