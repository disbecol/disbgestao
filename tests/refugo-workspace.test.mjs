import test from 'node:test';
import assert from 'node:assert/strict';
import {createRefugoHarness} from './helpers/refugo-module-harness.mjs';

const unit='Matriz Caicó',stamp='2026-11-30T10:00:00Z';
const type={id:'type',kind:'TYPE',name:'600ml Verde',map_field:'g600_green',active:true};
const reason={id:'reason',kind:'REASON',name:'Quebrada',active:true};
const session={id:'session',unit,map_number:'123450',status:'OPEN',created_by_name:'Pessoa',started_at:stamp,map_limits:{g600_green:240}};
const change=(h,id,value,event='input')=>{
 const el=h.document.getElementById(id);
 el.value=value;
 el.dispatchEvent(new h.window.Event(event,{bubbles:true}));
};

test('totais do vasilhame são atualizados sem perder observação e excesso não é gravado',async()=>{
 const items=[{id:'running',session_id:'session',type_name:type.name,map_field:type.map_field,status:'RUNNING',planned_quantity:24,started_at:stamp}];
 const h=createRefugoHarness({catalog:[type,reason],openSessions:[session],items});h.refugo.bind();
 await h.enter('refugo-afericao');await h.click(h.document.querySelector('[data-refugo-resume]'));
 change(h,'refugoNote','Observação mantida');
 const reasonInput=h.document.querySelector('[data-refugo-reason]');reasonInput.value='3';reasonInput.dispatchEvent(new h.window.Event('input',{bubbles:true}));
 assert.deepEqual([...h.document.querySelectorAll('#refugoLiveTotals strong')].map(e=>e.textContent),['24','3','21']);
 change(h,'refugoQuantity','2');
 assert.match(h.document.querySelector('#refugoLiveTotals').textContent,/Refugados excedem aferidos/);
 assert.equal(h.document.getElementById('refugoNote').value,'Observação mantida');
 await h.click(h.document.querySelector('[data-refugo-action="finish-item"]'));
 assert.equal(h.calls.filter(call=>call.name==='finish_refugo_item').length,0);
 assert.match(h.toasts.at(-1)[0],/total refugado/);
 h.refugo.reset();
});

test('busca e situação filtram o histórico sem restringir o CSV diário',async()=>{
 const other={...session,id:'other',map_number:'123451',status:'COMPLETED',created_by_name:'João'};
 const items=[session,other].map(s=>({id:'item-'+s.id,session_id:s.id,type_name:type.name,status:'COMPLETED',started_at:stamp,ended_at:'2026-11-30T10:05:00Z',quantity_checked:10,quantity_rejected:0,refugo_item_reasons:[]}));
 const h=createRefugoHarness({history:[session,other],items});h.refugo.bind();await h.enter('refugo-historico');
 change(h,'refugoHistoryStatus','COMPLETED','change');change(h,'refugoHistorySearch','joao');
 assert.match(h.document.getElementById('refugoHistoryResultCount').textContent,/1 mapa/);
 assert.equal(h.document.querySelector('[data-refugo-view]').dataset.refugoView,'other');
 change(h,'refugoHistoryDate','2026-11-30');await h.click(h.document.getElementById('refugoDailyCsv'));
 const [headers,...rows]=h.exported.matrix;
 assert.deepEqual(rows.map(row=>row[headers.indexOf('Mapa')]).sort(),['123450','123451']);
 assert.equal(h.calls.filter(call=>call.type==='rpc').length,0);
});

test('busca de catálogo mantém a edição e o salvamento do item correto',async()=>{
 const h=createRefugoHarness({catalog:[type,{...reason,active:false}]});h.refugo.bind();await h.enter('refugo-cadastros');
 await h.click(h.document.querySelector('[data-refugo-edit="type"]'));change(h,'refugoCatalogName','Nome revisado');
 change(h,'refugoCatalogSearch','quebrada');
 assert.equal(h.document.querySelectorAll('.refugo-catalog-card').length,1);
 assert.match(h.document.querySelector('.refugo-catalog-card').textContent,/Inativo/);
 assert.equal(h.document.getElementById('refugoCatalogName').value,'Nome revisado');
 assert.match(h.document.getElementById('refugoCatalogTitle').textContent,/Editar tipo/);
 h.document.getElementById('refugoCatalogForm').dispatchEvent(new h.window.Event('submit',{bubbles:true,cancelable:true}));
 await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));
 const call=h.calls.find(call=>call.name==='save_refugo_catalog_v2');assert.equal(call.args.p_id,'type');assert.equal(call.args.p_name,'Nome revisado');assert.equal(call.args.p_map_field,'g600_green');assert.equal(call.args.p_kind,'TYPE');assert.equal(call.args.p_active,true);
});

test('iniciar, aferir e finalizar mantém os contratos de gravação e os totais',async()=>{
 const openSessions=[],items=[];
 const h=createRefugoHarness({catalog:[type,reason],openSessions,items,rpc:async(name,args)=>{
  if(name==='start_refugo_session_v2'){openSessions.push({...session});return {data:{...session},error:null};}
  if(name==='start_refugo_item_v2'){items.push({id:'new-item',session_id:'session',status:'RUNNING',type_name:type.name,map_field:type.map_field,planned_quantity:args.p_quantity_planned,started_at:stamp});return {data:items[0],error:null};}
  if(name==='finish_refugo_item'){Object.assign(items[0],{status:'COMPLETED',quantity_checked:args.p_quantity_checked,quantity_rejected:args.p_reasons.reduce((sum,r)=>sum+r.quantity,0),ended_at:'2026-11-30T10:05:00Z',refugo_item_reasons:[]});return {data:items[0],error:null};}
  if(name==='complete_refugo_session'){openSessions.splice(0);return {data:{...session,status:'COMPLETED'},error:null};}
  throw Error('Unexpected mutation '+name);
 }});h.refugo.bind();await h.enter('refugo-afericao');
 change(h,'refugoMap','123450');await h.click(h.document.querySelector('[data-refugo-action="start"]'));
 change(h,'refugoType','type','change');change(h,'refugoStartQuantity','24');
 assert.match(h.document.getElementById('refugoStartLimit').textContent,/240 unidades/);
 await h.click(h.document.querySelector('[data-refugo-action="start-item"]'));
 const input=h.document.querySelector('[data-refugo-reason]');input.value='2';
 await h.click(h.document.querySelector('[data-refugo-action="finish-item"]'));
 assert.deepEqual([...h.document.querySelectorAll('.refugo-session-stats strong')].map(e=>e.textContent),['1','24','2','22']);
 assert.match(h.document.getElementById('refugoStartLimit').textContent,/Selecione/);
 await h.click(h.document.querySelector('[data-refugo-action="complete"]'));
 assert.ok(h.document.getElementById('refugoMap'));assert.deepEqual(h.calls.filter(c=>c.type==='rpc').map(c=>c.name),['start_refugo_session_v2','start_refugo_item_v2','finish_refugo_item','complete_refugo_session']);
 assert.deepEqual(Object.keys(h.calls.find(c=>c.name==='finish_refugo_item').args).sort(),['p_item_id','p_note','p_quantity_checked','p_reasons']);
 h.refugo.reset();
});
