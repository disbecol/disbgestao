import type {EscalaState,Rules} from './model';
import {weekday,plusDays} from './engine.ts';
export type StaffingGoal={drivers?:number;helpers?:number};
export type DailyStaffing={mode?:'AVAILABLE'|'REST';weekdays:Record<string,StaffingGoal>;dates:Record<string,StaffingGoal>;closed_saturdays?:string[]};
export const emptyStaffing=():DailyStaffing=>({weekdays:{},dates:{}});
export const operationalClosed=(rules:Pick<Rules,'daily_staffing'>,date:string)=>weekday(date)===6&&(rules.daily_staffing?.closed_saturdays||[]).includes(date);
export const closedWeekSaturday=(rules:Pick<Rules,'daily_staffing'>,date:string)=>operationalClosed(rules,plusDays(date,5-((weekday(date)+6)%7)));
export function staffingGoal(rules:Pick<Rules,'daily_staffing'>,date:string,role:'DRIVER'|'HELPER'):number|null{
 if(weekday(date)===0||operationalClosed(rules,date))return 0;
 if(weekday(date)===6)return null;
 if(weekday(date)<6&&closedWeekSaturday(rules,date))return null;
 if(rules.daily_staffing?.mode==='REST')return null;
 const key=role==='DRIVER'?'drivers':'helpers',config=rules.daily_staffing,value=config?.dates?.[date]?.[key]??config?.weekdays?.[String(weekday(date))]?.[key];
 return Number.isInteger(value)&&Number(value)>=0?Number(value):null;
}
export function restGoal(rules:Pick<Rules,'daily_staffing'>,date:string,role:'DRIVER'|'HELPER'):number|null{
 if(rules.daily_staffing?.mode!=='REST'||weekday(date)<1||weekday(date)>5)return null;
 if(closedWeekSaturday(rules,date))return 0;
 const key=role==='DRIVER'?'drivers':'helpers',config=rules.daily_staffing,value=config.dates?.[date]?.[key]??config.weekdays?.[String(weekday(date))]?.[key];
 return Number.isInteger(value)&&Number(value)>=0?Number(value):null;
}
export const closedStaffingDay=(state:Pick<EscalaState,'holidays'> & Partial<Pick<EscalaState,'rules'>>,date:string)=>weekday(date)===0||!!state.rules&&operationalClosed(state.rules,date)||state.holidays.some(h=>h.date===date&&h.enabled&&h.kind!=='OPTIONAL'&&!h.operates);
