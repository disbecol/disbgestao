import test from 'node:test';
import assert from 'node:assert/strict';
import PDFLib from '../vendor/pdf-lib.min.js';
import {disclosureFixtures,recordPdfDrawing} from './helpers/schedule-pdf-fixtures.mjs';
import {generateMonth} from '../modules/gestao/src/escala/engine.ts';
import {deliveryReportPdfData,renderSchedulePdf} from '../modules/gestao/src/escala/share-pdf.ts';
import {monthlyScheduleModel,renderMonthlySchedulePdf} from '../modules/gestao/src/escala/monthly-pdf.ts';
import {weekDates} from '../modules/gestao/src/escala/weeks.ts';

const groups=[['Motoristas','MOTORISTAS ESCALADOS'],['Ajudantes','AJUDANTES ESCALADOS']];
function checkGroupRows(drawing,data,dates,expectedGroups=groups){
 for(const [group,label] of expectedGroups){
  const matches=drawing.texts.filter(t=>t.value===label);
  assert.equal(matches.length,1,label);
  const heading=matches[0],people=data.people.filter(p=>p.group===group);
  assert.deepEqual(drawing.texts.filter(t=>t.pageIndex===heading.pageIndex&&t.x>heading.x&&Math.abs(t.y-heading.y)<.01).map(t=>t.value),dates.map(date=>{
   const day=data.days.find(d=>d.date===date);
   return day&&(!group.endsWith(' intermitentes')||people.some(p=>day.entries[p.id]))?String(people.filter(p=>day.entries[p.id]?.mode==='AVAILABLE').length):'-';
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

test('intermitentes ficam abaixo dos regulares da mesma função, com totais separados nos dois layouts',async()=>{
 const {delivery}=disclosureFixtures(),byRole=(job)=>delivery.staff.filter(person=>person.job===job);
 const [driverByJob,driverByFlag]=byRole('Motorista'),[helperByJob,helperByFlag]=byRole('Ajudante');
 const plan=generateMonth(delivery,'2026-12-01','totals-with-intermittent').plan;
 for(const day of plan.days){
  day.people.find(row=>row.person.id===driverByJob.id).person.job='Motorista intermitente';
  day.people.find(row=>row.person.id===helperByJob.id).person.job='Ajudante (INTERMITENTE)';
  day.people.find(row=>row.person.id===driverByFlag.id).intermittent=true;
  day.people.find(row=>row.person.id===helperByFlag.id).person.intermittent=true;
 }
 const saved=plan.days.find(day=>day.date==='2026-12-14');
 saved.people.find(row=>row.person.id===driverByJob.id).mode='RESERVE';
 saved.people.find(row=>row.person.id===helperByJob.id).mode='UNAVAILABLE';
 // A previous/next month's title must not move a December collaborator to the wrong list.
 const adjacent=structuredClone(saved);adjacent.date='2027-01-01';adjacent.people.find(row=>row.person.id===driverByJob.id).person.job='Motorista';
 const data=deliveryReportPdfData({...delivery,adjacent_days:[adjacent]},plan,'Filial Pau dos Ferros');
 const month=monthlyScheduleModel(data),weekly=recordPdfDrawing(PDFLib),monthly=recordPdfDrawing(PDFLib);
 const expectedGroups=[
  ['Motoristas','MOTORISTAS REGULARES ESCALADOS'],
  ['Motoristas intermitentes','MOTORISTAS INTERMITENTES ESCALADOS'],
  ['Ajudantes','AJUDANTES REGULARES ESCALADOS'],
  ['Ajudantes intermitentes','AJUDANTES INTERMITENTES ESCALADOS']
 ];
 assert.deepEqual([...new Set(month.rows.map(r=>r.person.group))],expectedGroups.map(([group])=>group));
 assert.deepEqual(month.rows.filter(r=>r.person.group==='Motoristas intermitentes').map(r=>r.person.id).sort(),[driverByJob.id,driverByFlag.id].sort());
 assert.deepEqual(month.rows.filter(r=>r.person.group==='Ajudantes intermitentes').map(r=>r.person.id).sort(),[helperByJob.id,helperByFlag.id].sort());
 const weeklyPdf=await renderSchedulePdf(data,saved.date,weekly.library),monthlyPdf=await renderMonthlySchedulePdf(data,monthly.library);
 assert.equal((await PDFLib.PDFDocument.load(weeklyPdf)).getPageCount(),1);
 assert.equal((await PDFLib.PDFDocument.load(monthlyPdf)).getPageCount(),2);
 for (const [ix,[group,label]] of expectedGroups.entries()){
  const page=ix<2?0:1;
  assert.ok(monthly.texts.some(t=>t.value===group.toUpperCase()&&t.pageIndex===page),group);
  assert.ok(monthly.texts.some(t=>t.value===label&&t.pageIndex===page),label);
 }
 for(const person of data.people)assert.equal(monthly.texts.find(t=>t.value===person.name)?.pageIndex,person.group.startsWith('Motoristas')?0:1);
 for(const [pageIndex,role] of ['Motoristas','Ajudantes'].entries()){
  const regularTotal=monthly.texts.find(t=>t.value===role.toUpperCase()+' REGULARES ESCALADOS');
  const intermitTitle=monthly.texts.find(t=>t.value===role.toUpperCase()+' INTERMITENTES');
  const intermitTotal=monthly.texts.find(t=>t.value===role.toUpperCase()+' INTERMITENTES ESCALADOS');
  const label='TOTAL '+role.toUpperCase()+' (FIXOS + INTERMITENTES)';
  const matches=monthly.texts.filter(t=>t.value===label);
  assert.equal(matches.length,1,label);
  const [combined]=matches;
  assert.equal(combined.pageIndex,pageIndex);
  assert.ok(regularTotal.y-intermitTitle.y>=35,'Uma linha em branco separa os grupos de '+role);
  assert.ok(intermitTotal.y>combined.y&&combined.y>35,'Total fica abaixo das duas listas e acima do rodapé');
  assert.ok(!weekly.texts.some(t=>t.value===label),'O PDF semanal não foi alterado');
  const ids=data.people.filter(p=>p.group===role||p.group===role+' intermitentes').map(p=>p.id);
  assert.deepEqual(monthly.texts.filter(t=>t.pageIndex===pageIndex&&t.x>combined.x&&Math.abs(t.y-combined.y)<.01).map(t=>t.value),month.dates.map(date=>{
   const day=data.days.find(d=>d.date===date);
   return day&&Object.values(day.entries).some(cell=>cell.mode!=='UNASSIGNED')?String(ids.filter(id=>day.entries[id]?.mode==='AVAILABLE').length):'-';
  }),label+' soma somente as duas listas da mesma função');
 }
 for(const [drawing,dates] of [[weekly,weekDates(saved.date)],[monthly,month.dates]]){
  checkGroupRows(drawing,data,dates,expectedGroups);
  let previous=-1;
  for(const [group,label] of expectedGroups){
   const header=drawing.texts.findIndex(t=>t.value===group.toLocaleUpperCase('pt-BR'));
   const total=drawing.texts.findIndex(t=>t.value===label);
   assert.ok(header>previous&&total>header,group+' precisa aparecer depois do grupo anterior');
   previous=total;
  }
 }
 assert.equal(month.dates[0],'2026-12-14');
 assert.equal(month.dates.at(-1),'2027-01-03');
});

test('overlay manual aparece apenas a partir da data de início e não preenche dias sem escala',async()=>{
 const {delivery}=disclosureFixtures(),spares=delivery.staff.slice(-2).map(p=>p.id);
 delivery.staff=delivery.staff.filter(p=>!spares.includes(p.id));
 delivery.intermittent={people:[
  {id:'manual-driver',name:'Motorista Manual',role:'DRIVER',starts_on:'2026-12-16'},
  {id:'manual-helper',name:'Ajudante Manual',role:'HELPER',starts_on:'2026-12-17'},
 ],assignments:[
  {person_id:'manual-driver',date:'2026-12-16',mode:'ROUTE',revision:1},
  {person_id:'manual-driver',date:'2026-12-18',mode:'UNASSIGNED',revision:1},
  {person_id:'manual-helper',date:'2026-12-17',mode:'REST',revision:1},
  {person_id:'manual-helper',date:'2026-12-18',mode:'ROUTE',revision:1},
 ]};
 const plan=generateMonth(delivery,'2026-12-01','pdf-overlay').plan;
 const before=structuredClone({delivery,plan});
 const data=deliveryReportPdfData(delivery,plan,'Matriz Caicó'),monthly=recordPdfDrawing(PDFLib),weekly=recordPdfDrawing(PDFLib);
 const reportDay=date=>data.days.find(d=>d.date===date)?.entries;
 assert.equal(reportDay('2026-12-15')['manual-driver'],undefined);
 assert.equal(reportDay('2026-12-16')['manual-helper'],undefined);
 assert.equal(reportDay('2026-12-16')['manual-driver'].mode,'AVAILABLE');
 assert.equal(reportDay('2026-12-17')['manual-driver'].mode,'UNASSIGNED');
 assert.equal(reportDay('2026-12-17')['manual-helper'].mode,'REST');
 assert.equal(reportDay('2026-12-18')['manual-driver'].mode,'UNASSIGNED');
 assert.equal(reportDay('2026-12-18')['manual-helper'].mode,'AVAILABLE');
 const dates=weeklyDates(),expected=[
  ['Motoristas','MOTORISTAS REGULARES ESCALADOS'],
  ['Motoristas intermitentes','MOTORISTAS INTERMITENTES ESCALADOS'],
  ['Ajudantes','AJUDANTES REGULARES ESCALADOS'],
  ['Ajudantes intermitentes','AJUDANTES INTERMITENTES ESCALADOS'],
 ];
 function weeklyDates(){return weekDates('2026-12-14');}
 await renderSchedulePdf(data,dates[0],weekly.library);
 await renderMonthlySchedulePdf(data,monthly.library);
 checkGroupRows(weekly,data,dates,expected);
 checkGroupRows(monthly,data,monthlyScheduleModel(data).dates,expected);
 assert.deepEqual({delivery,plan},before);
});
