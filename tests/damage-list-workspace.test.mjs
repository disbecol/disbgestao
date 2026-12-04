import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import {parseHTML} from 'linkedom';
const read=path=>fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
function harness(){
 const {document}=parseHTML(read('index.html')),downloads=[];Object.defineProperty(document,'readyState',{value:'loading'});document.addEventListener=()=>{};
 const context=vm.createContext({document,window:{addEventListener(){}},navigator:{onLine:true},console:{log(){},warn(){},error(){},info(){}},setTimeout,clearTimeout,setInterval(){},clearInterval(){},URL});
 vm.runInContext(read('src/avarias/damage-workspace.js'),context);
 vm.runInContext(read('app.js').replace(/\}\)\(\);\s*$/,`window.listTest={setup(rows,unit){adminAvarias=rows;activeUnit=unit;},render:renderAdminAvarias,filter:filteredAdminAvarias,export:exportDeliveryDamageCsv};downloadCsv=(name,rows)=>downloads.push({name,rows});})();`),vm.createContext(Object.assign(context,{downloads})));
 const rows=[{id:'mixed',status:'PARCIAL',customer_code:'40',customer_name:'Mercado de exemplo',city:'Caicó',delivery_name:'João',occurrence_date:'2026-12-01',map_number:'100',damage_items:[{status:'PENDENTE',product_text:'988 - BRAHMA',lot:'ABC'},{status:'LANCADO',product_text:'982 - SKOL',lot:'DEF'}]},
 {id:'approved',status:'APROVADO',customer_code:'41',customer_name:'Outro cliente',city:'Caicó',delivery_name:'Maria',damage_items:[{status:'APROVADO',product_text:'988 - BRAHMA',lot:'ABC'}]},
 {id:'done',status:'ENTREGUE',customer_code:'42',customer_name:'Cliente atendido',city:'Caicó',delivery_name:'João',damage_items:[{status:'ENTREGUE'}]}];
 document.getElementById('avAdminBusca').value='';Object.defineProperty(document.getElementById('avAdminStatus'),'value',{value:'',writable:true});
 const api=context.window.listTest;api.setup(rows,'Matriz Caicó');api.render();
 return {document,api,rows,downloads,stage:key=>document.querySelector(`[data-damage-list-stage="${key}"]`),shown:()=>[...document.querySelectorAll('#tbodyAvariasAdmin [data-id]')].map(b=>b.dataset.id)};
}
test('as etapas contam produtos e mantêm uma ocorrência parcial nas etapas que precisam de ação',()=>{
 const c=harness();assert.equal(c.stage('review').querySelector('strong').textContent,'1');assert.equal(c.stage('deliver').querySelector('strong').textContent,'1');assert.equal(c.shown().length,3);
 c.stage('review').click();assert.deepEqual(c.shown(),['mixed']);c.stage('deliver').click();assert.deepEqual(c.shown(),['mixed']);assert.equal(c.stage('deliver').getAttribute('aria-pressed'),'true');
 c.stage('all').click();assert.equal(c.shown().length,3);
});
test('a busca e a exportação seguem a etapa escolhida e a unidade nova reinicia o filtro',()=>{
 const c=harness();c.stage('launch').click();c.api.export();assert.equal(c.downloads[0].rows.length,2);assert.equal(c.downloads[0].rows[1][c.downloads[0].rows[0].indexOf('Codigo PDV')],'41');
 c.document.getElementById('avAdminBusca').value='João';c.api.render();assert.equal(c.shown().length,0);assert.match(c.document.getElementById('tbodyAvariasAdmin').textContent,/Nenhuma avaria/);
 c.api.setup(c.rows,'Filial Pau dos Ferros');c.api.render();assert.deepEqual(c.shown(),['mixed','done']);assert.equal(c.stage('all').getAttribute('aria-pressed'),'true');
});
test('a situação geral continua independente da etapa e nomes são tratados como texto',()=>{
 const c=harness();c.rows[0].customer_name='<img src=x onerror=alert(1)>';c.api.render();assert.equal(c.document.querySelector('#tbodyAvariasAdmin img'),null);assert.match(c.document.getElementById('tbodyAvariasAdmin').textContent,/<img/);
 c.document.getElementById('avAdminStatus').value='PARCIAL';c.api.render();assert.deepEqual(c.shown(),['mixed']);c.stage('launch').click();assert.equal(c.shown().length,0);
});

test('a lista mostra os dados de cada produto e mantém caixas e unidades separadas',()=>{
 const c=harness();Object.assign(c.rows[0].damage_items[0],{id:'p1',quantity:12,quantity_unit:'UNIDADE',reason:'Quebrado'});Object.assign(c.rows[0].damage_items[1],{id:'p2',quantity:2,quantity_unit:'CAIXA',reason:'Furada'});c.api.render();
 const row=c.document.querySelector('#tbodyAvariasAdmin tr'),products=row.querySelectorAll('.dv-list-product');assert.equal(products.length,2);assert.match(products[0].textContent,/988 - BRAHMA/);assert.match(products[0].textContent,/Quebrado/);assert.match(products[0].textContent,/12 un\./);assert.match(products[0].textContent,/Lote: ABC/);assert.match(products[0].textContent,/Aguardando análise/);assert.match(products[1].textContent,/2 cx\./);assert.match(products[1].textContent,/Aguardando entrega/);assert.equal(products[0].querySelector('[data-damage-lot-request]').dataset.damageLotRequest,'mixed');assert.match(row.querySelector('.dv-list-product-count').textContent,/12 un\. · 2 cx\./);
});

test('a paginação limita a tela sem limitar a exportação das ocorrências filtradas',()=>{
 const c=harness(),rows=Array.from({length:27},(_,i)=>({...c.rows[0],id:'r'+i,customer_code:String(100+i)}));c.api.setup(rows,'Matriz Caicó');c.api.render();assert.equal(c.shown().length,25);const controls=c.document.querySelectorAll('.dv-list-pagination button');controls[1].click();assert.deepEqual(c.shown(),['r25','r26']);c.api.export();assert.equal(c.downloads[0].rows.length,55);controls[0].click();assert.equal(c.shown().length,25);
});

test('ocorrências extensas começam compactas, expandem todos os produtos e preservam a escolha até trocar de unidade',()=>{
 const c=harness();c.rows[0].damage_items=Array.from({length:6},(_,i)=>({id:'i'+i,product_text:'Produto '+i,status:i===5?'APROVADO':'PENDENTE',quantity:i+1,quantity_unit:'UNIDADE',lot:'L'+i,reason:'Quebra'}));c.api.render();let extra=c.document.querySelector('.dv-list-extra');assert.equal(extra.hidden,true);assert.equal(extra.querySelectorAll('.dv-list-product').length,4);c.document.querySelector('.dv-list-expand').click();assert.equal(extra.hidden,false);assert.equal(c.document.querySelector('.dv-list-expand').getAttribute('aria-expanded'),'true');c.api.render();assert.equal(c.document.querySelector('.dv-list-extra').hidden,false);c.api.setup(c.rows,'Outra unidade');c.api.render();assert.equal(c.document.querySelector('.dv-list-extra').hidden,true);c.stage('launch').click();assert.match(c.document.querySelector('.dv-list-product').textContent,/Produto 5/);assert.ok(c.document.querySelector('.dv-list-progress').textContent.includes('para lançar'));
});
