import type {EscalaState,MonthPlan} from './model';
// Loading a saved schedule is read-only, including drafts that are already
// operationally complete. Reconciliation belongs to the explicit draw action.
export function prepareEscalaDraft(_state:EscalaState,plan:MonthPlan|null,_preserveManualPrefix=false){
 return {plan,updated:false,blocked:undefined as string|undefined};
}
