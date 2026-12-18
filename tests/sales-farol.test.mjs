import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const js=await read('src/vendas/sales-farol.js');
const core={};vm.runInNewContext(js,core);
const {catalog,score,calculate,view}=core.DISB_SALES_FAROL;
const commercial=catalog.commercial.groups.flatMap(g=>g[1]),price=catalog.price.groups.flatMap(g=>g[1]);
test('catálogo fiel: 23 e 4 indicadores, pesos independentes e meta de serviço 65%/62%',()=>{
 assert.equal(commercial.length,23);assert.equal(price.length,4);
 assert.equal(score(catalog.commercial).max,100);assert.equal(score(catalog.price).max,100);
 assert.equal(commercial.find(d=>d.id==='pilar-servico').target,65);assert.equal(price[0].target,62);
 assert.deepEqual(Array.from(price,d=>d.weight),[40,30,15,15]);
 assert.equal(commercial.filter(d=>!d.weight).length,5);
});
test('sem lançamento, zero, expurgo e pontos de exceção não se confundem',()=>{
 const d=price[0];assert.equal(calculate(d).points,null);
 assert.equal(calculate(d,{actual:0}).points,0);assert.equal(calculate(d,{actual:62}).points,40);
 assert.equal(calculate(d,{target:0,actual:0}).points,null);
 assert.equal(calculate(d,{actual:60,expunged:true}).points,null);
 assert.equal(calculate(price[2],{points:15,note:'Exceção aprovada'}).points,15);
 assert.equal(calculate(commercial.find(d=>d.id==='falta-teorica'),{target:5.7,actual:3.7}).points,null);
 assert.equal(calculate(commercial.find(d=>d.id==='falta-teorica'),{target:5.7,actual:3.7,attainment:64.1,points:0}).ratio,64.1);
});
test('mês e acumulado são posições independentes e observações são escapadas',()=>{
 const text=view(catalog.price,'2026-11','Matriz',{month:{'pilar-servico':{actual:57.4,note:'<b>teste</b>'}},year:{'pilar-servico':{actual:68}}});
 assert.match(text,/57,4%/);assert.match(text,/68%/);assert.match(text,/0 \/ 40/);assert.match(text,/40 \/ 40/);
 assert.match(text,/&lt;b&gt;teste/);assert.doesNotMatch(text,/<b>teste/);
});
test('duas abas dentro de Farol de Metas e os arquivos offline são registrados',async()=>{
 const h=await read('index.html'), code=await read('app.js'), sw=await read('sw.js');
 const d=parseHTML(h).document;const nav=d.querySelector('[data-module=sales-farol]');
 assert.equal(nav.closest('[data-area]').dataset.area,'vendas');
 assert.deepEqual([...nav.querySelectorAll('[data-view]')].map(x=>x.textContent.trim()),['Gerente Comercial','Gerente de Preço']);
 for(const b of nav.querySelectorAll('[data-view]'))assert.equal(b.dataset.permissionAny,d.getElementById('view-'+b.dataset.view).dataset.permissionAny);
 assert.match(code,/salesFarolModule\?\.enter\(name\)/);assert.match(sw,/sales-farol\.css\?v=1/);assert.match(sw,/sales-farol\.js\?v=1/);
});
test('admin lança com revisão e consulta fica sem formulário para gerente',async()=>{
 const {document,Event}=parseHTML('<section id="view-sales-farol-price"><div data-sf-root></div></section>');
 const calls=[],allow=new Set(['SALES_FAROL_MANAGE']);
 const ctx={document,confirm:()=>true,FormData:class{get(k){return ({target:'62',actual:'62',note:''})[k]??null;} }};vm.runInNewContext(js,ctx);
 const ui=ctx.DISB_SALES_FAROL.create({context:()=>({unit:'Matriz',user:{id:'gestor'},client:{rpc:async(_,p)=>{calls.push(p);return {data:{month:p.p_op==='SAVE'?{'pilar-servico':{target:62,actual:62}}:{},year:{},revision:p.p_op==='SAVE'?4:3}};}}}),hasPermission:p=>allow.has(p),notify:()=>{}});
 await ui.enter('sales-farol-price');
 assert.match(document.querySelector('table').textContent,/Base AD c\/task/);
 const form=document.querySelector('[data-sf-form]');
 form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 await new Promise(r=>setTimeout(r,0));
 const save=calls.find(p=>p.p_op==='SAVE');assert.equal(save.p_payload.revision,3);assert.equal(save.p_payload.metric,'pilar-servico');assert.equal(save.p_payload.row.actual,62);
 assert.match(document.querySelector('table').textContent,/40 \/ 40/);
 allow.clear();allow.add('SALES_FAROL_PRICE');await ui.enter('sales-farol-price');assert.equal(document.querySelector('[data-sf-form]'),null);
});
