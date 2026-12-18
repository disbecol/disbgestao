import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import vm from 'node:vm';
import fs from 'node:fs';
const pause=()=>new Promise(r=>setImmediate(r));
const source=fs.readFileSync(new URL('../src/vendas/sales-spo-pc.js',import.meta.url),'utf8');
test('tela do RN lê o indicador e permite alternar rota/carteira sem enviar login no pedido',async()=>{
 const {document,Event}=parseHTML('<div id="root"></div>');
 const ctx={document};vm.runInNewContext(source,ctx);
 const el=document.getElementById('root'),calls=[];
 const c={unit:'Matriz Caicó',user:{id:'perfil-a'},client:{rpc:async(name,args)=>{
   calls.push([name,args]);return {data:{status:'ready',detail_date:'2026-12-18',tasks_date:args.p_scope==='route'?'2026-12-18':null,
    rows:[{name:'PDV Fictício',pdv:'123',sector:'130',status:'op',reasons:['ttc'],adhered:true,executed:false}]}};
 }}};
 ctx.DISB_SPO_PC.own(el,{context:()=>c,metric:'Aderência'});
 await pause();
 assert.match(el.textContent,/Foto do TTC de cerveja/);
 assert.match(el.textContent,/Execução não validada/);
 assert.match(el.textContent,/Confira se a foto já foi enviada/);
 assert.match(el.textContent,/1 com oportunidade/);
 el.querySelector('[data-pc-scope=book]').dispatchEvent(new Event('click',{bubbles:true}));
 await pause();
 assert.equal(calls[1][1].p_scope,'book');
 assert.ok(!('p_profile' in calls[1][1]));
 assert.match(el.textContent,/BEES Force não recebido/);
 assert.doesNotMatch(el.textContent,/0 com oportunidade/);
});
test('gestão pré-visualiza sem gravação e só publica após confirmação',async()=>{
 const {document,Event}=parseHTML('<div id="root"></div>');
 // Linkedom's select value getter is read-only. Give it browser-compatible assignment.
 const proto=Object.getPrototypeOf(document.createElement('select'));
 if(!Object.getOwnPropertyDescriptor(proto,'value')?.set){
  const prev=Object.getOwnPropertyDescriptor(proto,'value');
  Object.defineProperty(proto,'value',{configurable:true,get:prev.get,set(v){for(const o of this.querySelectorAll('option'))o.selected=o.value===v;}});
 }
 const file={name:'bees.csv'};
 const ctx={document,FormData:class{
   constructor(f){this.f=f;}get(k){
    if(k==='pc_full')return this.f.querySelector('[name=pc_full]').checked?'on':null;
    return {pc_kind:'tasks',pc_date:'2026-12-18',pc_file:file}[k];}},
   DISB_SPO_PC_IMPORT:{read:async f=>{assert.equal(f,file);return {};},prepare:()=>({rows:[{pdv:'1',sector:'130',reasons:['ttc']}],coverage:100})}};
 vm.runInNewContext(source,ctx);
 const el=document.getElementById('root'),calls=[];
 const c={unit:'Matriz Caicó',user:{id:'gestor'},client:{rpc:async(name,a)=>{
   calls.push(a);
   return {data:a.p_op==='CONFIG'?{metric_id:'metric',sectors:[],sources:[]}:a.p_op==='PREVIEW'?{revision:0,previous:null,rows:1,mapped:1,coverage:100}:{rows:1}};
 }}};
 await ctx.DISB_SPO_PC.admin(el,{context:()=>c,accounts:[],metrics:[{id:'metric',name:'Aderência'}]});
 const details=el.querySelector('details');details.open=true;details.dispatchEvent(new Event('toggle'));
 await pause();
 el.querySelector('[data-pc-upload]').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 await pause();
 assert.match(el.textContent,/100 linhas de origem/);
 assert.equal(calls.filter(x=>x.p_op==='APPLY').length,0);
 const submit=()=>el.querySelector('[data-pc-publish]').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 submit();await pause();assert.equal(calls.filter(x=>x.p_op==='APPLY').length,0);
 el.querySelector('[name=pc_full]').checked=true;submit();await pause();
 const [write]=calls.filter(x=>x.p_op==='APPLY');
 assert.equal(write.p_data.full,true);
 assert.equal(write.p_unit,'Matriz Caicó');
 assert.match(el.textContent,/Relatório publicado nesta unidade/);
});
