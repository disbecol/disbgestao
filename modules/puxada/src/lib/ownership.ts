import type {Step,TripSnapshot} from './core';

export const plateKey=(plate:string)=>plate.toUpperCase().replace(/[^A-Z0-9]/g,'');
type Ownership=Partial<Pick<TripSnapshot,'operatorUserId'|'operatorName'|'plate'|'driver1Id'|'driver2Id'|'solo'|'nextStep'|'pendingChecklist'>>;
export function stepOwner(trip:Ownership,step:Step|null|undefined=trip.nextStep){
  if(trip.operatorUserId)return trip.operatorUserId;
  if(step?.responsibleUserId)return step.responsibleUserId;
  return trip.solo||step?.executor===1?trip.driver1Id:trip.driver2Id||undefined;
}
export function checklistOwner(trip:Ownership,gate=trip.pendingChecklist){
  return trip.operatorUserId||(gate?.driverNo===2?trip.driver2Id:trip.driver1Id)||undefined;
}
export function tripParticipant(trip:Ownership,userId:string){
  return trip.operatorUserId?trip.operatorUserId===userId:trip.driver1Id===userId||trip.driver2Id===userId;
}
export function planCanStart(user:{id:string;username:string;role:string},plan:{operationMode?:string;operatorUserId?:string|null;plate?:string;driver1Id?:string}){
  if(plan.operationMode==='VEHICLE')return user.role==='VEHICLE'&&plan.operatorUserId===user.id&&plateKey(user.username)===plateKey(plan.plate||'');
  return plan.driver1Id===user.id;
}
