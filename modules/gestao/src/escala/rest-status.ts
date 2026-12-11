import {fixedHolidayRest} from './fixed-holidays.ts';
import type {Duty,EscalaState,PlanDay,PersonDuty} from './model';
import {vacationAt,vacationLabel} from './vacation-policy.ts';

export type AvailabilityKind='available'|'rest'|'holiday-rest'|'unavailable';
export const availabilityLabels:Record<AvailabilityKind,string>={available:'Escalado',rest:'Folga','holiday-rest':'Folga por feriado',unavailable:'Indisponível'};
export const availabilityKinds:AvailabilityKind[]=['available','rest','holiday-rest','unavailable'];
export function holidayRest(state:Pick<EscalaState,'holidays'>,day:Pick<PlanDay,'date'|'kind'>,mode:Duty['mode']):boolean{
 if(mode!=='REST')return false;
 const holidays=state.holidays.filter(h=>h.date===day.date);
 return holidays.length?holidays.some(h=>h.enabled&&h.kind!=='OPTIONAL'&&!h.operates):day.kind==='HOLIDAY';
}
export function availabilityKind(state:Pick<EscalaState,'holidays'>,day:Pick<PlanDay,'date'|'kind'>,mode:Duty['mode']):AvailabilityKind{
 return mode==='REST'?(holidayRest(state,day,mode)?'holiday-rest':'rest'):mode==='UNAVAILABLE'?'unavailable':'available';
}
export const availabilityMark=(kind:AvailabilityKind)=>kind==='available'?'E':kind==='rest'?'F':kind==='holiday-rest'?'FER':'I';

export function personAvailabilityKind(state:Pick<EscalaState,'holidays'|'staff'>&Partial<Pick<EscalaState,'rules'>>,day:Pick<PlanDay,'date'|'kind'>,row:PersonDuty):AvailabilityKind{
 const person=state.staff.find(p=>p.id===row.person.id);
 if(person?.status==='INACTIVE'&&!row.completed||vacationAt(person,day.date)&&row.mode!=='ROUTE'&&row.mode!=='RESERVE')return 'unavailable';
 if(row.mode==='REST'&&row.fixed_team_id&&fixedHolidayRest(state,day.date))return 'holiday-rest';
 return availabilityKind(state,day,row.mode);
}
export function personAvailabilityLabel(state:Pick<EscalaState,'holidays'|'staff'>,day:Pick<PlanDay,'date'|'kind'>,row:PersonDuty){const period=vacationAt(state.staff.find(p=>p.id===row.person.id),day.date);return period?vacationLabel(period):availabilityLabels[personAvailabilityKind(state,day,row)];}
