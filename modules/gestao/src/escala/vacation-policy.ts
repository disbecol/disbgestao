export type ScheduleVacation={id?:string;starts_on:string;ends_on:string;status:'DRAFT'|'CONFIRMED'|'CANCELLED'};
type VacationPerson={status?:string;vacation_start?:string|null;vacation_end?:string|null;vacations?:ScheduleVacation[]};

// Planning must reserve both proposed and confirmed periods. Legacy dates
// remain supported while the official absence is managed by the vacations API.
export function vacationAt(person:VacationPerson|undefined,date:string):ScheduleVacation|undefined{
 if(!person)return undefined;
 const periods=(person.vacations||[]).filter(v=>v.status!=='CANCELLED'&&v.starts_on<=date&&v.ends_on>=date);
 const registered=periods.find(v=>v.status==='CONFIRMED')||periods[0];
 if(registered)return registered;
 if((person.status==='VACATION'||person.status==='INACTIVE'&&!!person.vacation_start)&&(!person.vacation_start||person.vacation_start<=date&&(!person.vacation_end||person.vacation_end>=date)))return {starts_on:person.vacation_start||date,ends_on:person.vacation_end||date,status:'CONFIRMED'};
 return undefined;
}
export const vacationLabel=(period:ScheduleVacation)=>period.status==='DRAFT'?'Férias planejadas':'Férias';
export const vacationBetween=(person:VacationPerson,first:string,last:string)=>(person.vacations||[]).some(v=>v.status!=='CANCELLED'&&v.starts_on<=last&&v.ends_on>=first)||person.status==='VACATION'&&(!person.vacation_start||person.vacation_start<=last&&(!person.vacation_end||person.vacation_end>=first));
