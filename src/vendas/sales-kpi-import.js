/* Local workbook preparation; only confirmed manager batches are sent to the server. */
(() => {
  'use strict';
  const MAX=1000, MAX_COLS=128, MAX_BYTES=3*1024*1024;
  const SHEET='Lançamentos', MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const blank=v=>v==null||(typeof v==='string'&&v.trim()==='');
  const text=v=>String(v??'').trim();
  const key=v=>text(v).normalize('NFC').toLowerCase();
  const reserved=new Set(['rn','data','unidade','frequência','frequencia']);
  const metricHeader=m=>reserved.has(key(m.name))||key(m.name).startsWith('indicador:')?'Indicador: '+m.name:m.name;
  const colName=n=>{let a='';while(n>0){n--;a=String.fromCharCode(65+n%26)+a;n=Math.floor(n/26);}return a;};
  const rowKey=r=>[r.profile_id,r.metric_id,r.period].join('|');
  const invalid=message=>{throw Error(message);};
  const xmlText=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
  const monthOK=s=>/^\d{4}-(0[1-9]|1[0-2])$/.test(s)&&s>='2020-01'&&s<='2100-12';
  function month(value,date1904=false,frequency='MONTH'){
    if(typeof value==='number'){
      if(!Number.isInteger(value)||value<1||value>90000)invalid('Data inválida');
      value=new Date(Date.UTC(date1904?1904:1899,date1904?0:11,date1904?1:30)+value*86400000).toISOString().slice(0,10);
    }
    const s=text(value);
    const iso=s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
    const br=s.match(/^(?:(\d{1,2})\/)?(\d{1,2})\/(\d{4})$/);
    if(frequency==='DAY'&&!(iso?.[3]||br?.[1]))invalid('use a data completa para o diário, como 15/12/2026');
    if(!iso&&!br)invalid('use uma data válida, como 12/2026 ou 15/12/2026');
    const [year,mon,day]=iso?[iso[1],iso[2],iso[3]||'01']:[br[3],br[2].padStart(2,'0'),(br[1]||'01').padStart(2,'0')];
    const ym=year+'-'+mon,date=ym+'-'+day,check=new Date(date+'T00:00:00Z');
    if(!monthOK(ym)||!Number.isFinite(check.getTime())||check.toISOString().slice(0,10)!==date)invalid('data inválida');
    return frequency==='DAY'?date:ym+'-01';
  }
  function number(value,format){
    const places=format==='NUMBER'?4:2;
    if(typeof value==='object'&&value?.type==='percent'){
      if(format!=='PERCENT')invalid('percentual em indicador não percentual');
      value=Number(value.value)*100;
    }else if(typeof value==='string'&&format==='PERCENT')value=text(value).replace(/\s*%$/,'');
    if(typeof value==='number'){
      if(!Number.isFinite(value)||Math.abs(value)>=1e12)invalid('valor fora do limite');
      const s=value.toFixed(places), tolerance=Math.max(Math.abs(value),1)*Number.EPSILON*4;
      if(Math.abs(Number(s)-value)>tolerance)invalid('use até '+places+' casas decimais');
      return s;
    }
    const s=text(value);
    if(!new RegExp('^-?\\d+(?:[.,]\\d{1,'+places+'})?$').test(s)||Math.abs(Number(s.replace(',','.')))>=1e12)
      invalid('use um número sem separador de milhar, com até '+places+' casas decimais');
    return s.replace(',','.');
  }
  function csvRows(input,delimiter,maxRows=5000){
    const rows=[];let row=[],field='',quoted=false,ended=false;
    function cell(){row.push(field);if(row.length>MAX_COLS)invalid('O arquivo tem colunas demais.');field='';ended=false;}
    function line(){cell();rows.push(row);row=[];if(rows.length>maxRows)invalid('O CSV ultrapassa o limite de '+maxRows+' linhas.');}
    for(let i=0;i<input.length;i++){
      const c=input[i];
      if(quoted){if(c==='"'){if(input[i+1]==='"'){field+='"';i++;}else{quoted=false;ended=true;}}else field+=c;continue;}
      if(c===delimiter)cell();
      else if(c==='\n'||c==='\r'){if(c==='\r'&&input[i+1]==='\n')i++;line();}
      else if(c==='"'&&!field&&!ended)quoted=true;
      else if(ended||c==='"')invalid('CSV com aspas em posição inválida.');
      else field+=c;
    }
    if(quoted)invalid('CSV com aspas não fechadas.');
    if(row.length||field||ended)line();
    return rows;
  }
  function readCsv(input){
    input=input.replace(/^\uFEFF/,'').replace(/^sep=[;,\t]\r?\n/i,'');
    for(const separator of [';',',','\t']){
      try{
        const rows=csvRows(input,separator), head=rows.find(r=>r.some(v=>!blank(v)))||[];
        if(head.some(v=>key(v)==='rn')&&head.some(v=>key(v)==='data'))
          return rows.map((cells,index)=>({cells,line:index+1}));
      }catch{/* Try the other commonly used delimiters before reporting a CSV error. */}
    }
    invalid('CSV inválido. Salve como CSV UTF-8, com cabeçalhos RN e Data e separador ponto e vírgula ou vírgula.');
  }
  function readWorkbook(buffer,{zip=globalThis.fflate,XML=globalThis.DOMParser,maxRows=5000,maxXmlBytes=12*1024*1024}={}){
    if(!zip||!XML)invalid('Leitor Excel indisponível. Tente novamente.');
    const bytes=new Uint8Array(buffer);
    const decoder=new TextDecoder();
    const extract=(allowed)=>{let total=0;return zip.unzipSync(bytes,{filter:f=>{
      if(!allowed.includes(f.name))return false;
      total+=f.originalSize;if(total>maxXmlBytes)invalid('A planilha descompactada é grande demais. Divida o arquivo.');return true;
    }});};
    const elements=(doc,name)=>Array.from(doc?.getElementsByTagNameNS('*',name)||[]);
    const parse=bytes=>{
      if(!bytes)invalid('A planilha Excel está incompleta.');
      const source=decoder.decode(bytes);
      if(/<!DOCTYPE|<!ENTITY/i.test(source))invalid('Planilha Excel inválida.');
      const doc=new XML().parseFromString(source,'text/xml');
      if(elements(doc,'parsererror').length)invalid('Planilha Excel inválida.');
      return doc;
    };
    const meta=extract(['xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/styles.xml']);
    const book=parse(meta['xl/workbook.xml']), rels=parse(meta['xl/_rels/workbook.xml.rels']);
    const date1904=/^(1|true)$/i.test(elements(book,'workbookPr')[0]?.getAttribute('date1904')||'');
    const sheets=elements(book,'sheet'), sheet=sheets.find(x=>x.getAttribute('name')===SHEET)||sheets[0];
    const path=elements(rels,'Relationship').find(r=>r.getAttribute('Id')===sheet?.getAttribute('r:id'))?.getAttribute('Target')||'';
    const sheetPath=path[0]==='/'?path.slice(1):'xl/'+path;
    if(!/^xl\/worksheets\/[\w.-]+\.xml$/.test(sheetPath))invalid('A aba de lançamentos não foi encontrada.');
    const files=extract([sheetPath,'xl/sharedStrings.xml']);
    const rich=node=>elements(node,'t').filter(t=>t.parentNode?.localName!=='rPh').map(t=>t.textContent).join('');
    const shared=files['xl/sharedStrings.xml']?elements(parse(files['xl/sharedStrings.xml']),'si').map(rich):[];
    const styleDoc=meta['xl/styles.xml']?parse(meta['xl/styles.xml']):null;
    const custom=new Map(elements(styleDoc,'numFmt').map(n=>[n.getAttribute('numFmtId'),n.getAttribute('formatCode')]));
    const styles=elements(elements(styleDoc,'cellXfs')[0],'xf').map(n=>{
      const id=n.getAttribute('numFmtId');
      return id==='9'||id==='10'||/%/.test((custom.get(id)||'').replace(/"[^"]*"|\\.|\[[^\]]*\]/g,''));
    });
    const rows=[];
    for(const node of elements(parse(files[sheetPath]),'row')){
      const line=Number(node.getAttribute('r')),cells=[];
      for(const cell of elements(node,'c')){
        const coord=cell.getAttribute('r')||'',letters=coord.match(/^[A-Z]+/)?.[0]||'';
        let col=0;for(const l of letters)col=col*26+l.charCodeAt(0)-64;
        const t=cell.getAttribute('t'),v=elements(cell,'v')[0]?.textContent;
        if(elements(cell,'f').length||t==='e')invalid('Célula '+coord+': substitua a fórmula ou erro por um valor antes de importar.');
        if(!col||((v==null||v==='')&&t!=='inlineStr'))continue;
        if(col>MAX_COLS)invalid('O arquivo tem colunas demais.');
        cells[col-1]=t==='s'?shared[Number(v)]:t==='inlineStr'?rich(cell):t==='n'||!t?
          (styles[Number(cell.getAttribute('s')||'0')]?{type:'percent',value:v}:Number(v)):t==='b'?v==='1':v;
      }
      if(cells.some(v=>!blank(v)))rows.push({cells,line});
      if(rows.length>maxRows)invalid('O Excel ultrapassa o limite de '+maxRows+' linhas.');
    }
    return {rows,date1904};
  }
  async function readFile(file,options={}){
    if(!file||file.size>MAX_BYTES)invalid('Escolha uma planilha de até 3 MB.');
    if(/\.csv$/i.test(file.name))return {rows:readCsv(await file.text()),date1904:false};
    if(/\.xlsx$/i.test(file.name))return readWorkbook(await file.arrayBuffer(),options);
    invalid('Escolha um Excel (.xlsx) ou CSV (.csv).');
  }
  function prepare({rows,date1904=false},{unit,accounts,metrics,demo=false,frequency='MONTH'}){
    const start=rows.findIndex(r=>r.cells.some(v=>!blank(v)));
    const first=rows[start],head=first?.cells||[],rn=head.findIndex(v=>key(v)==='rn'),date=head.findIndex(v=>key(v)==='data'),scope=head.findIndex(v=>key(v)==='unidade'),mode=head.findIndex(v=>['frequência','frequencia'].includes(key(v)));
    const daily=frequency==='DAY', modeLabel=daily?'Diário':'Mensal';
    if(rn<0||date<0)invalid('A primeira linha deve conter os cabeçalhos RN, Data e os nomes dos indicadores.');
    const byHeader=new Map(metrics.map(m=>[key(metricHeader(m)),m])),names=new Map(),codes=new Map();
    for(const person of accounts.filter(p=>p.linked)){
      const label=key(person.name),login=key(person.username);
      names.set(label,[...(names.get(label)||[]),person]);
      codes.set(login,[...(codes.get(login)||[]),person]);
    }
    const cols=[],used=new Set(),problems=[],items=[],seen=new Set();
    for(let i=0;i<head.length;i++){
      const h=key(head[i]);if(!h)continue;
      if(used.has(h))invalid('Cabeçalho repetido: '+text(head[i])+'.');
      used.add(h);if(reserved.has(h))continue;
      const metric=byHeader.get(h);
      if(!metric)invalid('Indicador não cadastrado nesta unidade: '+text(head[i])+'. Baixe o modelo atualizado.');
      cols.push({i,metric});
    }
    if(!cols.length)invalid('A planilha não contém nenhuma coluna de indicador.');
    for(const {line,cells} of rows.slice(start+1)){
      if(!cells.some(v=>!blank(v)))continue;
      const extras=cells.findIndex((v,i)=>!blank(v)&&blank(head[i]));
      if(extras>=0){problems.push('Linha '+line+': coluna '+colName(extras+1)+' sem cabeçalho.');continue;}
      const values=cols.filter(c=>!blank(cells[c.i]));if(!values.length)continue;
      const warn=(problem)=>problems.push('Linha '+line+': '+problem+'.');
      if(mode>=0&&key(cells[mode])!==key(modeLabel)){warn('o arquivo não corresponde ao modo '+modeLabel);continue;}
      if(scope>=0&&key(cells[scope])!==key(unit)){warn('a unidade do arquivo não é '+unit);continue;}
      const login=key(cells[rn]),found=codes.get(login)||names.get(login)||[];
      if(found.length!==1){warn(found.length?'RN com nome ambíguo; use o login cadastrado':'RN não vinculado nesta unidade');continue;}
      const person=found[0];
      try{
        const period=month(cells[date],date1904,frequency), signature=person.id+'|'+period;
        if(seen.has(signature)){warn(daily?'RN repetido no mesmo dia':'RN repetido na mesma competência');continue;}
        seen.add(signature);
        for(const {i,metric} of values){
          try{items.push({entry:{profile_id:person.id,metric_id:metric.id,period,actual:number(cells[i],metric.format)},line,person,metric});}
          catch(err){warn(metric.name+': '+err.message);}
        }
      }catch(err){warn(err.message);}
      if(items.length>MAX)invalid('O limite é de 1.000 valores por arquivo. Divida o lote.');
    }
    if(problems.length)return {items:[],problems};
    if(!items.length&&!demo)invalid('Nenhum valor preenchido. Células vazias não alteram lançamentos.');
    return {items,problems};
  }
  function template({unit,accounts,metrics,period,frequency='MONTH',zip=globalThis.fflate}){
    if(!zip)invalid('Gerador Excel indisponível. Tente novamente.');
    if(metrics.length>MAX_COLS-4)invalid('Há mais de 124 indicadores; use arquivos menores com parte das colunas.');
    const daily=frequency==='DAY', mode=daily?'Diário':'Mensal';
    const headers=['RN',...metrics.map(metricHeader),'Data','Unidade','Frequência'];
    const date=(daily?period.slice(8,10)+'/':'')+period.slice(5,7)+'/'+period.slice(0,4);
    const values=[headers,...accounts.filter(p=>p.linked).map(p=>[p.username,...metrics.map(()=>''),date,unit,mode])];
    const ns='http://schemas.openxmlformats.org';
    const main=ns+'/spreadsheetml/2006/main', rel=ns+'/officeDocument/2006/relationships', pkg=ns+'/package/2006';
    const sheet=(matrix,edit)=>'<worksheet xmlns="'+main+'">'+
      (edit?'<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>':'')+
      '<cols>'+matrix[0].map((v,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+(edit?Math.max(17,Math.min(36,v.length+4)):104)+'" customWidth="1"/>').join('')+'</cols>'+
      '<sheetData>'+matrix.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((v,j)=>v===''?'':'<c r="'+colName(j+1)+(i+1)+'" t="inlineStr"'+(i===0?' s="1"':'')+'><is><t xml:space="preserve">'+xmlText(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>';
    const links=(ns,rows)=>'<Relationships xmlns="'+ns+'">'+rows.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>';
    const files={
      '[Content_Types].xml':'<Types xmlns="'+pkg+'/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+
        [['workbook.xml','sheet.main'],['worksheets/sheet1.xml','worksheet'],['worksheets/sheet2.xml','worksheet'],['styles.xml','styles']].map(([file,type])=>'<Override PartName="/xl/'+file+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+type+'+xml"/>').join('')+'</Types>',
      '_rels/.rels':links(pkg+'/relationships',[['rId1','officeDocument','xl/workbook.xml']]),
      'xl/workbook.xml':'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><bookViews><workbookView/></bookViews><sheets><sheet name="'+SHEET+'" sheetId="1" r:id="rId1"/><sheet name="Como preencher" sheetId="2" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':links(pkg+'/relationships',[['rId1','worksheet','worksheets/sheet1.xml'],['rId2','worksheet','worksheets/sheet2.xml'],['rId3','styles','styles.xml']]),
      'xl/styles.xml':'<styleSheet xmlns="'+main+'"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF183B5B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
      'xl/worksheets/sheet1.xml':sheet(values,true),
      'xl/worksheets/sheet2.xml':sheet([['SPO | DisbGestão'],['Preencha somente os valores realizados na aba Lançamentos.'],['Use uma linha por RN e '+(daily?'dia':'mês')+'. RN é o login já vinculado à unidade.'],[daily?'Preencha a data completa do resultado. Exemplo: 15/12/2026.':'A Data determina o mês do resultado. Exemplo: 12/2026.'],['Não altere a coluna Frequência. Resultados diários não somam nem substituem o mensal.'],['Célula vazia não altera o publicado. Digite zero para gravar zero.'],['Em indicadores percentuais, digite 3,5 ou 3,5% para lançar 3,5%.'],['As metas não mudam; cadastre ou ajuste pela tela de lançamento manual.'],['Cole somente valores, sem fórmulas. Revise a prévia antes de confirmar.']],false)
    };
    return zip.zipSync(Object.fromEntries(Object.entries(files).map(([f,s])=>[f,zip.strToU8(s)])));
  }
  globalThis.DISB_SALES_KPI_IMPORT={csvRows,readCsv,readWorkbook,readFile,prepare,template,rowKey,month,number,MIME};
})();
