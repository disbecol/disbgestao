import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {readSheet} from 'read-excel-file/node';
const require=createRequire(import.meta.url),zip=require('../vendor/fflate.min.js');
const source=await readFile(new URL('../src/vendas/sales-kpi-import.js',import.meta.url),'utf8');
const c={};vm.runInNewContext(source,c);const k=c.DISB_SALES_KPI_IMPORT;
const unit='Matriz Caicó', accounts=[
 {id:'a',name:'Ana',username:'ana01',linked:true}, {id:'b',name:'Ana',username:'ana02',linked:true},{id:'c',name:'Caio',username:'caio',linked:false}
];
const metrics=[{id:'p',name:'Devolução',format:'PERCENT'},{id:'v',name:'Volume',format:'NUMBER'},{id:'r',name:'Reais',format:'BRL'},{id:'d',name:'Data',format:'NUMBER'}];
const ctx={unit,accounts,metrics,period:'2026-12'};
const parse=(s,override={})=>k.prepare({rows:k.readCsv(s)},{...ctx,...override});
const header='RN;Devolução;Volume;Reais;Data;Unidade\n';
test('importação de CSV BR, zero, vazios, RN por login, período pela Data e valores sem meta',()=>{
 const {items}=parse('\uFEFF'+header+'ana01;"3,5%";0;;15/12/2026;Matriz Caicó\r\nana02;;4,2;;01/2027;Matriz Caicó\n');
 assert.deepEqual(JSON.parse(JSON.stringify(items.map(i=>i.entry))),[
  {profile_id:'a',metric_id:'p',period:'2026-12-01',actual:'3.5'},
  {profile_id:'a',metric_id:'v',period:'2026-12-01',actual:'0'},
  {profile_id:'b',metric_id:'v',period:'2027-01-01',actual:'4.2'}
 ]);
 assert.equal(parse('RN,Data,Volume\nana01,2026-12,1.5').items[0].entry.actual,'1.5');
 assert.equal(k.number({type:'percent',value:0.035},'PERCENT'),'3.50');
 assert.throws(()=>k.number({type:'percent',value:0.035},'NUMBER'),/não percentual/);
 assert.equal(k.month(46371),'2026-12-01');
 assert.equal(k.month(44909,true),'2026-12-01');
 assert.throws(()=>k.month('30/02/2026'),/inválida/);
});
test('qualquer problema deve rejeitar o lote: nome ambíguo, falta de vínculo, unidade errada, duplicidade e valor inválido',()=>{
 const {items,problems}=parse(header+[
   'ana01;3,5;;;;Matriz Caicó','Ana;3,5;;;12/2026;Matriz Caicó','caio;2;;;12/2026;Matriz Caicó',
   'ana01;1;;;12/2026;Filial Pau dos Ferros','ana01;3,543;;;12/2026;Matriz Caicó','ana01;;12;;30/12/2026;Matriz Caicó'
 ].join('\n'));
 assert.equal(items.length,0);assert.equal(problems.length,6);
 assert.match(problems[1],/ambíguo/);
 assert.match(problems[5],/repetido/);
 assert.throws(()=>parse('RN;Data;Outro\nana01;12/2026;7'),/não cadastrado/);
 assert.throws(()=>parse('RN;Data;Volume;Volume\nana01;12/2026;;7'),/repetido/);
 assert.throws(()=>parse('RN;Data;Volume\nana01;12/2026;'),/Nenhum valor/);
});
test('modelo Excel do aplicativo tem indicadores e logins da unidade, sem números lançados',async()=>{
 const bytes=k.template({...ctx,zip});
 const rows=await readSheet(Buffer.from(bytes),1);
 assert.deepEqual(rows[0],['RN','Devolução','Volume','Reais','Indicador: Data','Data','Unidade','Frequência']);
 assert.deepEqual(rows[1],['ana01',null,null,null,null,'12/2026','Matriz Caicó','Mensal']);
 assert.deepEqual(rows[2],['ana02',null,null,null,null,'12/2026','Matriz Caicó','Mensal']);
 assert.equal(rows.length,3);
 assert.match((await readSheet(Buffer.from(bytes),2))[0][0],/DisbGestão/);
});

test('diário importa datas completas distintas e rejeita modelo mensal e datas sem dia',async()=>{
 const daily={frequency:'DAY',period:'2026-12-15'};
 const {items,problems}=parse('RN;Devolução;Data;Unidade;Frequência\nana01;3,5;14/12/2026;Matriz Caicó;Diário\nana01;0;15/12/2026;Matriz Caicó;Diário',daily);
 assert.deepEqual(Array.from(items,i=>i.entry.period),['2026-12-14','2026-12-15']);
 assert.equal(problems.length,0);
 assert.match(parse('RN;Data;Volume\nana01;12/2026;7',daily).problems[0],/data completa/);
 assert.match(parse('RN;Data;Volume;Frequência\nana01;15/12/2026;7;Mensal',daily).problems[0],/modo Diário/);
 const rows=await readSheet(Buffer.from(k.template({...ctx,...daily,zip})),1);
 assert.deepEqual(rows[1].slice(-3),['15/12/2026','Matriz Caicó','Diário']);
});
