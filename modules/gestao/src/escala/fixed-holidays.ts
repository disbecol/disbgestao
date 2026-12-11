import type {Holiday,Rules} from './model';

type HolidayState={holidays:Holiday[];rules?:Pick<Rules,'unit'>};
// An operating holiday still releases the preserved crews at the main unit.
// Disabled dates and optional observances keep their configured behavior.
export function fixedHolidayRest(state:HolidayState,date:string){
 return state.rules?.unit==='Matriz Caicó'&&state.holidays.some(h=>h.date===date&&h.enabled&&h.kind!=='OPTIONAL');
}
