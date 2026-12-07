import test from 'node:test';import assert from 'node:assert/strict';import PDFLib from '../vendor/pdf-lib.min.js';
import {disclosureFixtures,recordPdfDrawing} from './helpers/schedule-pdf-fixtures.mjs';
import {generateMonth,officialHolidays,weekday} from '../modules/gestao/src/escala/engine.ts';
import {deliveryPdfData,warehousePdfData,renderSchedulePdf} from '../modules/gestao/src/escala/share-pdf.ts';
import {monthlyScheduleModel,monthlyScheduleDates,renderMonthlySchedulePdf} from '../modules/gestao/src/escala/monthly-pdf.ts';

test('o mês termina sempre no domingo da última semana, inclusive virada de ano e fevereiro bissexto',()=>{
 for(const [month,last]of [['2026-12-01','2027-01-03'],['2026-11-01','2026-12-06'],['2027-02-01','2027-02-28'],['2028-02-01','2028-03-05']]){
  const dates=monthlyScheduleDates(month);assert.equal(dates[0],month);assert.equal(dates.at(-1),last);assert.equal(weekday(dates.at(-1)),0);assert.equal(new Set(dates).size,dates.length);
 }
});
test('dezembro traz feriado de janeiro, sábado fechado e domingo, sem alterar o plano nem somar dias extras ao total mensal',()=>{
 const f=disclosureFixtures(),state=f.delivery;state.holidays.push(...officialHolidays(2027).map((h,i)=>({...h,id:'future-h'+i,revision:1})));state.rules.daily_staffing={mode:'REST',weekdays:{},dates:{},closed_saturdays:['2027-01-02']};
 const plan=generateMonth(state,'2026-12-01','boundary-closure').plan;plan.status='APPROVED';const before=structuredClone({state,plan});
 const data=deliveryPdfData(state,plan,'Matriz Caicó'),model=monthlyScheduleModel(data);
 assert.deepEqual(data.previewDates,['2027-01-01','2027-01-02','2027-01-03']);assert.equal(model.dates.length,34);
 for(const row of model.rows){assert.deepEqual(row.cells.slice(-3).map(c=>c.code),['Fer','F','Dom']);assert.equal(row.rest,plan.days.filter(d=>d.people.some(p=>p.person.id===row.person.id&&p.mode==='REST')).length);}
 assert.deepEqual({state,plan},before);assert.equal(data.status,'APPROVED');
});
test('as situações salvas e os remanejamentos do próximo mês prevalecem sobre qualquer prévia',()=>{
 const f=disclosureFixtures(),state=f.delivery,plan=generateMonth(state,'2026-12-01','last').plan;
 const next=generateMonth({...state,rotation_history:plan.days},'2027-01-01','next').plan;
 const manual=next.days[1].people.find(p=>!p.fixed_team_id);manual.mode='UNAVAILABLE';manual.manual=true;state.adjacent_days=next.days;
 const before=structuredClone(state),data=deliveryPdfData(state,plan,'Matriz Caicó');
 assert.deepEqual(data.previewDates,[]);assert.equal(data.days.find(d=>d.date==='2027-01-02').entries[manual.person.id].mode,'UNAVAILABLE');assert.deepEqual(state,before);
});
test('Armazém também completa a semana, usa o plano adjacente e não grava nem muda os turnos',()=>{
 const f=disclosureFixtures(),before=structuredClone(f.warehouse),data=warehousePdfData(f.warehouse,f.wp,'Matriz Caicó');
 assert.equal(data.days.at(-1).date,'2027-01-03');assert.deepEqual(data.previewDates,['2027-01-01','2027-01-02','2027-01-03']);assert.ok(Object.values(data.days.at(-1).entries).every(c=>c.mode==='CLOSED'));assert.deepEqual(f.warehouse,before);
 const saved={...structuredClone(f.wp),month:'2027-01-01',days:[{date:'2027-01-02',kind:'NORMAL',locked:true,people:f.wp.days[20].people.map(p=>({...p,mode:'UNAVAILABLE',manual:true}))}]};
 const withSaved=warehousePdfData({...f.warehouse,adjacent:[saved]},f.wp,'Matriz Caicó');assert.ok(Object.values(withSaved.days.find(d=>d.date==='2027-01-02').entries).every(c=>c.mode==='UNAVAILABLE'));assert.ok(!withSaved.previewDates.includes('2027-01-02'));
});
test('sem dados ou configuração para gerar o mês vizinho, o PDF mantém sem programação em vez de inventar escalados',()=>{
 const f=disclosureFixtures(),data=warehousePdfData({...f.warehouse,config:null},f.wp,'Matriz Caicó'),model=monthlyScheduleModel(data);
 assert.equal(model.dates.at(-1),'2027-01-03');assert.deepEqual(data.previewDates,[]);assert.ok(model.rows.every(r=>r.cells.slice(-3).every(c=>c.mode==='UNASSIGNED')));
});
test('uma prévia futura não permite exportar um mês selecionado que ainda está sem programação',async()=>{
 const f=disclosureFixtures(),data={...f.entrega,days:f.entrega.days.filter(d=>d.date.startsWith('2026-12'))};
 await assert.rejects(()=>renderMonthlySchedulePdf(data,PDFLib),/Não há dias programados neste mês/);
});
test('quadro mensal e última semana exibem as datas externas e a identificação de prévia numa folha legível',async()=>{
 const f=disclosureFixtures(),data=warehousePdfData(f.warehouse,f.wp,'Matriz Caicó'),monthly=recordPdfDrawing(PDFLib),weekly=recordPdfDrawing(PDFLib);
 const bytes=await renderMonthlySchedulePdf(data,monthly.library);assert.equal((await PDFLib.PDFDocument.load(bytes)).getPageCount(),1);
 for(const label of ['01/01*','02/01*','03/01*','no mês'])assert.ok(monthly.texts.some(t=>t.value===label),label);
 assert.ok(monthly.texts.some(t=>t.value.includes('Semana final completa até 03/01/2027')&&t.value.includes('prévia não salva')));
 await renderSchedulePdf(data,'2026-12-28',weekly.library);assert.ok(weekly.texts.some(t=>t.value==='DOM 03/01*'));assert.ok(!weekly.texts.some(t=>t.value==='Outro mês'));
 assert.ok(monthly.texts.every(t=>t.x>=0&&t.y>=0));assert.ok(weekly.texts.every(t=>t.x>=0&&t.y>=0));
});
