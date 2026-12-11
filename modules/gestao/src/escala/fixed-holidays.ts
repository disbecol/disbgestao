import type {Holiday,Rules} from './model';

type HolidayState={holidays:Holiday[];rules?:Pick<Rules,'unit'>};
// An operating holiday still releases the preserved crews at both units.
// Disabled dates and optional observances keep their configured behavior.
export function fixedHolidayRest(state:HolidayState,date:string){
 return ['Matriz Caicó','Filial Pau dos Ferros'].includes(state.rules?.unit||'')&&state.holidays.some(h=>h.date===date&&h.enabled&&h.kind!=='OPTIONAL');
}
