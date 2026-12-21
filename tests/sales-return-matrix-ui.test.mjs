import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {parseHTML} from 'linkedom';

test('matriz apresenta os vendedores, registra ocorrência e vincula devolução auditada',async()=>{
 const require=createRequire(import.meta.url),original={window:globalThis.window,document:globalThis.document,FormData:globalThis.FormData};
 const {window,document}=parseHTML('<html><body><section id="view-sales-return-matrix"></section></body></html>');
 globalThis.window=window;globalThis.document=document;
 globalThis.FormData=class{constructor(form){this.entries=[...form.querySelectorAll('input,select,textarea')].filter(e=>e.name).map(e=>[e.name,e.value||'']);}[Symbol.iterator](){return this.entries[Symbol.iterator]();}};
 window.DISB_RETURNS=require('../src/devolucoes/returns.js');
 const matrix=require('../src/devolucoes/sales-matrix.js'),sellers=[{id:'seller',unit:'Matriz Caicó',sector:'130',name:'Vendedor'}],events=[],calls=[];
 const client={
  from(table){return {select(){return this;},eq(_key,value){this.unit=value;return this;},order(){return this;},range(){return Promise.resolve({data:table==='sales_return_matrix_sellers'?sellers.filter(s=>s.unit===this.unit):events,error:null});}};},
  async rpc(name,args){calls.push({name,args});if(name==='sales_return_matrix_today')return {data:'2026-12-21',error:null};
   if(name==='returns_snapshot')return {data:{reports:[{operation_date:'2026-12-20',map_number:'1',customer_code:'42',customer_name:'Cliente',amount_cents:1000}],cases:[{id:'case',operation_date:'2026-12-20',map_number:'1',customer_code:'42'}]},error:null};
   if(name==='sales_return_matrix_save'){events.push({id:args.p_id,...args.p_data,revision:1,created_at:'2026-12-21T12:00:00Z'});return {data:events.at(-1),error:null};}
   throw Error('RPC inesperada');}
 };
 const ui=matrix.create({context:()=>({client,user:{id:'user'}}),toast:()=>{}});
 const wait=()=>new Promise(resolve=>setTimeout(resolve,0));
 try{
  await ui.enter();assert.match(document.body.textContent,/Vendedor/);assert.match(document.body.textContent,/Avaliar perfil/);
  document.querySelector('[data-matrix-search]').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await wait();
  const choice=document.querySelector('[data-matrix-case]');assert.ok(choice);
  for(const option of choice.querySelectorAll('option'))option.selected=option.value==='case';
  choice.dispatchEvent(new window.Event('change',{bubbles:true}));assert.equal(document.querySelector('[name=customer_code]').value,'42');
  const form=document.querySelector('[data-matrix-form]');for(const option of form.querySelectorAll('[name=seller_id] option'))option.selected=option.value==='seller';
  form.querySelector('[name=justification]').value='Conferido manualmente';
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await wait();
  const saved=calls.find(c=>c.name==='sales_return_matrix_save');assert.equal(saved.args.p_data.case_id,'case');assert.equal(saved.args.p_data.seller_id,'seller');assert.match(document.body.textContent,/Advertência verbal/);assert.match(document.body.textContent,/Conferido manualmente/);
  const manual=document.querySelector('[data-matrix-form]');assert.equal(manual.querySelector('button[type=submit]')?.disabled||manual.querySelector('button').disabled,false);
  for(const option of manual.querySelectorAll('[name=seller_id] option'))option.selected=option.value==='seller';
  manual.querySelector('[name=customer_name]').value='Outro cliente';manual.querySelector('[name=justification]').value='Informado manualmente';
  manual.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await wait();
  const saves=calls.filter(c=>c.name==='sales_return_matrix_save');assert.equal(saves.length,2);assert.equal(saves[1].args.p_data.case_id,null);
 }finally{ui.stop();for(const [key,value] of Object.entries(original)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});
