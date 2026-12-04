import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),C=require('../src/shared/customer-import.js');
const source=readFileSync(new URL('../src/shared/sellers.js',import.meta.url),'utf8');
const A='Matriz Caicó',B='Filial Pau dos Ferros';
const sample=[['Matriz','','','Filial'],[130,'Nome matriz','',301,'Nome filial'],[131,'Outro matriz']];
const gviz=rows=>'google.visualization.Query.setResponse('+JSON.stringify({status:'ok',table:{cols:sample[0].map(label=>({label})).concat([{label:''}]),rows:rows.map(row=>({c:row.map(v=>({v}))}))}})+');';
function setup(online=true){const window={},ctx=vm.createContext({window,structuredClone,AbortController,setTimeout,clearTimeout,navigator:{onLine:online}});vm.runInContext(source,ctx);return ctx.DISB_SELLERS;}
test('relatório 01.05.07.04.02 usa Setor VDE em ambas as filiais e não confunde Setor VDI',()=>{
 const row={Filial:'0001','Cód PDV':' 00042 ','Nome Fantasia':'Loja',Cidade:'Caicó','Setor VDE':' 00130 ','Setor VDI':'00201'};
 const result=C.plan([row,{...row,Filial:'0006','Setor VDE':'00301'}]);assert.equal(result.errors.length,0);assert.deepEqual(result.rows.map(r=>r.seller_code),['130','301']);
 const {['Setor VDE']:unused,...old}=row;assert.equal(Object.hasOwn(C.plan([old]).rows[0],'seller_code'),false);
 assert.ok(C.plan([{...row,'Setor VDE':'XX'}]).errors.length);assert.equal(C.plan([{...row,'Setor VDE':''}]).rows[0].seller_code,'');
});
test('Base identifica cabeçalhos e nomes, normaliza códigos e impede mistura entre unidades',()=>{
 const S=setup();S.install(S.parse(sample));assert.equal(S.name('00130','Caicó'),'Nome matriz');assert.equal(S.name('00301','Filial'),'Nome filial');assert.equal(S.name('130',B),'Vendedor não cadastrado na Base');assert.equal(S.name('Nome já informado',B),'Nome já informado');
 assert.equal(S.name('130 / 131 / 130',A),'Nome matriz / Outro matriz');assert.throws(()=>S.parse([['Matriz'],[130,'Nome']]),/Matriz e Filial/);assert.throws(()=>S.parse([...sample,[130,'Conflito']]),/duplicado/);
});
test('GViz usa rótulos de coluna: códigos numéricos não apagam Matriz e Filial',async()=>{
 const S=setup();const result=await S.load({userId:'a',now:()=>1,storage:null,fetch:async url=>{assert.match(url,/headers=1/);return {ok:true,text:async()=>gviz(sample.slice(1))};}});assert.equal(result.count,3);assert.equal(S.name('301',B),'Nome filial');
});
test('catálogo do cliente prevalece sobre pedido antigo, respeita filial e não altera originais',()=>{
 const S=setup();S.install(S.parse(sample));S.setCustomers([{code:'42',branch:'Caicó',seller_code:'130'},{code:'42',branch:'Pau dos Ferros',seller_code:'301'}]);const row={customer_code:'00042',seller:'999',city:'Cidade',amount_cents:500};const enriched=S.enrichSnapshot({reports:[row],cases:[row],monitoring:[row],orders:[row]},B);
 for(const field of ['reports','cases','monitoring','orders']){assert.equal(enriched[field][0].seller,'Nome filial');assert.equal(enriched[field][0].seller_code,'301');assert.equal(enriched[field][0].amount_cents,500);}assert.equal(row.seller,'999');assert.equal(S.enrichRow(row,A).seller,'Nome matriz');assert.equal(S.enrichRow({customer_code:'88',seller_code:'',seller:'301'},B).seller,'Nome filial');
});
test('cache permanece disponível na falha de rede e atualização posterior troca o nome',async()=>{
 const S=setup(),data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};let calls=0,clock=1;const fetch=async()=>{calls++;return {ok:true,text:async()=>gviz(sample.slice(1))};};await Promise.all([S.load({userId:'a',fetch,storage,now:()=>clock}),S.load({userId:'a',fetch,storage,now:()=>clock})]);assert.equal(calls,1);await S.load({userId:'a',fetch,storage,now:()=>clock});assert.equal(calls,1);
 clock=120002;assert.match((await S.load({userId:'a',fetch:async()=>{throw Error('sem rede');},storage,now:()=>clock})).error,/sem rede/);assert.equal(S.name('301',B),'Nome filial');clock+=120001;await S.load({userId:'a',fetch:async()=>({ok:true,text:async()=>gviz([[130,'Novo matriz','',301,'Novo filial']])}),storage,now:()=>clock});assert.equal(S.name('301',B),'Novo filial');
 const offline=setup(false);await offline.load({userId:'a',storage,fetch:()=>{throw Error('Não buscar offline');}});assert.equal(offline.name('301',B),'Novo filial');
});
test('resposta atrasada de outro usuário não substitui diretório nem cadastro da sessão atual',async()=>{
 const S=setup();let finish;const pending=S.load({userId:'old',storage:null,fetch:()=>new Promise(resolve=>finish=resolve),now:()=>1});await S.load({userId:'new',storage:null,fetch:async()=>({ok:true,text:async()=>gviz([[130,'Atual matriz','',301,'Atual filial']])}),now:()=>2});finish({ok:true,text:async()=>gviz(sample.slice(1))});assert.equal((await pending).skipped,true);assert.equal(S.name('301',B),'Atual filial');
});
