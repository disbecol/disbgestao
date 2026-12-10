import test from 'node:test';
import assert from 'node:assert/strict';
import PDFLib from '../vendor/pdf-lib.min.js';
import {disclosureFixtures,recordPdfDrawing} from './helpers/schedule-pdf-fixtures.mjs';
import {generateMonth} from '../modules/gestao/src/escala/engine.ts';
import {deliveryReportPdfData,renderSchedulePdf} from '../modules/gestao/src/escala/share-pdf.ts';
import {monthlyScheduleModel,renderMonthlySchedulePdf} from '../modules/gestao/src/escala/monthly-pdf.ts';
import {weekDates} from '../modules/gestao/src/escala/weeks.ts';

const groups=[['Motoristas','MOTORISTAS ESCALADOS'],['Ajudantes','AJUDANTES ESCALADOS']];
function checkGroupRows(drawing,data,dates){
 for(const [group,label] of groups){
  const matches=drawing.texts.filter(t=>t.value===label);
  assert.equal(matches.length,1,label);
  const heading=matches[0],people=data.people.filter(p=>p.group===group);
  assert.deepEqual(drawing.texts.filter(t=>t.x>heading.x&&Math.abs(t.y-heading.y)<.01).map(t=>t.value),dates.map(date=>{
   const day=data.days.find(d=>d.date===date);
   return day?String(people.filter(p=>day.entries[p.id]?.mode==='AVAILABLE').length):'-';
  }),label+' fica abaixo da lista e inclui só os escalados da função em cada data');
  const lastPerson=drawing.texts.filter(t=>people.some(p=>p.name===t.value)).at(-1);
  assert.ok(lastPerson&&lastPerson.y>heading.y);
  assert.ok(heading.y>35);
 }
 assert.ok(!drawing.texts.some(t=>t.value==='ESCALADOS POR DIA'||/^\d+ escalados$/.test(t.value)));
}
for(const unit of ['Matriz Caicó','Filial Pau dos Ferros'])test(unit+': relatórios de Entrega mostram os totais de escalados separados por função e dia',async()=>{
 const {delivery}=disclosureFixtures(),plan=generateMonth(delivery,'2026-12-01','separate-totals').plan,day=plan.days.find(d=>d.date==='2026-12-14');
 const driver=day.people.find(p=>p.person.job==='Motorista'&&p.mode==='ROUTE');
 const helper=day.people.find(p=>p.person.job==='Ajudante'&&p.mode==='ROUTE');
 driver.mode='RESERVE';helper.mode='UNAVAILABLE'; // Apoio conta como escalado, indisponível não.
 const data=deliveryReportPdfData(delivery,plan,unit),week='2026-12-14',monthly=recordPdfDrawing(PDFLib),weekly=recordPdfDrawing(PDFLib);
 const model=monthlyScheduleModel(data);
 assert.equal(model.dates[0],week);
 assert.equal(data.days[0].entries[driver.person.id].mode,'AVAILABLE');
 assert.equal(data.days[0].entries[driver.person.id].detail,'Apoio');
 assert.equal(data.days[0].entries[helper.person.id].mode,'UNAVAILABLE');
 await renderMonthlySchedulePdf(data,monthly.library);
 await renderSchedulePdf(data,week,weekly.library);
 checkGroupRows(monthly,data,model.dates);
 checkGroupRows(weekly,data,weekDates(week));
 assert.ok(weekly.texts.some(t=>t.value==='Escalado (Apoio)'));
});
test('falta de escala não aparece como zero no total diário de Entrega',async()=>{
 const {entrega}=disclosureFixtures(),week='2026-10-26';
 const monthly=recordPdfDrawing(PDFLib),weekly=recordPdfDrawing(PDFLib);
 await renderMonthlySchedulePdf(entrega,monthly.library);
 await renderSchedulePdf(entrega,week,weekly.library);
 checkGroupRows(monthly,entrega,monthlyScheduleModel(entrega).dates);
 checkGroupRows(weekly,entrega,weekDates(week));
});
test('total combinado permanece no relatório do Armazém',async()=>{
 const {armazem}=disclosureFixtures(),monthly=recordPdfDrawing(PDFLib),weekly=recordPdfDrawing(PDFLib);
 await renderMonthlySchedulePdf(armazem,monthly.library);
 await renderSchedulePdf(armazem,'2026-12-14',weekly.library);
 assert.ok(monthly.texts.some(t=>t.value==='ESCALADOS POR DIA'));
 assert.ok(weekly.texts.some(t=>/^\d+ escalados$/.test(t.value)));
 for(const drawing of [monthly,weekly])assert.ok(!drawing.texts.some(t=>groups.some(([,label])=>label===t.value)));
});
