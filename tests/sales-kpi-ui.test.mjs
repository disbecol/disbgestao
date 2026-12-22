import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const source=await readFile(new URL('../src/vendas/sales-kpi.js',import.meta.url),'utf8');
function kit(extra={}){
 const {document}=parseHTML('<aside><button data-view="sales-kpi-own">Visão geral</button><div data-sk-nav></div></aside><section id="view-sales-kpi-own"><h1 data-sk-title>Visão geral</h1><p data-sk-subtitle></p><div data-sk-root></div></section><section id="view-sales-kpi-manage"><div data-sk-root></div></section>');
 const ctx={document,...extra};vm.runInNewContext(source,ctx);return {S:ctx.DISB_SALES_KPI,document};
}
const metric={id:'x',name:'Volume',direction:'HIGHER',format:'PERCENT'};
const row={metric_id:'x',period:'2027-01-01',actual:80,target:90,revision:1};
test('gap usa a direção e percentual é expresso em pontos percentuais',()=>{
 const {S}=kit();
 assert.equal(S.gap(metric,row),10);assert.match(S.card(metric,[row],'2027-01'),/10 p\.p\./);
 assert.equal(S.gap({...metric,direction:'LOWER'},row),0);
 assert.equal(S.gap({...metric,direction:'LOWER'},{actual:8,target:5}),3);
 assert.equal(S.gap(metric,null),null);assert.equal(S.change(row,null),null);
 assert.equal(S.gap(metric,{target:4,actual:0}),4);
 assert.equal(S.gap(metric,{target:80.11,actual:80.01}),0.1);
});
test('histórico não conecta meses sem dado, escapa nome, diferencia zero de ausência',()=>{
 const {S}=kit();
 const card=S.card({...metric,name:'<script>x</script>'},[{...row,actual:0},{...row,period:'2026-11-01'}],'2027-01');
 assert.match(card,/&lt;script&gt;/);assert.doesNotMatch(card,/<script>/);
 assert.match(card,/<strong>0%<\/strong>/);assert.match(card,/Sem comparação/);
 assert.doesNotMatch(card,/<line/);assert.match(S.card(metric,[row],'2027-02'),/Sem lançamento/);
 assert.equal(S.monthOffset('2027-01',-1),'2026-12');
});
test('entrada brasileira sem ambiguidade e com precisão por formato',()=>{
 const {S}=kit();assert.equal(S.cleanNumber(' 95,50 ',2),'95.50');assert.equal(S.cleanNumber('0',2),'0');
 for(const value of ['', '1.000,05','1e4','0,001','Infinity'])assert.throws(()=>S.cleanNumber(value,2));
});
test('mudança de escopo limpa a tela e ignora resposta atrasada da conta anterior',async()=>{
 const {S,document}=kit();const calls=[];const session={unit:'Matriz',user:{id:'a'},client:{rpc:(name,p)=>new Promise(resolve=>calls.push({name,p,resolve}))}};
 const app=S.create({context:()=>session,hasPermission:()=>true});
 const old=app.enter('sales-kpi-own');session.unit='Filial';session.user={id:'b'};const current=app.enter('sales-kpi-own');
 calls[1].resolve({data:{linked:true,accounts:[],metrics:[{...metric,name:'Cliente da filial'}],results:[]}});
 await current;calls[0].resolve({data:{linked:true,accounts:[],metrics:[{...metric,name:'Resultado da matriz'}],results:[]}});
 await old;const root=document.querySelector('[data-sk-root]');
 assert.match(root.textContent,/Filial/);assert.doesNotMatch(root.textContent,/Resultado da matriz/);
 assert.equal(calls[1].p.p_profile,null);assert.equal(calls[1].p.p_manage,false);
 app.stop();assert.equal(root.textContent,'');
});
test('ativação e navegação no módulo Vendas, cache apenas para assets',async()=>{
 const [index,app,sw]=await Promise.all(['index.html','app.js','sw.js'].map(p=>readFile(new URL('../'+p,import.meta.url),'utf8')));
 const {document}=parseHTML(index);
 assert.match(document.querySelector('[data-area=vendas]').getAttribute('data-permission-any'),/SALES_KPI_OWN,SALES_KPI_MANAGE/);
 for(const [view,perm] of [['own','OWN'],['manage','MANAGE']]){
   assert.equal(document.querySelector('[data-area=vendas] [data-view=sales-kpi-'+view+']').dataset.permission,'SALES_KPI_'+perm);
   assert.equal(document.getElementById('view-sales-kpi-'+view).dataset.permission,'SALES_KPI_'+perm);
 }
 assert.match(document.querySelector('[data-module=sales-kpi] .module-name').textContent,/^SPO$/);
 const scripts=[...document.querySelectorAll('script[src]')].map(e=>e.getAttribute('src'));
 const moduleIndex=scripts.findIndex(s=>/^src\/vendas\/sales-kpi\.js\?v=[\w.-]+$/.test(s)), appIndex=scripts.findIndex(s=>s.startsWith('app.js?v='));
 assert.ok(moduleIndex>=0&&appIndex>moduleIndex);
 assert.match(app,/openViewBeforeMaterialsV171\(name,force,spoIndicator\)/);
 assert.match(app,/salesKpiModule\?\.enter\(name,spoIndicator\)/);
 assert.ok(sw.includes("'"+scripts[moduleIndex]+"'"));assert.match(sw,/e\.request\.method!=='GET'/);
 assert.doesNotMatch(source,/localStorage|indexedDB|sessionStorage/);
});

test('cartão diário usa dia exato, separa falta de lançamento e mostra evolução em sete dias',()=>{
 const {S}=kit(); const inputs=[{...row,period:'2027-01-01',actual:10},{...row,period:'2027-01-03',actual:32}];
 const actual=S.card(metric,inputs,'2027-01-03','DAY');
 assert.match(actual,/<strong>32%<\/strong>/);assert.match(actual,/Evolução em 7 dias/);
 assert.match(actual,/Sem comparação com o dia anterior/);assert.doesNotMatch(actual,/<line/);
 assert.match(S.card(metric,inputs,'2027-01-02','DAY'),/Sem lançamento/);
});

test('SPO mantém menu por indicador, restringe o detalhe e separa períodos',async()=>{
 const {S,document}=kit();
 const metrics=[metric,{...metric,id:'navigator',name:'Navegador <piloto>'}];
 const p={unit:'Matriz',user:{id:'a'},client:{rpc:async(name,args)=>({data:{linked:true,accounts:[],metrics,results:args.p_frequency==='DAY'?[]:[{...row,period:args.p_period}]}})}};
 let opened;const app=S.create({context:()=>p,hasPermission:perm=>perm==='SALES_KPI_OWN',openIndicator:(name,id)=>{opened=[name,id];app.selectIndicator(id);}});
 await app.loadMenu();
 assert.equal(document.querySelectorAll('[data-sk-link]').length,2);
 await app.enter('sales-kpi-own');
 const root=document.querySelector('[data-sk-root]');
 assert.match(root.textContent,/Situação dos indicadores/);
 assert.equal(root.querySelectorAll('[data-sk-open]').length,2);
 document.querySelector('[data-sk-nav]').onclick({target:document.querySelector('[data-sk-link=navigator]')});
 assert.deepEqual(opened,['sales-kpi-own','navigator']);
 assert.equal(document.querySelector('[data-sk-title]').textContent,'Navegador <piloto>');
 assert.equal(document.querySelector('[aria-current=page]').dataset.skLink,'navigator');
 assert.equal(root.querySelectorAll('article.sk-metric').length,1);
 assert.match(root.textContent,/Sem lançamento/);
 assert.doesNotMatch(root.querySelector('article').textContent,/Volume/);
 root.onclick({target:root.querySelector('[data-sk-frequency=DAY]')});
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(root.textContent,/Evolução em 7 dias/);
 assert.equal(document.querySelectorAll('[data-sk-link]').length,2);
 assert.equal(document.querySelector('[aria-current=page]').dataset.skLink,'navigator');
 app.selectIndicator('');
 assert.equal(document.querySelector('[aria-current=page]').dataset.view,'sales-kpi-own');
 app.stop();
 assert.equal(document.querySelectorAll('[data-sk-link]').length,0);
});

test('gestor cancela ou confirma a desvinculação do login selecionado',async()=>{
 let accept=false,dialog='',linked=true;
 const writes=[],person={id:'rn-1',name:'RN Piloto',username:'piloto'};
 const {S,document}=kit({
   FormData:class{*[Symbol.iterator](){yield ['profile_id',person.id];}},
   confirm:text=>{dialog=text;return accept;}
 });
 const session={unit:'Matriz',user:{id:'gestor'},client:{rpc:async(name,args)=>{
   if(name==='sales_kpi_command'){writes.push(args);linked=false;return {};}
   return {data:{linked:false,accounts:[{...person,linked}],metrics:[metric],results:[]}};
 }}};
 const app=S.create({context:()=>session,hasPermission:p=>p==='SALES_KPI_MANAGE'});
 await app.enter('sales-kpi-manage');
 const root=document.querySelector('#view-sales-kpi-manage [data-sk-root]');
 const form=root.querySelector('[data-sk-form=UNLINK]');
 form.reportValidity=()=>true;
 const event={target:form,preventDefault(){}};
 await root.onsubmit(event);
 assert.match(dialog,/RN Piloto \(piloto\).*Matriz/);
 assert.equal(writes.length,0);
 accept=true;await root.onsubmit(event);
 assert.equal(writes.length,1);
 assert.equal(writes[0].p_action,'UNLINK');
 assert.equal(writes[0].p_unit,'Matriz');
 assert.equal(writes[0].p_data.profile_id,person.id);
 assert.equal(root.querySelector('[data-sk-form=UNLINK]'),null);
 assert.match(root.querySelector('[data-sk-form=LINK]').textContent,/piloto/);
 assert.match(root.textContent,/histórico foi preservado/);
});

test('meta diária padrão atravessa os dias, preserva exceção e não vira realizado zero',()=>{
 const {S}=kit();
 const base=[{metric_id:'x',month:'2027-01-01',target:50},{metric_id:'x',month:'2027-02-01',target:60}];
 const actual=[{...row,period:'2027-02-01',actual:0,target:null},{...row,period:'2027-02-03',actual:80,target:75}];
 const rows=S.dailyRows(actual,base,'2027-02-03');
 const jan=rows.find(r=>r.period==='2027-01-31');
 assert.equal(jan.target,50);
 assert.equal(S.gap(metric,jan),null);
 assert.match(S.card(metric,rows,'2027-01-31','DAY',true),/Sem lançamento/);
 assert.doesNotMatch(S.card(metric,rows,'2027-01-31','DAY',true),/Fora da meta|Percentual da meta/);
 assert.match(S.card(metric,rows,'2027-02-01','DAY',true),/Fora da meta/);
 assert.equal(rows.find(r=>r.period==='2027-02-03').target,75);
 assert.equal(actual[0].target,null);
});

test('gestor salva uma única meta diária no mês da data selecionada',async()=>{
 const writes=[];
 const {S,document}=kit({
   FormData:class{*[Symbol.iterator](){yield ['metric_id',metric.id];yield ['target','42,5'];}}
 });
 const session={unit:'Filial',user:{id:'gestor'},client:{rpc:async(name,args)=>{
   if(name==='sales_kpi_command'){writes.push(args);return {};}
   return {data:{linked:!!args.p_profile,accounts:[{id:'rn-1',name:'RN Piloto',username:'piloto',linked:true}],metrics:[metric],results:[],daily_targets:[]}};
 }}};
 const app=S.create({context:()=>session,hasPermission:p=>p==='SALES_KPI_MANAGE'});
 await app.enter('sales-kpi-manage');
 const root=document.querySelector('#view-sales-kpi-manage [data-sk-root]');
 assert.equal(root.querySelector('[data-sk-form=SET_DAILY_TARGET]'),null);
 root.onclick({target:root.querySelector('[data-sk-frequency=DAY]')});
 await new Promise(resolve=>setImmediate(resolve));
 const date=root.querySelector('[data-sk-day]');
 date.value='2027-02-12';root.onchange({target:date});
 await new Promise(resolve=>setImmediate(resolve));
 const person=root.querySelector('[data-sk-person]');
 person.querySelector('option[value=rn-1]').selected=true;
 root.onchange({target:person});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(root.querySelector('[data-sk-form=CREATE_METRIC]'),null);
 assert.ok(root.querySelector('[data-sk-form=SAVE_RESULT]'));
 assert.ok(root.querySelector('[data-sk-model]'));
 const form=root.querySelector('[data-sk-form=SET_DAILY_TARGET]');
 assert.match(form.textContent,/Salvar para todo o mês/);
 form.reportValidity=()=>true;
 await root.onsubmit({target:form,preventDefault(){}});
 assert.equal(writes.length,1);
 const [{p_unit,p_action,p_data}]=writes;
 assert.equal(p_unit,'Filial');
 assert.equal(p_action,'SET_DAILY_TARGET');
 assert.equal(p_data.period,'2027-02-01');
 assert.equal(p_data.profile_id,'rn-1');
 assert.equal(p_data.target,'42.5');
 assert.ok(!Object.hasOwn(p_data,'actual'));
});

test('gerenciamento separa cadastro dos RNs e catálogo arquivável',async()=>{
 const {S,document}=kit();
 const session={unit:'Matriz',user:{id:'admin'},client:{rpc:async()=>({data:{linked:false,accounts:[{id:'r',name:'RN Piloto',username:'piloto',linked:false}],metrics:[metric],archived_metrics:[{id:'c',name:'Cobertura'}],results:[]}})}};
 const app=S.create({context:()=>session,hasPermission:p=>p==='SALES_KPI_MANAGE'});
 await app.enter('sales-kpi-manage');
 const root=document.querySelector('#view-sales-kpi-manage [data-sk-root]');
 const link=root.querySelector('[data-sk-form=LINK]');
 assert.match(link.closest('details').textContent,/todos os indicadores ativos/);
 assert.equal(link.querySelector('[name=metric_id]'),null);
 assert.match(root.querySelector('[data-sk-form=RESTORE_METRIC]').textContent,/Cobertura/);
 assert.ok(root.querySelector('[data-sk-form=ARCHIVE_METRIC]'));
 assert.doesNotMatch(document.querySelector('[data-sk-nav]').textContent,/Cobertura/);
 assert.equal(root.querySelector('[data-sk-form=CREATE_METRIC]'),null);
});

test('gestão não monta o bloco de Aderência e preserva o restante do SPO',async()=>{
 const {S,document}=kit({DISB_SPO_PC:{admin(){throw Error('O bloco de Aderência não deve ser montado.');}}});
 const session={unit:'Matriz',user:{id:'admin'},client:{rpc:async()=>({data:{linked:false,accounts:[{id:'r',name:'RN Piloto',username:'piloto',linked:true}],metrics:[metric],results:[]}})}};
 const app=S.create({context:()=>session,hasPermission:p=>p==='SALES_KPI_MANAGE'});
 await app.enter('sales-kpi-manage');
 const root=document.querySelector('#view-sales-kpi-manage [data-sk-root]');
 assert.equal(root.querySelector('[data-sk-pc-admin]'),null);
 assert.match(root.textContent,/RNs do SPO/);
 assert.match(root.textContent,/Catálogo da unidade/);
 assert.match(root.textContent,/Importar resultados em lote/);
 assert.ok(document.querySelector('[data-sk-nav] [data-sk-link=x]'));
});
