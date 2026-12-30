import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {webcrypto} from 'node:crypto';
import {parseHTML} from 'linkedom';
import {cascade,contrast} from './helpers/css-cascade.mjs';
const require=createRequire(import.meta.url),R=require('../src/devolucoes/returns.js'),G=require('../src/devolucoes/returns-google.js'),code=readFileSync(new URL('../src/devolucoes/returns-ui.js',import.meta.url),'utf8');
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Fortaleza'}).format(new Date());
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const sample={reports:[{operation_date:today,customer_code:'42',customer_name:'Loja <script>',map_number:'1',city:'Caicó',driver:'Pessoa',helper1:'A',amount_cents:123400,volume_hl:3.5,reason:'Recusa',seller:'Vendedor'}],cases:[],routes:[{operation_date:today,planned_outlets:100,planned_hl:300}],goals:[],penalties:[],penalty_rules:{rules:{'2':7,'3':10,'4':20,'5':30,'6':35,'7':40},revision:0,calculation:'rolling_60_v1'},window_from:R.dateShift(today,-59),window_to:today,imports:[],at:new Date().toISOString()};
const reasonCatalog=[...readFileSync(new URL('../supabase/migrations/20261118130424_returns_reason_owners_and_exclusions.sql',import.meta.url),'utf8').matchAll(/\('(\d+)','([^']+)','(MERCADO|LOGISTICA|VENDAS)'\)/g)].map(([,reason_code,description,responsible])=>({reason_key:'C:'+reason_code,reason_code,description,responsible}));
function harness({rpc,permissions=['RETURNS_VIEW','RETURNS_EDIT','RETURNS_IMPORT'],confirm=()=>true,sellers,omitSnapshotCatalog=false}={}){
 const {document}=parseHTML(`<html><body><main id="appShell">${Object.keys(R.VIEWS).map(v=>`<section id="view-${v}" class="view active"></section>`).join('')}</main></body></html>`),window={},events={},wevents={},calls=[],timers=[],toasts=[],downloads=[],navigations=[];let printCalls=0;window.print=()=>{printCalls++;};
 let unit='Matriz Caicó',units=['Matriz Caicó','Filial Pau dos Ferros'],data=structuredClone(sample);
 const client={rpc:async(name,args)=>{calls.push({name,args});if(rpc)return rpc(name,args);const value=structuredClone(name==='returns_penalty_rules'?data.penalty_rules:name==='returns_reason_catalog'?(data.reason_catalog||[]):name==='returns_penalty_period_snapshot'?{rows:data.period_rows||data.reports||[]}:data);if(name==='returns_snapshot'&&omitSnapshotCatalog)delete value.reason_catalog;return {data:value,error:null};},from:table=>{const filters={};return {select(){return this;},eq(name,value){filters[name]=value;return this;},order(){return this;},limit(){return this;},then(resolve,reject){calls.push({name:'select:'+table,args:filters});return Promise.resolve({data:structuredClone(table==='delivery_return_penalty_audit'?data.penalty_history||[]:(data.goals||[]).filter(g=>g.month===filters.month)),error:null}).then(resolve,reject);}};},channel:()=>({on(){return this;},subscribe(){return this;}}),removeChannel:()=>{}};
 document.addEventListener=(name,fn)=>{(events[name]||=[]).push(fn);};window.addEventListener=(name,fn)=>{wevents[name]=fn;};window.DISB_RETURNS=R;window.DISB_RETURNS_GOOGLE={...G,create:()=>({sync:async()=>({skipped:true}),stop(){},pending:()=>false})};
 class FormData {constructor(form){this.items=[...form.querySelectorAll('input,select,textarea')].filter(e=>e.name&&!e.disabled).map(e=>[e.name,e.value||'']);} [Symbol.iterator](){return this.items[Symbol.iterator]();}}
 const ctx=vm.createContext({window,document,console,Intl,Date,Blob,TextEncoder,TextDecoder,crypto:webcrypto,FormData,structuredClone,confirm,setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval:()=>{},fetch:async()=>({ok:true,text:async()=>''})});
 if(sellers)window.DISB_SELLERS=sellers;
 vm.runInContext(code,ctx);
 const module=window.DISB_RETURNS_UI.create({context:()=>({client,user:{id:'u1'},unit,units}),hasPermission:p=>permissions.includes(p),toast:(...x)=>toasts.push(x),modal:options=>{document.getElementById('test-modal')?.remove();const box=document.createElement('div');box.id='test-modal';box.innerHTML=options.html;document.body.append(box);},closeModal:()=>document.getElementById('test-modal')?.remove(),loadScript:()=>{},navigate:destination=>navigations.push(destination),download:(name,blob)=>downloads.push({name,blob})});
 const click=async(el)=>{for(const fn of events.click||[])await fn({target:el});};
 return {module,document,window,events,wevents,calls,timers,toasts,downloads,navigations,click,setUnit:u=>unit=u,setUnits:u=>units=u,setData:d=>data=d,get printCalls(){return printCalls;}};
}
test('tempo insuficiente consulta a unidade autorizada e abre histórico anterior fora do filtro',async()=>{
 const h=harness({permissions:['RETURNS_VIEW'],rpc:async(name,args)=>({data:name==='returns_insufficient_page'?{rows:[{operation_date:today,customer_code:'42',customer_name:'Cliente',map_number:'1',previous_count:1}],has_more:true}:name==='returns_insufficient_history'?{rows:[{operation_date:'2020-01-01',map_number:'2'}],has_more:false}:sample,error:null})});
 await h.module.enter('returns-insufficient');const root=h.document.querySelector('#view-returns-insufficient');assert.match(root.textContent,/1 anterior/);
 await h.click(root.querySelector('[data-rt-action=insufficient-history]'));assert.match(h.document.querySelector('#test-modal').textContent,/01\/01\/2020/);
 const history=h.calls.find(c=>c.name==='returns_insufficient_history');assert.equal(history.args.p_unit,'Matriz Caicó');assert.equal(history.args.p_customer,'42');assert.equal(history.args.p_date,today);
 await h.click(root.querySelector('[data-rt-action=insufficient-next]'));assert.equal(h.calls.filter(c=>c.name==='returns_insufficient_page').at(-1).args.p_offset,50);
 h.setUnits(['Matriz Caicó']);await h.module.enter('returns-insufficient');assert.equal(root.querySelectorAll('[data-rt-action=insufficient-unit]').length,1);h.module.stop();
});
test('tempo insuficiente descarta respostas atrasadas ao trocar de unidade',async()=>{
 let resolveOld;const h=harness({permissions:['RETURNS_VIEW'],rpc:async(name,args)=>{
  if(name!=='returns_insufficient_page')return {data:sample,error:null};
  if(args.p_unit==='Matriz Caicó')return new Promise(resolve=>{resolveOld=resolve;});
  return {data:{rows:[{operation_date:today,customer_code:'filial',customer_name:'Cliente filial',map_number:'1',previous_count:0}],has_more:false},error:null};
 }});
 const pending=h.module.enter('returns-insufficient');await flush();const root=h.document.querySelector('#view-returns-insufficient');
 await h.click([...root.querySelectorAll('[data-rt-action=insufficient-unit]')].find(b=>b.dataset.unit==='Filial Pau dos Ferros'));
 resolveOld({data:{rows:[{operation_date:today,customer_code:'matriz',customer_name:'Cliente matriz',map_number:'1',previous_count:0}],has_more:false},error:null});await pending;
 assert.match(root.textContent,/Cliente filial/);assert.doesNotMatch(root.textContent,/Cliente matriz/);h.module.stop();
});
test('as visões, auditoria e importação renderizam sem HTML de dados ou objetos acidentais',async()=>{
 const h=harness();for(const v of Object.keys(R.VIEWS)){await h.module.enter(v);const root=h.document.getElementById('view-'+v);assert.ok(root.querySelector('h1'));assert.ok(!root.innerHTML.includes('[object Object]'),v);assert.equal(root.querySelectorAll('script').length,0);}
 assert.equal(h.document.querySelectorAll('#view-returns-import .rt-source').length,6);assert.equal(h.document.querySelectorAll('#view-returns-import input[type=file]').length,0);
});
test('detalhes de uma devolução auditada permitem corrigir o motivo agrupado',async()=>{
 const h=harness({omitSnapshotCatalog:true}),report={...sample.reports[0],reason_code:'50',reason:'CARGA ERRADA ARMAZEM',original_reason:'Cliente cancelou',original_reason_code:'70',reason_correction:{revision:1,reason_code:'50',description:'CARGA ERRADA ARMAZEM',responsible:'LOGISTICA'}};
 h.setData({...sample,reports:[report],cases:[{id:'case-1',operation_date:today,customer_code:'42',map_number:'1',client_reason:'Conferido'}],monitoring:[],reason_catalog:reasonCatalog});
 await h.module.enter('returns-audited');
 await h.click(h.document.querySelector('#view-returns-audited [data-rt-action=inspect-audit]'));
 const modal=h.document.getElementById('test-modal'),form=modal.querySelector('[data-rt-correction-form]');
 assert.ok(form);assert.match(modal.textContent,/70 · Cliente cancelou/);assert.match(modal.textContent,/Motivo corrigido · 50/);assert.match(modal.textContent,/Logística/);
 assert.ok(h.calls.some(c=>c.name==='returns_reason_catalog'));assert.equal(form.querySelectorAll('option').length,42);
 assert.match(form.querySelector('[value="33"]').textContent,/Vendas/);assert.match(form.querySelector('[value="65"]').textContent,/Mercado/);
 for(const option of form.querySelectorAll('option'))option.selected=false;
 form.querySelector('[value="70"]').selected=true;
 h.setData({...sample,reports:[{...report,reason:'CLIENTE CANCELOU',reason_code:'70',reason_correction:{revision:2,reason_code:'70',description:'CLIENTE CANCELOU',responsible:'MERCADO'}}],cases:[{id:'case-1',operation_date:today,customer_code:'42',map_number:'1',client_reason:'Conferido'}],monitoring:[],reason_catalog:reasonCatalog});
 for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});
 const call=h.calls.find(c=>c.name==='returns_correct_reason');assert.equal(call.args.p_case_id,'case-1');assert.equal(call.args.p_revision,1);assert.equal(call.args.p_code,'70');assert.match(h.document.querySelector('#view-returns-audited .rt-audit-table').textContent,/Cliente cancelou/i);h.module.stop();
});
test('falha ou catálogo incompleto mostra erro em vez de uma lista vazia',async()=>{
 for(const result of [{data:null,error:new Error('Falha ao carregar catálogo')},{data:reasonCatalog.slice(0,1),error:null}]){
  const data={...sample,cases:[{id:'case-1',operation_date:today,customer_code:'42',map_number:'1'}],monitoring:[]};
  const h=harness({rpc:async name=>name==='returns_reason_catalog'?result:{data:structuredClone(data),error:null}});
  await h.module.enter('returns-audited');await h.click(h.document.querySelector('#view-returns-audited [data-rt-action=inspect-audit]'));
  const modal=h.document.getElementById('test-modal');assert.equal(modal.querySelector('[data-rt-correction-form]'),null);assert.match(modal.querySelector('[role=alert]').textContent,/Não foi possível carregar os motivos.*Atualizar/);h.module.stop();
 }
});
test('nomes da Base aparecem nos rankings, CSV e preenchimento automático da Filial',async()=>{
 const S=require('../src/shared/sellers.js');S.install(S.parse([['Matriz','','','Filial'],[130,'Nome matriz','',301,'Nome filial']]));S.setCustomers([{code:'42',branch:'Pau dos Ferros',seller_code:'301'}]);
 const h=harness({sellers:S,rpc:async name=>({data:name==='returns_lookup'?[{...sample.reports[0],seller:'999'}]:name==='returns_priority_lookup'?null:structuredClone(sample),error:null})});h.setUnit('Filial Pau dos Ferros');
 await h.module.enter('returns-sellers');const root=h.document.querySelector('#view-returns-sellers');assert.match(root.textContent,/Nome filial/);assert.doesNotMatch(root.textContent,/Nome matriz/);await h.click(root.querySelector('[data-rt-action=export]'));assert.match(await h.downloads[0].blob.text(),/Nome filial/);
 await h.module.enter('returns-monitoring');assert.ok(!h.calls.some(c=>c.name==='returns_reason_catalog'));const monitor=h.document.querySelector('#view-returns-monitoring');await h.click(monitor.querySelector('[data-rt-action=new-monitoring]'));monitor.querySelector('[name=customer_code]').value='42';await h.click(monitor.querySelector('[data-rt-action=lookup-monitoring]'));assert.equal(monitor.querySelector('[name=seller]').value,'Nome filial');h.module.stop();
});

test('Rating aparece em Devoluções e oferece links diretos para as abas Matriz e Filial',async()=>{
 const h=harness();await h.module.enter('returns-import');
 const grid=h.document.querySelector('#view-returns-import .rt-source-grid');
 assert.equal(grid.querySelectorAll('.rt-source').length,6);
 assert.ok([...grid.querySelectorAll('.rt-source strong')].some(el=>el.textContent==='PRIORIDADES - MATRIZ'));
 assert.ok([...grid.querySelectorAll('.rt-source strong')].some(el=>el.textContent==='RATING - MATRIZ'));
 const links=[...grid.querySelectorAll('.rt-source a')].filter(link=>link.href.includes('?gid='));
 assert.deepEqual(links.map(link=>link.href),[
  `https://docs.google.com/spreadsheets/d/${G.SPREADSHEET}/edit?gid=1949652663#gid=1949652663`
 ]);
 assert.doesNotMatch(grid.textContent,/Rating · Filial/);
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.match(html,/data-view="rating-clients" data-permission-any="RATING_VIEW,RATING_EDIT"[^>]*>.*Rating de clientes/);
 assert.ok(parseHTML(html).document.querySelector('[data-module="devolucoes"] [data-view="rating-clients"][data-permission-any="RATING_VIEW,RATING_EDIT"]'));
 h.setUnit('Filial Pau dos Ferros');await h.module.enter('returns-import');
 const filialGrid=h.document.querySelector('#view-returns-import .rt-source-grid');
 assert.equal(filialGrid.querySelectorAll('.rt-source').length,5);
 assert.ok([...filialGrid.querySelectorAll('.rt-source strong')].some(el=>el.textContent==='RATING - FILIAL'));
 const filialLinks=[...filialGrid.querySelectorAll('.rt-source a')].filter(link=>link.href.includes('?gid='));
 assert.deepEqual(filialLinks.map(link=>link.href),[`https://docs.google.com/spreadsheets/d/${G.SPREADSHEET}/edit?gid=1042578215#gid=1042578215`]);
 assert.doesNotMatch(filialGrid.textContent,/RATING - MATRIZ/);
});
test('Análise por raio consulta a unidade e período e exibe resultados por ocorrência',async()=>{
 const h=harness({permissions:['RETURNS_VIEW'],rpc:async(name)=>({data:name==='returns_radius_snapshot'?{available:true,matches:[{operation_date:today,customer_code:'42',map_number:'1',state:'OUTSIDE',justified:false,match_count:2}]}:sample,error:null})});await h.module.enter('returns-followup');await h.click(h.document.querySelector('[data-tab="returns-radius"]'));const root=h.document.querySelector('#view-returns-followup');assert.match(root.textContent,/Dentro e fora do raio por motorista/);assert.match(root.textContent,/Não justificada/);assert.ok(root.querySelector('.rt-radius-OUTSIDE'));assert.equal(root.querySelectorAll('script').length,0);const call=h.calls.find(c=>c.name==='returns_radius_snapshot');assert.equal(call.args.p_unit,'Matriz Caicó');assert.equal(call.args.p_to,today);
});
test('erro na fonte de raio mantém as demais abas e não declara devoluções dentro do raio',async()=>{
 const h=harness({rpc:async(name)=>name==='returns_radius_snapshot'?{data:null,error:{message:'Failed to fetch'}}:{data:sample,error:null}});await h.module.enter('returns-followup');await h.click(h.document.querySelector('[data-tab="returns-radius"]'));assert.match(h.document.querySelector('#rt-followup-panel').textContent,/percentuais não foram calculados/);assert.ok(!h.document.querySelector('#rt-followup-panel .rt-kpis'));await h.click(h.document.querySelector('[data-tab="returns-city"]'));assert.match(h.document.querySelector('#rt-followup-panel').textContent,/Participação por cidade/);
});
test('Acompanhamentos mantém nove abas lado a lado e reaproveita o período selecionado',async()=>{
 const h=harness();await h.module.enter('returns-followup');assert.equal(h.document.querySelectorAll('#view-returns-followup [role=tab]').length,9);const before=h.document.querySelector('#view-returns-followup [name=from]').value;
 await h.click(h.document.querySelector('#view-returns-followup [data-tab="returns-city"]'));assert.equal(h.document.querySelector('#view-returns-followup [role=tab][aria-selected=true]').textContent,'Cidades');assert.equal(h.document.querySelector('#view-returns-followup [name=from]').value,before);assert.match(h.document.querySelector('#rt-followup-panel').textContent,/Participação por cidade/);
 const target=h.document.querySelector('#view-returns-followup [data-tab="returns-city"]');for(const fn of h.events.keydown)fn({target,key:'ArrowRight',preventDefault(){}});assert.equal(h.document.querySelector('#view-returns-followup [role=tab][aria-selected=true]').textContent,'Clientes');assert.match(h.document.querySelector('#rt-followup-panel').textContent,/Top 5 clientes por valor/);
});
test('Cidade e QLP removem detalhamento repetido, e Metas fica fora do Resumo',async()=>{
 const h=harness();await h.module.enter('returns-followup');const root=h.document.querySelector('#view-returns-followup');assert.ok(!root.textContent.includes('Metas do mês'));assert.ok(!root.querySelector('[data-rt-action=goal]'));
 for(const tab of ['returns-city','returns-team','returns-reasons','returns-clients']){await h.click(root.querySelector(`[data-tab="${tab}"]`));assert.ok(!root.textContent.includes('Devoluções do período'));assert.ok(!root.textContent.includes('DROP'));}
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/data-view="returns-goals"[^>]*>.*Metas/);
});
test('Metas permite selecionar outro mês e salva na unidade e no mês exibidos',async()=>{
 const h=harness();h.setData({...sample,goals:[{month:'2026-02-01',outlet_rate:.02,hl_rate:.01}]});await h.module.enter('returns-goals');let root=h.document.querySelector('#view-returns-goals');let month=root.querySelector('[data-rt-goal-month]');month.value='2026-02';for(const fn of h.events.change)await fn({target:month});assert.ok(root.textContent.includes('2%'));assert.ok(!root.querySelector('[data-rt-filter-form]'));assert.deepEqual(h.calls.at(-1),{name:'select:delivery_return_goals',args:{unit:'Matriz Caicó',month:'2026-02-01'}});
 await h.click(root.querySelector('[data-rt-action=goal]'));const form=h.document.querySelector('[data-rt-goal-form]');form.querySelector('[name=outlet]').value='3,5';form.querySelector('[name=hl]').value='';for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});const saved=h.calls.find(c=>c.name==='returns_save_goal');assert.equal(saved.args.p_unit,'Matriz Caicó');assert.equal(saved.args.p_month,'2026-02-01');assert.equal(saved.args.p_outlet,.035);assert.equal(saved.args.p_hl,null);
});
test('a base manual sai da navegação e só permanece a impressão por motorista',async()=>{
 const h=harness();assert.equal(R.VIEWS['returns-priorities'],undefined);assert.equal(h.document.querySelector('[data-view="returns-priorities"]'),null);await h.module.enter('returns-priority-sheet');const root=h.document.querySelector('#view-returns-priority-sheet');assert.ok(root.querySelector('[data-rt-priority-sheet-form]'));assert.ok(!root.querySelector('[data-rt-priority-form]'));
});
test('folha carrega as prioridades em uma tabela única ordenada por mapa e imprime a lista',async()=>{
 const entries=[
  {priority:{priority_date:today,customer_code:'44',customer_name:'Loja Filial',city:'Pau dos Ferros',seller:'Ana',order_amount_cents:9900,visit_day:'Sexta-feira',off_route:true,focus_client:false,reason:'Visita'},routes:[{map_number:'125',customer_name:'Loja Filial',city:'Pau dos Ferros',driver:'Motorista B'}]},
  {priority:{priority_date:today,customer_code:'42',customer_name:'Loja prioritária',city:'Caicó',seller:'Valter',order_amount_cents:12345,visit_day:'Sexta-feira',off_route:true,focus_client:true,reason:'Acompanhar'},routes:[{map_number:'123',customer_name:'Loja prioritária',city:'Caicó',driver:'Motorista A'}]},
  {priority:{priority_date:today,customer_code:'43',customer_name:'Mercado Central',city:'Caicó',seller:'João',order_amount_cents:23400,visit_day:'Sexta-feira',off_route:false,focus_client:false,reason:'Cliente foco'},routes:[{map_number:'123',customer_name:'Mercado Central',city:'Caicó',driver:'Motorista B'}]}
 ];
 const h=harness({rpc:async(name)=>name==='returns_priority_routes'?{data:entries,error:null}:{data:sample,error:null}});
 await h.module.enter('returns-priority-sheet');await flush();const root=h.document.querySelector('#view-returns-priority-sheet');
 assert.deepEqual(h.calls.filter(c=>c.name==='returns_priority_routes').map(c=>c.args.p_date),[today]);
 assert.equal(root.querySelectorAll('.rt-priority-table').length,1);assert.equal(root.querySelectorAll('.rt-priority-table tbody tr').length,3);assert.match(root.textContent,/Motorista A/);assert.match(root.textContent,/Motorista B/);
 assert.match(root.textContent,/42/);assert.match(root.textContent,/Loja prioritária/);assert.match(root.textContent,/125/);assert.match(root.textContent,/Matriz/);assert.equal(root.querySelectorAll('[data-rt-priority-sheet-form]').length,1);
 const printed=root.querySelector('.rt-priority-print-content'),styles=readFileSync(new URL('../src/devolucoes/returns.css',import.meta.url),'utf8'),rows=[...printed.querySelectorAll('.rt-priority-table tbody tr')];assert.equal(printed.querySelectorAll('table').length,1);assert.deepEqual([...printed.querySelector('.rt-priority-table thead').querySelectorAll('th')].map(th=>th.textContent),['Mapa','Motorista','Código do PDV','Nome do PDV','Revenda','Conferência']);assert.deepEqual(rows.map(row=>row.querySelector('td').textContent),['123','123','125']);assert.deepEqual(rows.map(row=>row.querySelectorAll('td')[2].textContent),['42','43','44']);assert.ok(!printed.textContent.includes('Valter'));assert.match(styles,/#view-returns-priority-sheet \.rt-priority-table-panel/);
 assert.ok(root.querySelector('[data-rt-action=print-priority-sheet]'));await h.click(root.querySelector('[data-rt-action=print-priority-sheet]'));assert.equal(h.printCalls,1);
});
test('folha mantém pendências na tabela e permite confirmar mapas ambíguos',async()=>{
 const entries=[
  {priority:{priority_date:today,customer_code:'42',customer_name:'Loja prioritária',city:'Caicó'},routes:[{map_number:'123',customer_name:'Loja prioritária',city:'Caicó',driver:'Motorista A'},{map_number:'456',customer_name:'Loja prioritária',city:'Caicó',driver:'Motorista B'}]},
  {priority:{priority_date:today,customer_code:'43',customer_name:'Loja sem motorista',city:'Caicó'},routes:[{map_number:'789',customer_name:'Loja sem motorista',city:'Caicó',driver:''}]},
  {priority:{priority_date:today,customer_code:'44',customer_name:'Cliente sem rota',city:'Caicó'},routes:[{map_number:'',customer_name:'Cliente sem rota',city:'Caicó',driver:''}]}
 ];
 const h=harness({rpc:async(name)=>name==='returns_priority_routes'?{data:entries,error:null}:{data:sample,error:null}});
 await h.module.enter('returns-priority-sheet');await flush();const root=h.document.querySelector('#view-returns-priority-sheet');
 assert.equal(root.querySelectorAll('.rt-priority-table').length,1);assert.equal(root.querySelectorAll('.rt-priority-table tbody tr').length,3);assert.match(root.textContent,/A confirmar/);assert.match(root.textContent,/Selecione um mapa/);assert.match(root.textContent,/motorista não confirmado/);
 const picker=root.querySelector('[data-rt-priority-route]');for(const option of picker.querySelectorAll('option'))option.selected=option.value==='456';for(const fn of h.events.change)await fn({target:picker});
 assert.match(root.querySelector('.rt-priority-table').textContent,/Motorista B/);assert.equal(root.querySelectorAll('.rt-priority-table').length,1);assert.match(root.textContent,/Não encaminhar/);
});
test('folha mostra estado vazio quando não há prioridades na data',async()=>{
 const h=harness({rpc:async(name)=>name==='returns_priority_routes'?{data:[],error:null}:{data:sample,error:null}});
 await h.module.enter('returns-priority-sheet');await flush();const root=h.document.querySelector('#view-returns-priority-sheet');
 assert.match(root.textContent,/Não há prioridades cadastradas para esta data/);assert.ok(!root.querySelector('[data-rt-action=print-priority-sheet]'));
});
test('Monitoramento avisa quando o código e a data são prioridade do dia',async()=>{
 const priority={priority_date:today,customer_code:'42',customer_name:'Loja prioritária',order_amount_cents:12345,off_route:true,focus_client:true,reason:'Pedido de alto valor'};
 const h=harness({rpc:async(name)=>{if(name==='returns_priority_snapshot')return {data:{priorities:[priority]},error:null};if(name==='returns_priority_lookup')return {data:priority,error:null};if(name==='returns_lookup')return {data:[],error:null};if(name==='returns_monitoring_snapshot')return {data:{monitoring:[]},error:null};return {data:sample,error:null};}});
 await h.module.enter('returns-monitoring');const root=h.document.querySelector('#view-returns-monitoring');await h.click(root.querySelector('[data-rt-action=new-monitoring]'));
 const form=root.querySelector('[data-rt-monitor-form]');form.querySelector('[name=customer_code]').value='42';await h.click(root.querySelector('[data-rt-action=lookup-monitoring]'));
 assert.match(root.querySelector('.rt-priority-alert').textContent,/prioridade do dia/);assert.match(root.querySelector('.rt-priority-alert').textContent,/Pedido de alto valor/);
});
test('Monitoramento esclarece que a conferência encontra a linha da devolução no relatório',async()=>{
 const monitoring=[
 {operation_date:today,customer_code:'42',customer_name:'Loja A',map_number:'1',branch:'MATRIZ',driver_reason:'Fechado',driver_treatment:'Sem retorno',found_in_report:true,updated_by_name:'Ana',updated_at:new Date().toISOString()},
 {operation_date:today,customer_code:'43',customer_name:'Loja B',map_number:'2',branch:'MATRIZ',driver_reason:'Fechado',driver_treatment:'Sem retorno',found_in_report:false,updated_by_name:'Ana',updated_at:new Date().toISOString()}
 ];
 const h=harness({rpc:async(name)=>name==='returns_monitoring_snapshot'?{data:{monitoring},error:null}:{data:sample,error:null}});
 await h.module.enter('returns-monitoring');const root=h.document.querySelector('#view-returns-monitoring');
 assert.match(root.textContent,/Conferência no relatório/);assert.match(root.textContent,/Encontrada no relatório/);assert.match(root.textContent,/Sem correspondência/);
 assert.match(root.textContent,/unidade, data, código do cliente e mapa/);assert.match(root.textContent,/não valida a justificativa nem altera a auditoria/);
});

const monitoringFixture=(extra={})=>({id:'monitor-status-1',revision:3,operation_date:today,customer_code:'42',customer_name:'Cliente exemplo',map_number:'1',branch:'MATRIZ',city:'Caicó',driver:'Pessoa',driver_reason:'PDV fechado (horário comercial)',driver_treatment:'Cliente ausente',status:'EM_TRATAMENTO',found_in_report:true,updated_by_name:'Analista',updated_at:new Date().toISOString(),...extra});
const selectMonitoringValue=(control,value)=>{for(const option of control.querySelectorAll('option'))option.removeAttribute('selected');[...control.querySelectorAll('option')].find(option=>option.value===value).setAttribute('selected','');};
test('Monitoramento exige status no formulário e mantém a escolha durante busca e atualizações',async()=>{
 const h=harness({rpc:async(name)=>({data:name==='returns_lookup'?[{...sample.reports[0],driver_reason:'',status:'DEVOLVIDO'}]:name==='returns_priority_lookup'?null:structuredClone(sample),error:null})});await h.module.enter('returns-monitoring');let root=h.document.querySelector('#view-returns-monitoring');await h.click(root.querySelector('[data-rt-action=new-monitoring]'));let form=root.querySelector('[data-rt-monitor-form]'),status=form.querySelector('[name=status]');assert.ok(status.required||status.hasAttribute('required'));assert.deepEqual([...status.querySelectorAll('option')].map(o=>o.textContent),['Selecionar status','Em tratamento','Aguardando repasse','Devolvido','Devolvido parcial','Revertido']);assert.equal(status.value||'','');
 form.querySelector('[name=customer_code]').value='42';selectMonitoringValue(form.querySelector('[name=driver_reason]'),'Recusa');
 for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});assert.ok(!h.calls.some(c=>c.name==='returns_save_monitoring'));assert.ok(h.toasts.some(t=>/Selecione o status/.test(t[0])));
 form=root.querySelector('[data-rt-monitor-form]');status=form.querySelector('[name=status]');selectMonitoringValue(status,'AGUARDANDO_REPASSE');for(const fn of h.events.change)await fn({target:status});await h.click(root.querySelector('[data-rt-action=lookup-monitoring]'));assert.equal(root.querySelector('[name=status]').value,'AGUARDANDO_REPASSE');await h.timers[0]();await flush();assert.equal(root.querySelector('[name=status]').value,'AGUARDANDO_REPASSE');
 form=root.querySelector('[data-rt-monitor-form]');for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});const saved=h.calls.find(c=>c.name==='returns_save_monitoring');assert.ok(saved);assert.equal(saved.args.p_data.status,'AGUARDANDO_REPASSE');
});
test('a lista mostra status separado da conferência e permite salvar as cinco opções sem abrir edição',async()=>{
 let current=monitoringFixture();const h=harness({rpc:async(name,args)=>{if(name==='returns_set_monitoring_status'){current={...current,status:args.p_status,revision:current.revision+1};return {data:current,error:null};}return {data:name==='returns_monitoring_snapshot'?{monitoring:[current]}:sample,error:null};}});await h.module.enter('returns-monitoring');const root=h.document.querySelector('#view-returns-monitoring');assert.match(root.textContent,/Conferência no relatório/);assert.match(root.textContent,/Encontrada no relatório/);assert.ok(root.querySelector('td[data-label=Status] select'));assert.ok(!root.querySelector('[data-rt-monitor-form]'));
 for(const value of ['AGUARDANDO_REPASSE','DEVOLVIDO','PARCIAL','REVERTIDO','EM_TRATAMENTO']){const previous=current.revision,select=root.querySelector('[data-rt-monitor-status]');selectMonitoringValue(select,value);for(const fn of h.events.change)await fn({target:select});const call=h.calls.filter(c=>c.name==='returns_set_monitoring_status').at(-1);assert.equal(call.args.p_status,value);assert.equal(call.args.p_revision,previous);assert.equal(call.args.p_unit,'Matriz Caicó');assert.equal(root.querySelector('[data-rt-monitor-status]').value,value);assert.ok(root.querySelector('[data-rt-monitor-status]').classList.contains('rt-monitor-'+value));}
 assert.equal(h.calls.filter(c=>c.name==='returns_set_monitoring_status').length,5);assert.ok(!h.calls.some(c=>c.name==='returns_save_monitoring'||c.name==='returns_save_case'));await h.click(root.querySelector('[data-rt-action=edit-monitoring]'));assert.equal(root.querySelector('[name=status]').value,'EM_TRATAMENTO');
});
test('consulta mostra o status sem edição e registro antigo exige seleção sem classificar pela conferência',async()=>{
 const h=harness({permissions:['RETURNS_VIEW'],rpc:async name=>({data:name==='returns_monitoring_snapshot'?{monitoring:[monitoringFixture(),monitoringFixture({id:'legacy',customer_code:'43',status:undefined})]}:sample,error:null})});await h.module.enter('returns-monitoring');const root=h.document.querySelector('#view-returns-monitoring');assert.ok(!root.querySelector('[data-rt-monitor-status]'));assert.match(root.querySelector('td[data-label=Status]').textContent,/Em tratamento/);assert.ok(root.textContent.includes('Não informado'));assert.ok(!root.querySelector('[data-rt-action=edit-monitoring]'));
 const edit=harness({rpc:async name=>({data:name==='returns_monitoring_snapshot'?{monitoring:[monitoringFixture({status:undefined})]}:sample,error:null})});await edit.module.enter('returns-monitoring');assert.equal(edit.document.querySelector('[data-rt-monitor-status]').value||'','');assert.match(edit.document.querySelector('[data-rt-monitor-status]').textContent,/Selecionar status/);
});
test('falha de conexão restaura o status anterior e retry usa a mesma operação; conflito recarrega a revisão',async()=>{
 let current=monitoringFixture(),fail=true,conflict=false;const h=harness({rpc:async(name,args)=>{if(name==='returns_set_monitoring_status'){if(conflict)return {data:null,error:{message:'MONITORING_VERSION_CONFLICT'}};if(fail)return {data:null,error:{message:'Failed to fetch'}};current={...current,status:args.p_status,revision:current.revision+1};return {data:current,error:null};}return {data:name==='returns_monitoring_snapshot'?{monitoring:[current]}:sample,error:null};}});await h.module.enter('returns-monitoring');const root=h.document.querySelector('#view-returns-monitoring');
 let select=root.querySelector('[data-rt-monitor-status]');selectMonitoringValue(select,'PARCIAL');for(const fn of h.events.change)await fn({target:select});assert.equal(root.querySelector('[data-rt-monitor-status]').value,'EM_TRATAMENTO');assert.ok(!root.querySelector('[data-rt-monitor-status]').disabled);const first=h.calls.find(c=>c.name==='returns_set_monitoring_status');fail=false;
 select=root.querySelector('[data-rt-monitor-status]');selectMonitoringValue(select,'PARCIAL');for(const fn of h.events.change)await fn({target:select});assert.equal(h.calls.filter(c=>c.name==='returns_set_monitoring_status').at(-1).args.p_operation,first.args.p_operation);
 conflict=true;current={...current,status:'REVERTIDO',revision:99};select=root.querySelector('[data-rt-monitor-status]');selectMonitoringValue(select,'DEVOLVIDO');for(const fn of h.events.change)await fn({target:select});assert.equal(root.querySelector('[data-rt-monitor-status]').value,'REVERTIDO');assert.ok(h.toasts.some(t=>t[0].includes('outra pessoa')));
});
test('resposta confirmada preserva o status salvo mesmo se a atualização seguinte da lista falhar',async()=>{
 let current=monitoringFixture({order_amount_cents:12345}),failRead=false;
 const h=harness({rpc:async(name,args)=>{if(name==='returns_set_monitoring_status'){current={...current,status:args.p_status,revision:current.revision+1};failRead=true;const saved={...current};delete saved.order_amount_cents;return {data:saved,error:null};}if(name==='returns_monitoring_snapshot'&&failRead)return {data:null,error:{message:'Failed to fetch'}};return {data:name==='returns_monitoring_snapshot'?{monitoring:[current]}:sample,error:null};}});
 await h.module.enter('returns-monitoring');let select=h.document.querySelector('[data-rt-monitor-status]');selectMonitoringValue(select,'REVERTIDO');for(const fn of h.events.change)await fn({target:select});select=h.document.querySelector('[data-rt-monitor-status]');assert.equal(select.value,'REVERTIDO');assert.equal(select.disabled,false);assert.match(h.document.querySelector('td[data-label="Valor do pedido"]').textContent,/123,45/);assert.equal(h.calls.filter(c=>c.name==='returns_set_monitoring_status').length,1);
});
for(const theme of ['light','dark'])test(`os cinco status do Monitoramento têm as cores solicitadas e contraste (${theme})`,()=>{
 const classes=['EM_TRATAMENTO','AGUARDANDO_REPASSE','DEVOLVIDO','PARCIAL','REVERTIDO'],colors=theme==='light'?['#e8f0ff','#f0eaff','#ffe9ec','#fff4c2','#e5f5ec']:['#182e4b','#312246','#40252e','#3a321b','#1c362b'];const c=cascade({theme,markup:'<html><body><main id="appShell"><section id="view-returns-monitoring" class="rt-workspace">'+classes.map(status=>'<select class="rt-monitor-status rt-monitor-'+status+'"><option>Status</option></select>').join('')+'</section></main></body></html>'});
 for(const [i,el]of [...c.document.querySelectorAll('select')].entries()){assert.equal(c.background(el),colors[i]);assert.ok(contrast(c.value(el,'color'),c.background(el))>=4.5,classes[i]);}
});
test('menu de Devoluções organiza as telas por tarefa',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),nav=parseHTML(html).document.querySelector('[data-module="devolucoes"] .nav-module-items');
 assert.deepEqual([...nav.querySelectorAll('.nav-group-label')].map(label=>label.textContent),['Operação','Análises','Apoio diário','Dados e metas','Outros']);
 assert.deepEqual([...nav.querySelectorAll('.nav-item')].map(item=>item.dataset.view),['returns-monitoring','returns-audited','returns-penalties','returns-insufficient','returns-rlp','returns-followup','returns-priority-sheet','returns-goals','returns-import','rating-clients','queixas']);
});
test('Monitoramento oferece um modelo para cada motivo e permite recusá-lo sem perder o texto',async()=>{
 const reasons=['Horário de entrega','Não fez pedido','Cliente cancelou','PDV fechado (horário comercial)','Produto / quantidade errada','Sem dinheiro / cheque','NF errada','Endereço não encontrado','Forma de pagamento errada','Tempo insuficiente','Sem vasilhame','Pedido duplicado','Difícil acesso','Motivo operacional novo'],prompts=[];
 const h=harness({confirm:message=>{prompts.push(message);return true;}});h.setData({...sample,reason_catalog:reasons.map(description=>({description}))});await h.module.enter('returns-monitoring');const root=h.document.querySelector('#view-returns-monitoring');await h.click(root.querySelector('[data-rt-action=new-monitoring]'));
 const select=root.querySelector('[data-rt-monitor-reason]'),treatment=root.querySelector('[name=driver_treatment]');
 for(const reason of reasons){for(const option of select.querySelectorAll('option'))option.removeAttribute('selected');select.querySelector(`option[value="${reason}"]`).setAttribute('selected','');assert.equal(select.value,reason);for(const fn of h.events.change)await fn({target:select});assert.ok(treatment.value,reason);assert.match(prompts.at(-1),/Adicionar justificativa padrão/);}
 assert.equal(prompts.length,reasons.length);assert.match(treatment.value,/Motivo operacional novo/);
 for(const option of select.querySelectorAll('option'))option.removeAttribute('selected');select.querySelector('option[value="PDV fechado (horário comercial)"]').setAttribute('selected','');for(const fn of h.events.change)await fn({target:select});assert.match(treatment.value,/ele estava fechado/);
 const keep='Texto que escrevi manualmente';treatment.value=keep;for(const fn of h.events.input)fn({target:treatment});
 const declining=harness({confirm:()=>false});declining.setData({...sample,reason_catalog:[{description:'PDV fechado (horário comercial)'}]});await declining.module.enter('returns-monitoring');const otherRoot=declining.document.querySelector('#view-returns-monitoring');await declining.click(otherRoot.querySelector('[data-rt-action=new-monitoring]'));const otherSelect=otherRoot.querySelector('[data-rt-monitor-reason]'),otherTreatment=otherRoot.querySelector('[name=driver_treatment]');otherTreatment.value=keep;otherSelect.querySelector('option[value="PDV fechado (horário comercial)"]').setAttribute('selected','');for(const fn of declining.events.change)await fn({target:otherSelect});assert.equal(otherTreatment.value,keep);
});
test('Devoluções auditadas importa tratativas só para devoluções existentes e ainda não auditadas',async()=>{
 const saved=[],base={...sample,reports:[...sample.reports,{...sample.reports[0],customer_code:'43',customer_name:'Loja B'},{...sample.reports[0],customer_code:'44',customer_name:'Loja C'}],cases:[{id:'c1',operation_date:today,customer_code:'44',map_number:'1',status:'DEVOLVIDO',revision:1}],monitoring:[]};
 const h=harness({rpc:async(name,args)=>{if(name==='returns_save_case'){saved.push(args.p_data);return {data:{},error:null};}return {data:base,error:null};}});
 await h.module.enter('returns-audited');const root=h.document.querySelector('#view-returns-audited'),input=root.querySelector('[data-rt-treatment-file]');
 const csv=`Data da tentativa de entrega;Cód;Mapa;Motivo Motorista;Tratativa\n${today};42;1;Fechado;Reentregar\n${today};44;1;Recusa;Já tratada\n${today};99;1;Recusa;Sem devolução\n`;
 Object.defineProperty(input,'files',{value:[{name:'tratativas.csv',size:csv.length,arrayBuffer:async()=>new TextEncoder().encode(csv).buffer}]});
 for(const fn of h.events.change||[])await fn({target:input});await flush();
 assert.equal(saved.length,1);assert.equal(saved[0].customer_code,'42');assert.equal(saved[0].driver_treatment,'Reentregar');assert.equal(saved[0].customer_name,'Loja <script>');
 assert.match(h.document.querySelector('#view-returns-audited').textContent,/1 auditorias criadas, 1 já auditadas, 1 sem devolução/);
});
test('perfil de consulta vê as metas sem ação para editar',async()=>{
 const h=harness({permissions:['RETURNS_VIEW']});await h.module.enter('returns-goals');assert.ok(!h.document.querySelector('#view-returns-goals [data-rt-action=goal]'));
});
test('aba Clientes novos mostra o cadastro e a idade na devolução sem incluir clientes antigos',async()=>{
 const h=harness();h.setData({...sample,reports:[{...sample.reports[0],customer_name:'Cliente novo',registration_date:R.dateShift(today,-60)},{...sample.reports[0],customer_code:'43',customer_name:'Cliente antigo',registration_date:R.dateShift(today,-61)}]});await h.module.enter('returns-followup');const root=h.document.querySelector('#view-returns-followup');await h.click(root.querySelector('[data-tab="returns-new-clients"]'));assert.match(root.textContent,/Cliente novo/);assert.ok(!root.querySelector('[data-rt-content]').textContent.includes('Cliente antigo'));assert.match(root.textContent,/Idade \(dias\)/);
});
test('Devoluções reincidentes mantém o atalho antigo e o nome na navegação e na tela',async()=>{const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),app=readFileSync(new URL('../app.js',import.meta.url),'utf8'),sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8'),h=harness(),script=html.match(/<script\s+src="(src\/devolucoes\/returns\.js\?v=[^"]+)"/)[1];assert.ok(!html.includes('data-view=\"returns-recurrence\"'));assert.ok(!R.VIEWS['returns-recurrence']);assert.match(html,/data-view="returns-penalties"[^>]*>.*Devoluções reincidentes/);assert.ok(html.includes(script)&&sw.includes(script));assert.match(app,/if\(name==='returns-recurrence'\)name='returns-penalties'/);await h.module.enter('returns-penalties');assert.equal(h.document.querySelector('#view-returns-penalties h1').textContent,'Devoluções reincidentes');});
for(const theme of ['light','dark'])test(`campos manuais e automáticos ficam distintos e legíveis, sem bloquear correções (${theme})`,async()=>{
 const h=harness();await h.module.enter('returns-audited');await h.click(h.document.querySelector('#view-returns-audited [data-rt-action=audit-report]'));const form=h.document.querySelector('[data-rt-case-form]');const c=cascade({theme,width:390,markup:h.document.documentElement.outerHTML});
 const manual=c.document.querySelector('.rt-editor [name=driver_reason]'),auto=c.document.querySelector('.rt-editor [name=city]');assert.notEqual(c.background(manual),c.background(auto));
 for(const el of c.document.querySelectorAll('.rt-editor .rt-field :is(input,select,textarea),.rt-field-origin,.rt-field-legend>span')){assert.ok(contrast(c.value(el,'color'),c.background(el))>=4.5,el.outerHTML);}
 assert.match(form.querySelector('[name=city]').closest('label').textContent,/Automático/);assert.match(form.querySelector('[name=driver_reason]').closest('label').textContent,/Manual/);assert.ok(!form.querySelector('[name=city]').hasAttribute('readonly'));assert.ok(!form.querySelector('[name=city]').hasAttribute('disabled'));
});
const auditedCase=()=>({id:webcrypto.randomUUID(),revision:7,operation_date:today,customer_code:'42',customer_name:'Loja',map_number:'1',city:'Caicó',branch:'Matriz Caicó',driver:'Pessoa',helper1:'A',helper2:'B',seller:'Vendedor',order_amount_cents:123400,driver_reason:'Recusa',driver_treatment:'Tratativa já registrada',client_reason:'Cancelou',client_statement:'Justificativa preservada',status:'AGUARDANDO_REPASSE',is_drop:false,updated_by_name:'Analista',updated_at:new Date().toISOString()});
test('devolução real sem aviso prévio aparece para auditoria; quando há monitoramento, reaproveita o relato',async()=>{
 const report={...sample.reports[0],branch:'MATRIZ'},monitor={operation_date:today,customer_code:'42',map_number:'1',driver:'Motorista da rota',driver_reason:'Recusa',driver_treatment:'Motorista explicou o motivo',found_in_report:true};
 const h=harness({rpc:async(name)=>name==='returns_monitoring_snapshot'?{data:{monitoring:[monitor]},error:null}:{data:{...sample,reports:[report],cases:[]},error:null}});
 await h.module.enter('returns-audited');const root=h.document.querySelector('#view-returns-audited');
 assert.match(root.textContent,/Devoluções importadas para auditoria/);assert.match(root.textContent,/Pendente de auditoria/);assert.match(root.textContent,/Motorista explicou o motivo/);
 await h.click(root.querySelector('[data-rt-action=audit-report]'));const form=root.querySelector('[data-rt-case-form]');
 assert.equal(form.querySelector('[name=customer_code]').value,'42');assert.equal(form.querySelector('[name=driver]').value,'Motorista da rota');assert.equal(form.querySelector('[name=driver_treatment]').value,'Motorista explicou o motivo');
});
test('auditoria identifica a devolução e aceita o relato do motorista ou do cliente',async()=>{
 const h=harness();h.setData({...sample,cases:[auditedCase()]});await h.module.enter('returns-audited');
 assert.match(h.document.querySelector('.rt-audit-table thead').textContent,/Auditoria da devolução/);
 await h.click(h.document.querySelector('#view-returns-audited [data-rt-action=edit]'));
 const field=h.document.querySelector('[name=client_statement]').closest('label');
 assert.match(field.textContent,/Auditoria da devolução/);assert.equal(field.querySelector('textarea').getAttribute('placeholder'),'Relato do motorista ou do cliente');
});
test('auditoria mostra a tratativa importada sem classificá-la como motivo não informado',async()=>{
 const item={...auditedCase(),client_reason:'',client_statement:'',driver_treatment:'Texto que registrei na importação'};
 const h=harness();h.setData({...sample,cases:[item]});await h.module.enter('returns-audited');
 const cell=h.document.querySelector('.rt-audit-table tbody td[data-label="Auditoria da devolução"]');
 assert.match(cell.textContent,/Tratativa do motorista/);assert.match(cell.textContent,/Texto que registrei na importação/);assert.doesNotMatch(cell.textContent,/Motivo não informado/);
 await h.click(h.document.querySelector('#view-returns-audited [data-rt-action=inspect-audit]'));
 assert.match(h.document.querySelector('#test-modal').textContent,/Tratativa do motorista/);assert.match(h.document.querySelector('#test-modal').textContent,/Texto que registrei na importação/);
});
test('auditoria preenche tratativa vazia com o texto do Monitoramento, sem substituir a já registrada',async()=>{
 const existing=auditedCase();existing.driver_treatment='';
 const monitor={operation_date:today,customer_code:'42',map_number:'1',driver_reason:'Recusa',driver_treatment:'Tratativa vinda do Monitoramento'};
 const h=harness({rpc:async(name,args)=>{if(name==='returns_monitoring_snapshot')return {data:{monitoring:[monitor]},error:null};if(name==='returns_save_case')return {data:{},error:null};return {data:{...sample,cases:[existing]},error:null};}});
 await h.module.enter('returns-audited');let root=h.document.querySelector('#view-returns-audited');
 await h.click(root.querySelector('[data-rt-action=edit]'));let form=root.querySelector('[data-rt-case-form]');
 assert.equal(form.querySelector('[name=driver_treatment]').value,'Tratativa vinda do Monitoramento');assert.match(root.textContent,/Tratativa copiada do Monitoramento/);
 for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});
 assert.equal(h.calls.find(c=>c.name==='returns_save_case').args.p_data.driver_treatment,'Tratativa vinda do Monitoramento');
 existing.driver_treatment='Tratativa já registrada';await h.module.enter('returns-audited');root=h.document.querySelector('#view-returns-audited');
 await h.click(root.querySelector('[data-rt-action=edit]'));assert.equal(root.querySelector('[name=driver_treatment]').value,'Tratativa já registrada');
});
test('Devoluções auditadas oculta o status e preserva o valor interno ao editar',async()=>{
 let current=auditedCase();const h=harness({rpc:async(name,args)=>{if(name==='returns_save_case'){current={...current,...args.p_data,revision:current.revision+1};return {data:current,error:null};}return {data:{...sample,cases:[structuredClone(current)]},error:null};}});
 await h.module.enter('returns-audited');let root=h.document.querySelector('#view-returns-audited');
 assert.ok(!root.querySelector('[data-rt-status],[name=status]'));assert.ok(!root.textContent.includes('Aguardando repasse'));
 await h.click(root.querySelector('[data-rt-action=edit]'));const form=root.querySelector('[data-rt-case-form]');
 assert.ok(form);assert.ok(!form.querySelector('[name=status]'));
 for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});
 const saved=h.calls.find(c=>c.name==='returns_save_case');assert.equal(saved.args.p_revision,7);assert.equal(saved.args.p_data.status,'AGUARDANDO_REPASSE');assert.equal(saved.args.p_data.client_statement,'Justificativa preservada');assert.equal(saved.args.p_data.driver_treatment,'Tratativa já registrada');assert.equal(saved.args.p_data.order_amount_cents,123400);
});
for(const theme of ['light','dark'])test(`abas de Acompanhamentos têm contraste e rolagem horizontal no celular (${theme})`,()=>{
 const c=cascade({theme,width:390,markup:'<html><body><main id="appShell"><section class="rt-workspace"><div class="fm-tabs rt-tabs"><button role="tab" class="active">Resumo</button><button role="tab">Análise por cidade</button></div></section></main></body></html>'});const tabs=c.document.querySelector('.rt-tabs');assert.equal(c.value(tabs,'flex-wrap'),'nowrap');assert.equal(c.value(tabs,'overflow-x'),'auto');for(const b of tabs.querySelectorAll('button'))assert.ok(contrast(c.value(b,'color'),c.background(b))>=4.5);
});
test('resposta atrasada de outra unidade não aparece na nova unidade',async()=>{
 const pending=[];const h=harness({rpc:()=>new Promise(resolve=>pending.push(resolve))});
 const a=h.module.enter('returns-summary');h.module.stop();h.setUnit('Filial Pau dos Ferros');const b=h.module.enter('returns-summary');
 pending[1]({data:{...sample,reports:[{...sample.reports[0],customer_name:'Filial exemplo'}]},error:null});await b;
 pending[0]({data:{...sample,reports:[{...sample.reports[0],customer_name:'Unidade anterior'}]},error:null});await a;
 assert.ok(h.document.querySelector('#view-returns-summary').textContent.includes('Filial exemplo'));assert.ok(!h.document.querySelector('#view-returns-summary').textContent.includes('Unidade anterior'));
});
test('atualização automática preserva filtros digitados antes de aplicar e ao trocar de aba',async()=>{
 const h=harness();await h.module.enter('returns-followup');const root=h.document.querySelector('#view-returns-followup');root.querySelector('[name=search]').value='Pedido em análise';root.querySelector('[name=from]').value='2026-11-01';
 await h.timers[0]();await new Promise(resolve=>setImmediate(resolve));assert.equal(root.querySelector('[name=search]').value,'Pedido em análise');
 await h.click(root.querySelector('[data-tab="returns-panel"]'));assert.equal(root.querySelector('[name=search]').value,'Pedido em análise');assert.equal(root.querySelector('[name=from]').value,'2026-11-01');
 await h.click(root.querySelector('[data-rt-action="clear-filter"]'));assert.equal(root.querySelector('[name=search]').value,'');
});
test('atualização periódica preserva o formulário da devolução importada',async()=>{
 const h=harness();await h.module.enter('returns-audited');await h.click(h.document.querySelector('#view-returns-audited [data-rt-action="audit-report"]'));
 const form=h.document.querySelector('[data-rt-case-form]');assert.ok(form);form.querySelector('[name="driver_reason"] option[value=Recusa]').selected=true;
 for(const fn of h.events.input)await fn({target:form.querySelector('[name="driver_reason"]')});
 h.setData({...sample,at:new Date().toISOString()});await h.timers[0]();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.document.querySelector('[name="driver_reason"]').value,'Recusa');assert.match(h.document.querySelector('[data-rt-live]').textContent,/formulário aberto foi preservado/);
 assert.equal(form.querySelector('[name="customer_code"]').value,'42');assert.equal(form.querySelector('[name="operation_date"]').value,today);
});
test('falha de servidor informa erro, sem exibir indicadores saudáveis zerados',async()=>{
 const h=harness({rpc:async()=>({error:{message:'FORBIDDEN'},data:null})});await h.module.enter('returns-summary');assert.equal(h.document.querySelectorAll('.rt-kpi').length,0);assert.match(h.document.querySelector('[data-rt-live]').textContent,/não tem acesso/);
});
for(const theme of ['light','dark'])test(`cores das devoluções, permissões, módulos e GPS são legíveis (${theme})`,()=>{
 const markup=`<html><body><main id="appShell"><div class="rt-workspace"><div class="rt-panel"><h2>Devoluções</h2><p class="rt-note">Informações do período</p><div class="rt-kpi"><span>Valor</span><strong>R$ 1.234,00</strong></div><span class="rt-status rt-DEVOLVIDO">Devolvido</span><label class="rt-field"><span>Cliente</span><input value="42"></label></div></div><div class="module-setting-copy"><strong>NRI</strong><p>Descrição do módulo</p></div></main><div id="modal"><section class="permission-group"><div class="permission-group-title">Administração <small>0/2</small></div></section><div class="damage-geo-legend">Ponto de venda e círculo de 100 m</div><div class="damage-geo-point"><span>Registro sem foto · 28 m do PDV</span><b class="damage-geo-pill inside">Dentro</b></div></div></body></html>`;
 const c=cascade({theme,markup});for(const el of c.document.querySelectorAll('h2,p,span,strong,small,input,.permission-group-title,.damage-geo-legend,.damage-geo-point b')){const ratio=contrast(c.value(el,'color').replace(/^white$/,'#fff'),c.background(el).replace(/^white$/,'#fff'));assert.ok(ratio>=4.5,`${el.className||el.tagName} ${ratio.toFixed(2)}`);}
});
for(const theme of ['light','dark'])test(`avisos de prioridade têm contraste legível (${theme})`,()=>{
 const c=cascade({theme,markup:'<html><body><main id="appShell"><p class="rt-priority-alert"><strong>Este cliente é prioridade do dia.</strong> Motivo da prioridade</p><span class="rt-priority-badge">Prioridade do dia</span></main></body></html>'});
 for(const el of c.document.querySelectorAll('.rt-priority-alert,.rt-priority-badge,.rt-priority-alert strong'))assert.ok(contrast(c.value(el,'color'),c.background(el))>=4.5,el.outerHTML);
});

const penaltyFixture=(over={})=>({id:'penalty-1',customer_code:'42',customer_name:'Cliente penalizado',city:'Caicó',seller:'Vendedor',status:'BLOQUEAR',occurrence_count:2,penalty_days:7,revision:3,window_from:R.dateShift(today,-59),window_to:today,basis:[{...sample.reports[0],invoice_number:'11'},{...sample.reports[0],invoice_number:'12'},{...sample.reports[0],operation_date:R.dateShift(today,-1),invoice_number:'13'}],...over});
test('a interface não anuncia a regra nova antes de o banco ser atualizado',async()=>{
 const h=harness();h.setData({...sample,penalty_rules:{...sample.penalty_rules,calculation:undefined},penalties:[penaltyFixture()]});
 await h.module.enter('returns-penalties');let root=h.document.querySelector('#view-returns-penalties');
 assert.match(root.textContent,/recálculo de reincidências aguarda a atualização do banco/);assert.equal(root.querySelector('[data-rt-penalty-status]'),null);
 await h.module.enter('returns-goals');root=h.document.querySelector('#view-returns-goals');
 assert.match(root.textContent,/recálculo de reincidências aguarda a atualização do banco/);assert.equal(root.querySelector('[data-rt-penalty-rules-form]'),null);h.module.stop();
});
test('liberação pendente permanece visível sem ocorrências no período e mostra a contagem válida',async()=>{
 const h=harness();h.setData({...sample,period_rows:[],penalties:[penaltyFixture({status:'LIBERAR',occurrence_count:0,eligible_occurrence_count:0,penalty_days:null})],penalty_history:[{event:'RECALCULO_PRAZO',actor_name:'Sistema',created_at:new Date().toISOString(),previous:{status:'BLOQUEADO'},next:{status:'BLOQUEADO',occurrence_count:3,penalty_days:10}}]});
 await h.module.enter('returns-penalties');const root=h.document.querySelector('#view-returns-penalties');
 assert.match(root.textContent,/Cliente penalizado/);assert.match(root.textContent,/Sem penalidade vigente/);assert.match(root.textContent,/0 válida\(s\) nos 60 dias/);
 assert.equal(root.querySelector('[data-rt-penalty-status]').value,'LIBERAR');
 await h.click(root.querySelector('[data-rt-action=penalty-details]'));assert.match(h.document.getElementById('test-modal').textContent,/Prazo recalculado · Bloqueado/);
 await h.click(root.querySelector('[data-rt-action=export]'));const csv=await h.downloads[0].blob.text();assert.match(csv,/Ocorrências consideradas na penalidade/);assert.match(csv,/Cliente penalizado/);h.module.stop();
});
test('a lista distingue ocorrências do período da contagem válida da penalidade',async()=>{
 const h=harness();h.setData({...sample,period_rows:[sample.reports[0],{...sample.reports[0],map_number:'2'}],penalties:[penaltyFixture({status:'BLOQUEADO',occurrence_count:3,eligible_occurrence_count:3,penalty_days:10,penalty_start_date:today,release_at:R.dateShift(today,10)+'T00:00:00-03:00'})]});
 await h.module.enter('returns-penalties');const root=h.document.querySelector('#view-returns-penalties');
 assert.match(root.querySelector('[data-label="Ocorrências no período"]').textContent,/^2/);assert.match(root.querySelector('[data-label="Penalidade / Prazo"]').textContent,/10 dias.*3 válida\(s\) nos 60 dias/);
 h.module.stop();
});
test('reincidências mostram a contagem separada da confirmação e exportam o início',async()=>{
 const h=harness(),start=R.dateShift(today,1),release=R.dateShift(today,8);
 h.setData({...sample,at:today+'T12:00:00-03:00',period_rows:[sample.reports[0],{...sample.reports[0],operation_date:R.dateShift(today,-1),map_number:'2'}],penalties:[penaltyFixture({status:'BLOQUEADO',penalty_start_date:start,blocked_at:today+'T11:00:00-03:00',release_at:release+'T00:00:00-03:00'})]});
 await h.module.enter('returns-penalties');const root=h.document.querySelector('#view-returns-penalties');
 assert.match(root.textContent,/Início da contagem/);assert.match(root.textContent,/Bloqueio confirmado em/);assert.equal(root.querySelector('[data-label="Início da contagem"]').textContent,start.split('-').reverse().join('/'));assert.equal(root.querySelector('[data-label="Dias restantes"]').textContent,'7');
 await h.click(root.querySelector('[data-rt-action=export]'));const csv=await h.downloads[0].blob.text();assert.match(csv,/Início da contagem/);assert.ok(csv.includes(start));h.module.stop();
});
test('período personalizado consulta devoluções e mantém tratativas antigas sem alterar a regra dos bloqueios',async()=>{
 let current=penaltyFixture(),confirmed=0;const h=harness({confirm:()=>{confirmed++;return true;},rpc:async(name,args)=>{if(name==='returns_set_penalty_status'){current={...current,status:args.p_status,revision:current.revision+1};return {data:current,error:null};}if(name==='returns_penalty_period_snapshot')return {data:{rows:current.basis.map(r=>({...r,responsibles:['MERCADO'],penalty_eligible:true,driver_treatment:'Tratativa atual',treatment_history:[{treatment:'Tratativa antiga',actor_name:'Analista',at:new Date().toISOString(),source:'Auditoria da devolução'}]}))},error:null};return {data:{...sample,penalties:[current]},error:null};}});
 await h.module.enter('returns-penalties');let root=h.document.querySelector('#view-returns-penalties');assert.equal(root.querySelector('[name=from]').type,'date');assert.match(root.textContent,/janela fixa dos últimos 60 dias/);assert.equal(h.calls[0].name,'returns_penalty_snapshot');assert.equal(h.calls[0].args.p_unit,'Matriz Caicó');assert.ok(h.calls.some(c=>c.name==='returns_penalty_period_snapshot'&&c.args.p_from===R.dateShift(today,-60)&&c.args.p_to===today));
 const from=root.querySelector('[name=from]');from.value=R.dateShift(today,-120);for(const fn of h.events.submit)await fn({target:root.querySelector('[data-rt-filter-form]'),preventDefault(){}});const periodCall=h.calls.filter(c=>c.name==='returns_penalty_period_snapshot').at(-1);assert.equal(periodCall.args.p_from,R.dateShift(today,-120));assert.equal(periodCall.args.p_to,today);
 await h.click(root.querySelector('[data-rt-action=penalty-occurrences]'));let modal=h.document.getElementById('test-modal');assert.equal(modal.querySelector('.rt-panel tbody').querySelectorAll('tr').length,2);assert.match(modal.textContent,/11 \/ 12/);assert.match(modal.textContent,/Tratativa atual/);assert.match(modal.textContent,/Tratativa antiga/);
 await h.click(root.querySelector('[data-rt-action=penalty-history]'));modal=h.document.getElementById('test-modal');assert.match(modal.textContent,/Tratativa antiga/);assert.match(modal.textContent,/Histórico do bloqueio/);
 const control=root.querySelector('[data-rt-penalty-status]');for(const o of control.querySelectorAll('option'))o.selected=false;control.querySelector('[value=BLOQUEADO]').selected=true;assert.equal(control.value,'BLOQUEADO');for(const fn of h.events.change)await fn({target:control});const saved=h.calls.find(c=>c.name==='returns_set_penalty_status');assert.equal(saved.args.p_revision,3);assert.equal(saved.args.p_status,'BLOQUEADO');assert.equal(confirmed,1);assert.ok(!root.querySelector('[data-rt-penalty-status]'));
 const readonly=harness({permissions:['RETURNS_VIEW']});readonly.setData({...sample,period_rows:[{...sample.reports[0],operation_date:today},{...sample.reports[0],operation_date:R.dateShift(today,-1),map_number:'2'}],penalties:[penaltyFixture()]});await readonly.module.enter('returns-penalties');assert.ok(!readonly.document.querySelector('[data-rt-penalty-status]'));
});
test('cancelar uma confirmação não envia o bloqueio e conflito atualiza a situação automática',async()=>{
 const periodRows=[sample.reports[0],{...sample.reports[0],operation_date:R.dateShift(today,-1),map_number:'2'}];
 const cancel=harness({confirm:()=>false});cancel.setData({...sample,period_rows:periodRows,penalties:[penaltyFixture()]});await cancel.module.enter('returns-penalties');const el=cancel.document.querySelector('[data-rt-penalty-status]');for(const o of el.querySelectorAll('option'))o.selected=false;el.querySelector('[value=BLOQUEADO]').selected=true;assert.equal(el.value,'BLOQUEADO');for(const fn of cancel.events.change)await fn({target:el});assert.ok(!cancel.calls.some(c=>c.name==='returns_set_penalty_status'));
 const h=harness({rpc:async(name)=>name==='returns_set_penalty_status'?{error:{message:'PENALTY_VERSION_CONFLICT'}}:name==='returns_penalty_period_snapshot'?{data:{rows:periodRows},error:null}:{data:{...sample,penalties:[penaltyFixture({status:'LIBERAR'})]},error:null}});await h.module.enter('returns-penalties');const control=h.document.querySelector('[data-rt-penalty-status]');for(const o of control.querySelectorAll('option'))o.selected=o.value==='LIBERADO';for(const fn of h.events.change)await fn({target:control});assert.ok(h.toasts.some(([text,type])=>type==='error'&&text.includes('atualizado')));assert.equal(h.document.querySelector('[data-rt-penalty-status]').value,'LIBERAR');
});
test('penalidades em Metas preservam edição durante atualização e enviam a revisão original',async()=>{
 const h=harness();await h.module.enter('returns-goals');let form=h.document.querySelector('[data-rt-penalty-rules-form]');assert.equal(form.querySelector('[name=days_2]').value,'7');const input=form.querySelector('[name=days_2]');input.value='9';for(const fn of h.events.input)fn({target:input});h.setData({...sample,penalty_rules:{rules:{...sample.penalty_rules.rules,'2':10},revision:1,calculation:'rolling_60_v1'}});await h.timers[0]();await new Promise(resolve=>setImmediate(resolve));assert.equal(h.document.querySelector('[name=days_2]').value,'9');
 for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});const saved=h.calls.find(c=>c.name==='returns_save_penalty_rules');assert.equal(saved.args.p_rules['2'],9);assert.equal(saved.args.p_revision,0);
 const view=harness({permissions:['RETURNS_VIEW']});await view.module.enter('returns-goals');assert.ok(view.document.querySelector('[name=days_2]').disabled);assert.ok(!view.document.querySelector('[data-rt-penalty-rules-form] button[type=submit]'));
});
test('metas de cada mês determinam cores diárias e cartões; igualdade e zero ficam dentro da meta',async()=>{
 const h=harness();h.setData({...sample,goals:[{month:today.slice(0,7)+'-01',outlet_rate:.01,hl_rate:.01}]});await h.module.enter('returns-followup');let root=h.document.querySelector('#view-returns-followup');assert.ok(root.querySelector('.rt-overview-attention').textContent.includes('Devoluções auditadas'));assert.ok(!root.querySelector('.rt-overview-attention').textContent.includes('Aguardando repasse'));assert.match(root.textContent,/PDVs entregues no período/);assert.match(root.textContent,/HL entregues no período/);assert.equal(root.querySelectorAll('.rt-kpi.rt-goal-ok').length,1);assert.equal(root.querySelectorAll('.rt-kpi.rt-goal-over').length,1);assert.equal(root.querySelectorAll('.rt-goal-result.rt-goal-ok').length,1);assert.equal(root.querySelectorAll('.rt-goal-result.rt-goal-over').length,1);
 h.setData({...sample,reports:[],goals:[{month:today.slice(0,7)+'-01',outlet_rate:0,hl_rate:0}]});await h.timers[0]();await new Promise(resolve=>setImmediate(resolve));assert.equal(root.querySelectorAll('.rt-kpi.rt-goal-ok').length,2);
 h.setData({...sample,goals:[]});await h.timers[0]();await new Promise(resolve=>setImmediate(resolve));assert.equal(root.querySelectorAll('.rt-kpi.rt-goal-over,.rt-kpi.rt-goal-ok').length,0);assert.match(root.textContent,/Meta não definida/);
});
test('participações usam ordem decrescente, mesmo quando o maior valor é de outra categoria',async()=>{
 const h=harness(),reports=[{...sample.reports[0],customer_code:'1',customer_name:'Maior valor',seller:'Valor alto',city:'Cidade cara',driver:'Condutor caro',reason:'Motivo caro',amount_cents:900000},{...sample.reports[0],customer_code:'2',customer_name:'Mais ocorrências',seller:'Mais devoluções',city:'Cidade frequente',driver:'Condutor frequente',reason:'Motivo frequente',amount_cents:100},{...sample.reports[0],customer_code:'2',customer_name:'Mais ocorrências',seller:'Mais devoluções',city:'Cidade frequente',driver:'Condutor frequente',reason:'Motivo frequente',amount_cents:100,map_number:'2'}];h.setData({...sample,reports});await h.module.enter('returns-followup');const root=h.document.querySelector('#view-returns-followup');
 for(const [tab,title,first] of [['returns-city','Participação por cidade','Cidade frequente'],['returns-clients','Participação por cliente','Mais ocorrências'],['returns-sellers','Participação por vendedor','Mais devoluções'],['returns-team','Motoristas','Condutor frequente'],['returns-reasons','Motivos do relatório','Motivo frequente']]){await h.click(root.querySelector(`[data-tab="${tab}"]`));const panel=[...root.querySelectorAll('.rt-panel')].find(p=>p.querySelector('h2')?.textContent===title);assert.match(panel.querySelector('tbody tr').textContent,new RegExp(first,'i'));}
});
for(const theme of ['light','dark'])test(`cores das metas e penalidades têm contraste legível (${theme})`,()=>{
 const controls=Object.entries(R.PENALTY_STATUS).map(([status,label])=>`<select class="rt-penalty-select rt-penalty-${status}"><option class="rt-penalty-${status}">${label}</option></select>`).join('');
 const markup='<html><body><main id="appShell"><section id="view-returns-penalties" class="rt-workspace"><div class="rt-kpi rt-goal-ok"><div class="rt-kpi-copy"><span>Devolução por PDV</span><strong>1%</strong><small>Meta 2%</small></div></div><div class="rt-kpi rt-goal-over"><div class="rt-kpi-copy"><span>Devolução por HL</span><strong>2%</strong><small>Meta 1%</small></div></div><span class="rt-status rt-penalty-BLOQUEAR">Bloquear</span><span class="rt-status rt-penalty-LIBERAR">Liberar</span>'+controls+'</section></main></body></html>';
 const c=cascade({theme,width:390,markup});for(const el of c.document.querySelectorAll('span,strong,small,select,option'))assert.ok(contrast(c.value(el,'color'),c.background(el))>=4.5,el.outerHTML);assert.equal(new Set([...c.document.querySelectorAll('select')].map(el=>c.background(el))).size,4);
});

test('motivo informado é uma lista sem duplicar caixa, acentos, pontuação ou aliases conhecidos',async()=>{
 const h=harness();h.setData({...sample,reason_catalog:[{description:'CLIENTE CANCELOU'},{description:'Cliente Canelou.'},{description:'Cliente Cancelou.'},{description:'Pedido Duplicado'},{description:'(C) Pedidos duplicados'},{description:'SEM VASILHAME'},{description:'Sem Vasilhame.'}]});await h.module.enter('returns-audited');await h.click(h.document.querySelector('[data-rt-action=audit-report]'));const select=h.document.querySelector('[name=driver_reason]');assert.equal(select.tagName,'SELECT');const options=[...select.querySelectorAll('option')].map(o=>o.textContent);assert.equal(options.filter(v=>v==='Cliente cancelou').length,1);assert.equal(options.filter(v=>v==='Pedido duplicado').length,1);assert.equal(options.filter(v=>v==='Sem vasilhame').length,1);assert.ok(select.required||select.hasAttribute('required'));
});
test('Metas edita responsável por código, com revisão e sem dar edição ao perfil de consulta',async()=>{
 let reasons=[{reason_key:'C:33',reason_code:'33',description:'Nao Fez Pedido',responsible:'VENDAS',revision:2},{reason_key:'C:65',reason_code:'65',description:'NÃO FEZ PEDIDO',responsible:'MERCADO',revision:1},{reason_key:'C:999',reason_code:'999',description:'Novo motivo',responsible:'SEM_RESPONSAVEL',revision:1}];const h=harness({rpc:async(name,args)=>{if(name==='returns_reason_catalog')return {data:reasons,error:null};if(name==='returns_set_reason_owner'){reasons=reasons.map(r=>r.reason_key===args.p_key?{...r,responsible:args.p_owner,revision:r.revision+1}:r);return {data:reasons[0],error:null};}return {data:sample.penalty_rules,error:null};}});await h.module.enter('returns-goals');const select=h.document.querySelector('[data-rt-reason-owner="C:33"]');assert.equal(select.value,'VENDAS');for(const o of select.querySelectorAll('option'))o.selected=false;select.querySelector('[value=MERCADO]').selected=true;for(const fn of h.events.change)await fn({target:select});const saved=h.calls.find(c=>c.name==='returns_set_reason_owner');assert.equal(saved.args.p_key,'C:33');assert.equal(saved.args.p_revision,2);assert.equal(saved.args.p_owner,'MERCADO');assert.equal(h.document.querySelector('[data-rt-reason-owner="C:999"]').value,'SEM_RESPONSAVEL');
 const viewer=harness({permissions:['RETURNS_VIEW']});viewer.setData({...sample,reason_catalog:reasons});await viewer.module.enter('returns-goals');assert.ok(!viewer.document.querySelector('[data-rt-reason-owner]'));
});
test('descarte na ocorrência exige justificativa e continua visível quando o cliente sai da penalidade',async()=>{
 let discarded=false;const p=penaltyFixture(),rows=p.basis.map(r=>({...r,responsibles:['MERCADO'],penalty_eligible:true}));const h=harness({rpc:async(name,args)=>{if(name==='returns_penalty_period_snapshot')return {data:{rows:rows.map(r=>({...r,penalty_eligible:!(discarded&&r.operation_date===today),exclusion:discarded&&r.operation_date===today?{justification:'Falha confirmada da entrega',created_by_name:'Analista',created_at:new Date().toISOString()}:null}))},error:null};if(name==='returns_discard_occurrence'){discarded=true;return {data:{id:'x'},error:null};}return {data:{...sample,penalties:discarded?[]:[p]},error:null};}});await h.module.enter('returns-penalties');await h.click(h.document.querySelector('[data-rt-action=penalty-occurrences]'));await h.click(h.document.querySelector('[data-rt-action=discard-occurrence]'));let form=h.document.querySelector('[data-rt-discard-form]');for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});assert.ok(!h.calls.some(c=>c.name==='returns_discard_occurrence'));assert.match(h.document.querySelector('[data-rt-discard-error]').textContent,/justificativa/);
 form.querySelector('[name=justification]').value='Falha confirmada da entrega';for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});const saved=h.calls.find(c=>c.name==='returns_discard_occurrence');assert.equal(saved.args.p_date,today);assert.equal(saved.args.p_map,'1');assert.equal(saved.args.p_customer,'42');assert.equal(saved.args.p_justification,'Falha confirmada da entrega');assert.match(h.document.getElementById('test-modal').textContent,/Descartada/);assert.match(h.document.getElementById('test-modal').textContent,/Falha confirmada da entrega/);assert.ok(h.document.querySelector('#view-returns-penalties [data-rt-action=penalty-occurrences]'));assert.match(h.document.querySelector('#view-returns-penalties').textContent,/Sem bloqueio vigente/);
});
test('falha ao descartar preserva justificativa e retry reaproveita operação sem repetir o registro',async()=>{
 const p=penaltyFixture();let attempts=0;const h=harness({rpc:async(name)=>{if(name==='returns_penalty_period_snapshot')return {data:{rows:p.basis.map(r=>({...r,responsibles:['MERCADO'],penalty_eligible:true}))},error:null};if(name==='returns_discard_occurrence'){attempts++;return attempts===1?{error:{message:'Failed to fetch'}}:{data:{id:'discarded'},error:null};}return {data:{...sample,penalties:[p]},error:null};}});await h.module.enter('returns-penalties');await h.click(h.document.querySelector('[data-rt-action=penalty-occurrences]'));await h.click(h.document.querySelector('[data-rt-action=discard-occurrence]'));let form=h.document.querySelector('[data-rt-discard-form]');form.querySelector('[name=justification]').value='Justificativa preservada';for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});form=h.document.querySelector('[data-rt-discard-form]');assert.equal(form.querySelector('[name=justification]').value,'Justificativa preservada');for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});const calls=h.calls.filter(c=>c.name==='returns_discard_occurrence');assert.equal(calls.length,2);assert.equal(calls[0].args.p_operation,calls[1].args.p_operation);
});

test('períodos rápidos aplicam as datas e preservam a pesquisa digitada',async()=>{
 const h=harness();await h.module.enter('returns-followup');let root=h.document.querySelector('#view-returns-followup');root.querySelector('[name=search]').value='Loja';
 await h.click(root.querySelector('[data-rt-action=period][data-period=previous]'));
 const last=R.dateShift(today.slice(0,7)+'-01',-1),call=h.calls.filter(c=>c.name==='returns_snapshot').at(-1);
 assert.equal(call.args.p_from,last.slice(0,7)+'-01');assert.equal(call.args.p_to,last);assert.equal(root.querySelector('[name=search]').value,'Loja');assert.equal(root.querySelector('[name=from]').value,last.slice(0,7)+'-01');
 await h.click(root.querySelector('[data-rt-action=period][data-period="30"]'));assert.equal(h.calls.filter(c=>c.name==='returns_snapshot').at(-1).args.p_from,R.dateShift(today,-29));
});
test('pendências da auditoria filtram a lista e a exportação sem conceder edição à consulta',async()=>{
 const h=harness({permissions:['RETURNS_VIEW']});h.setData({...sample,reports:[sample.reports[0],{...sample.reports[0],customer_code:'43',customer_name:'Cliente pendente'}],cases:[auditedCase()]});await h.module.enter('returns-audited');const root=h.document.querySelector('#view-returns-audited');
 await h.click(root.querySelector('[data-rt-action=audit-scope][data-scope=pending]'));assert.equal(root.querySelectorAll('.rt-audit-table tbody tr').length,1);assert.match(root.querySelector('.rt-audit-table').textContent,/Cliente pendente/);assert.equal(root.querySelector('[data-rt-status],[data-rt-action=edit],[data-rt-action=audit-report]'),null);
 await h.click(root.querySelector('[data-rt-action=export]'));const csv=await h.downloads[0].blob.text();assert.match(csv,/Cliente pendente/);assert.equal(R.csv(csv).length,2);assert.ok(!R.csv(csv)[0].includes('Status'));
 await h.click(root.querySelector('[data-rt-action=inspect-audit]'));assert.match(h.document.querySelector('#test-modal').textContent,/Cliente pendente/);assert.equal(h.document.querySelectorAll('#test-modal script').length,0);
});
test('o resumo destaca pendências e oferece navegação para a auditoria',async()=>{
 const h=harness();await h.module.enter('returns-followup');const root=h.document.querySelector('#view-returns-followup');assert.ok(root.querySelector('.rt-overview-attention'));assert.match(root.querySelector('.rt-overview-attention').textContent,/Pendentes de auditoria/);
 await h.click(root.querySelector('[data-rt-action=open-audits]'));assert.deepEqual(h.navigations,['returns-audited']);
});
test('a auditoria pagina 25 ocorrências e reinicia a página ao trocar a pendência',async()=>{
 const h=harness();h.setData({...sample,reports:Array.from({length:26},(_,i)=>({...sample.reports[0],customer_code:String(100+i)}))});await h.module.enter('returns-audited');const root=h.document.querySelector('#view-returns-audited');assert.equal(root.querySelectorAll('.rt-audit-table tbody tr').length,25);await h.click(root.querySelector('[data-rt-action=next]'));assert.equal(root.querySelectorAll('.rt-audit-table tbody tr').length,1);await h.click(root.querySelector('[data-rt-action=audit-scope][data-scope=pending]'));assert.equal(root.querySelectorAll('.rt-audit-table tbody tr').length,25);
});

test('a ausência da consulta de reincidências tem mensagem específica',async()=>{const h=harness({rpc:async name=>name==='returns_penalty_period_snapshot'?{data:null,error:{message:'Could not find the function public.returns_penalty_period_snapshot(p_from, p_to, p_unit) in the schema cache'}}:{data:{...sample,penalties:[]},error:null}});await h.module.enter('returns-penalties');const text=h.document.querySelector('#view-returns-penalties').textContent;assert.match(text,/consulta de reincidências aguarda a atualização do banco/);assert.doesNotMatch(text,/migração (?:87|90|93)/);h.module.stop();});

test('lista do Monitoramento mostra o valor do pedido antes do mapa, incluindo zero e ausência de base',async()=>{const rows=[monitoringFixture({order_amount_cents:12345}),monitoringFixture({id:'zero-order',customer_code:'43',order_amount_cents:0}),monitoringFixture({id:'unknown-order',customer_code:'44',order_amount_cents:null})];const h=harness({permissions:['RETURNS_VIEW'],rpc:async name=>({data:name==='returns_monitoring_snapshot'?{monitoring:rows}:sample,error:null})});await h.module.enter('returns-monitoring');const root=h.document.querySelector('#view-returns-monitoring'),heads=[...root.querySelectorAll('thead th')].map(t=>t.textContent);assert.deepEqual(heads.slice(0,4),['Data','PDV / cliente','Valor do pedido','Mapa / revenda']);const cells=[...root.querySelectorAll('td[data-label="Valor do pedido"]')].map(c=>c.textContent);assert.match(cells[0],/R\$\s*123,45/);assert.match(cells[1],/R\$\s*0,00/);assert.equal(cells[2],'Não informado');assert.equal(h.calls.filter(c=>c.name==='returns_lookup').length,0);assert.equal(root.querySelector('[data-rt-monitor-status]'),null);h.module.stop();});
test('troca de unidade usa o valor do pedido da unidade consultada',async()=>{const h=harness({rpc:async(name,args)=>({data:name==='returns_monitoring_snapshot'?{monitoring:[monitoringFixture({order_amount_cents:args.p_unit==='Matriz Caicó'?12345:67890})]}:sample,error:null})});await h.module.enter('returns-monitoring');assert.match(h.document.querySelector('td[data-label="Valor do pedido"]').textContent,/123,45/);h.setUnit('Filial Pau dos Ferros');await h.module.enter('returns-monitoring');assert.match(h.document.querySelector('#view-returns-monitoring td[data-label="Valor do pedido"]').textContent,/678,90/);h.module.stop();});
test('edição que muda o mapa invalida o valor antigo se a consulta seguinte falhar',async()=>{let failRead=false,current=monitoringFixture({order_amount_cents:12345});const h=harness({rpc:async(name,args)=>{if(name==='returns_save_monitoring'){failRead=true;return {data:{...monitoringFixture(),...args.p_data,revision:4},error:null};}if(name==='returns_priority_lookup')return {data:null,error:null};if(name==='returns_monitoring_snapshot')return failRead?{data:null,error:{message:'Failed to fetch'}}:{data:{monitoring:[current]},error:null};return {data:sample,error:null};}});await h.module.enter('returns-monitoring');let root=h.document.querySelector('#view-returns-monitoring');await h.click(root.querySelector('[data-rt-action=edit-monitoring]'));const form=root.querySelector('[data-rt-monitor-form]');form.querySelector('[name=map_number]').value='2';for(const fn of h.events.submit)await fn({target:form,preventDefault(){}});root=h.document.querySelector('#view-returns-monitoring');assert.equal(root.querySelector('td[data-label="Valor do pedido"]').textContent,'Não informado');assert.match(root.querySelector('td[data-label="Mapa / revenda"]').textContent,/2/);h.module.stop();});
