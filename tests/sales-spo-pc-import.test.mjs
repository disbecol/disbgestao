import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const ctx={TextDecoder};
for(const file of ['sales-kpi-import.js','sales-spo-pc-import.js'])vm.runInNewContext(fs.readFileSync(new URL('../src/vendas/'+file,import.meta.url),'utf8'),ctx);
const imp=ctx.DISB_SPO_PC_IMPORT;
const csv=(s)=>({rows:imp.csvParse(s),date1904:false});
test('relatório por PDV preserva operação, dia e sim/não',()=>{
 const x=csv('Operação;PDV;Setor;Nome PDV;Frequência Visita;PDV Aderido e Executado;PDV Aderido;PDV Executado\nDisbecol Caico;00012;130;"Teste; Loja";SEX/;Não;Sim;Não\nDisbecol Pau dos Ferros;12;302;Outra Loja;QUA/;Sim;Sim;Sim');
 const p=imp.prepare(x,'detail','Matriz Caicó','2026-12-18');
 assert.equal(p.rows.length,1);
 assert.equal(p.rows[0].pdv,'12');assert.equal(p.rows[0].name,'Teste; Loja');
 assert.equal(p.rows[0].days[0],5);
 assert.throws(()=>imp.prepare({rows:[...x.rows,x.rows[1]]},'detail','Matriz Caicó','2026-12-18'),/repetido/);
});
test('Bees Force agrupa por dia/PDV/setor; inválida, validada e ausente não viram oportunidade',()=>{
 const x=csv('Operação,PDV,Setor,Data Visita,Id task pool,Effectiveness Result,Validada\nDisbecol Caico,12,130,18/12/2026,03_05_09,OPEN,0\nDisbecol Caico,00012,130,2026-12-18 00:00:00,03_05_10,OPEN,0\nDisbecol Caico,12,130,18/12/2026,03_03_01,OPEN,0\nDisbecol Caico,12,130,18/12/2026,03_04_01,INVALID,0\nDisbecol Caico,12,130,18/12/2026,03_04_01,VALID,1\nDisbecol Caico,13,130,19/12/2026,03_05_09,INVALID,0\nDisbecol Pau dos Ferros,12,302,18/12/2026,03_05_09,OPEN,0');
 const p=imp.prepare(x,'tasks','Matriz Caicó','2026-12-18');
 assert.equal(p.rows.length,1);assert.equal(p.coverage,5);
 assert.equal(p.rows[0].reasons.join(','),'ttc,faixa');
 assert.equal(imp.prepare(x,'tasks','Matriz Caicó','2026-12-19').rows.length,0);
 assert.throws(()=>imp.prepare(x,'tasks','Matriz Caicó','2026-12-20'),/Não foi interpretado como zero/);
});

test('exportações Excel nativas são lidas sem fórmulas e com Data Visita serial',async()=>{
 const {DOMParser}=await import('linkedom');
 const {createRequire}=await import('node:module');
 const req=createRequire(import.meta.url),zip=req('../vendor/fflate.min.js');
 ctx.DOMParser=DOMParser;ctx.fflate=zip;
 function xlsx(headers,row){
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const matrix=[headers,row].map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>{
   const coord=String.fromCharCode(65+j)+(i+1);
   return typeof v==='number'?'<c r="'+coord+'"><v>'+v+'</v></c>':'<c r="'+coord+'" t="inlineStr"><is><t>'+v+'</t></is></c>';
  }).join('')+'</row>').join('');
  const files={'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Export" r:id="rId1"/></sheets></workbook>',
   'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
   'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><sheetData>'+matrix+'</sheetData></worksheet>'};
  const bytes=zip.zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,zip.strToU8(v)])));
  return {name:'Export.xlsx',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
 }
 const date='2026-12-18';
 const a=await imp.read(xlsx(['Operação','PDV','Setor','Nome PDV','Frequência Visita','PDV Aderido e Executado','PDV Aderido','PDV Executado'],
  ['Disbecol Caico',12,130,'PDV Fictício','SEX/','Não','Sim','Não']),async()=>{});
 assert.equal(imp.prepare(a,'detail','Matriz Caicó',date).rows[0].pdv,'12');
 const b=await imp.read(xlsx(['Operação','PDV','Setor','Data Visita','Id task pool','Effectiveness Result','Validada'],
  ['Disbecol Caico',12,130,(Date.UTC(2026,11,18)-Date.UTC(1899,11,30))/86400000,'03_05_09','OPEN',0]),async()=>{});
 assert.equal(imp.prepare(b,'tasks','Matriz Caicó',date).rows[0].reasons[0],'ttc');
});
