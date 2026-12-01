import test from 'node:test';import assert from 'node:assert/strict';import {formsThemeHarness} from './helpers/forms-theme-harness.mjs';import {definition,responses} from './helpers/forms-theme-fixtures.mjs';
function fixture(){const specs=[['fefo','DTO - FEFO','Armazém',10],['entrega','DTO - Entrega','Entrega',8],['epi','DTO - EPI','Segurança do Trabalho',0],['na','DTO - Repack','Armazém',null]],defs=[],rows=[];for(const [id,name,area,ok]of specs){const def=structuredClone(definition);Object.assign(def,{id,name,area});defs.push(def);const row=structuredClone(responses.find(r=>r.id==='good'));Object.assign(row,{id:'response-'+id,form_id:id,form_name:name,form_area:area});Object.values(row.answers.__evaluations.worker).forEach((a,i)=>a.value=ok===null?'NA':i<ok?'YES':'NO');rows.push(row);}return {form_definitions:defs,form_responses:rows};}
test('mostra ícones por área, mantém os percentuais e distingue ausência de pontuação de zero',async()=>{const h=formsThemeHarness({db:fixture()});await h.enter('forms-report');assert.equal(h.document.querySelectorAll('.fm-process-card').length,4);assert.deepEqual([...h.document.querySelectorAll('.fm-process-area-head h3')].map(e=>e.textContent),['Armazém','Entrega','Segurança']);const card=id=>h.get('.fm-process-open[data-id="'+id+'"]').closest('.fm-process-card');assert.equal(card('fefo').querySelector('.fm-process-score').textContent,'100%');assert.equal(card('epi').querySelector('.fm-process-score').textContent,'0%');assert.equal(card('na').querySelector('.fm-process-score').textContent,'—');assert.match(card('na').textContent,/Sem itens pontuados/);assert.equal(h.writes.length,0);h.destroy();});
test('alternar ícones e lista preserva resultados e filtros e o cartão abre as aplicações do formulário correto',async()=>{const db=fixture(),h=formsThemeHarness({db});await h.enter('forms-report');const text=h.get('.fm-process-results').textContent;const list=[...h.document.querySelectorAll('.fm-process-view button')].find(b=>b.textContent==='Lista');list.click();await h.settle();assert.equal(h.document.querySelectorAll('.fm-process-results .fm-table tbody tr').length,4);const f=h.get('[data-fm-filter="form"]').value;await h.change('[data-fm-filter="area"]','Armazém');await h.click('[data-fm-action="filter"]');assert.ok(h.document.querySelector('.fm-process-results .fm-table'));assert.equal(h.document.querySelectorAll('.fm-process-results .fm-table tbody tr').length,2);assert.equal(h.get('[data-fm-filter="form"]').value,f);[...h.document.querySelectorAll('.fm-process-view button')].find(b=>b.textContent==='Ícones').click();await h.settle();assert.equal(h.document.querySelectorAll('.fm-process-card').length,2);await h.click('.fm-process-open[data-id="fefo"]');assert.equal(h.get('[data-fm-filter="form"]').value,'fefo');assert.equal(h.get('.fm-report-tabs button.active').dataset.id,'applications');assert.equal(h.writes.length,0);assert.ok(text.includes('Resultados por formulário'));h.destroy();});
test('o Excel de um cartão contém apenas as aplicações daquele formulário',async()=>{
 const db=fixture();
 for(const row of db.form_responses)row.code='DTO-EXPORT-'+row.form_id;
 const h=formsThemeHarness({db});
 try{
  await h.enter('forms-report');
  await h.click('.fm-process-card [data-fm-action="export-form"][data-id="fefo"]');
  assert.equal(h.downloads.length,1);
  assert.match(h.downloads[0].name,/\.xlsx$/);
  const xlsx=await h.downloads[0].blob.text();
  assert.ok(xlsx.includes('DTO-EXPORT-fefo'));
  assert.ok(!xlsx.includes('DTO-EXPORT-entrega'));
  assert.ok(!xlsx.includes('DTO-EXPORT-epi'));
  assert.equal(h.writes.length,0);
 }finally{h.destroy();}
});
