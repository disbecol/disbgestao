// One-time cutover for the delivery calendar, shared by both units.
export const drawStart = (month: string) => month === '2026-12-01' ? '2026-12-14' : month;

import type {MonthPlan} from './model.ts';

// Older local drafts may contain a full-month draw for December. Never use
// those earlier rows in a scoped redraw when the saved rows are available.
export function withSavedDrawPrefix(plan:MonthPlan,saved:MonthPlan|null):MonthPlan{
 const from=drawStart(plan.month);
 if(from===plan.month||plan.status!=='DRAFT'||saved?.month!==plan.month||!saved.id)return plan;
 return {...plan,days:[...saved.days.filter(d=>d.date<from),...plan.days.filter(d=>d.date>=from)]};
}

export const drawButtonText=(month:string,redraw:boolean)=>drawStart(month)!==month
 ?'Sortear folgas a partir de 14/12'
 :redraw?'Sortear novas folgas':'Sortear folgas';

export function deliveryReportPlan(plan:MonthPlan):MonthPlan{
 const from=drawStart(plan.month);
 return from===plan.month?plan:{...plan,days:plan.days.filter(d=>d.date>=from)};
}
