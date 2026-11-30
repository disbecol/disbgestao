import type {Shift} from './model.ts';
export const minutes=(time:string)=>Number(time.slice(0,2))*60+Number(time.slice(3));
export function shiftIntervals(shift:Shift){let day=0,previous=-1;return shift.segments.map(s=>{let start=minutes(s.start)+day*1440;if(start<previous){day++;start+=1440;}let end=minutes(s.end)+day*1440;if(end<=start)end+=1440;previous=end;return {start,end};});}
export const shiftMinutes=(shift:Shift)=>shiftIntervals(shift).reduce((sum,s)=>sum+s.end-s.start,0)-shift.break_minutes;
export const shiftLabel=(shift:Shift|undefined)=>shift?shift.segments.map(s=>s.start+'–'+s.end+(s.end<s.start?' (+1 dia)':'')).join(' / ')+(shift.break_start&&shift.break_minutes?' · intervalo '+shift.break_start+'–'+String(Math.floor((minutes(shift.break_start)+shift.break_minutes)%1440/60)).padStart(2,'0')+':'+String((minutes(shift.break_start)+shift.break_minutes)%60).padStart(2,'0'):''):'Turno a definir';
