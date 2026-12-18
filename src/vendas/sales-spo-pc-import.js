/* The two original BI exports are parsed on the operator's device. */
(() => {
 const limits={maxBytes:24*1024*1024,maxRows:125000,maxXmlBytes:128*1024*1024};
 const text=v=>String(v??'').trim();
 const key=v=>text(v).normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/[^a-zA-Z0-9]/g,'').toLowerCase();
 const keys={
  detail:{unit:['operacao'],pdv:['pdv'],sector:['setor'],name:['nomepdv'],day:['frequenciavisita','diavisita'],joined:['pdvaderidoeexecutado'],adhered:['pdvaderido'],executed:['pdvexecutado']},
  tasks:{unit:['operacao'],pdv:['pdv'],sector:['setor'],day:['datavisita'],task:['idtaskpool'],status:['effectivenessresult'],valid:['validada']}
 };
 const groups={'03_05_09':'ttc','03_05_10':'ttc','03_03_01':'faixa','03_04_01':'cardapio'};
 const weekday={seg:1,ter:2,qua:3,qui:4,sex:5,sab:6,dom:7};
 const branch=v=>{const k=key(v);return ['disbecolcaico','disbecolmatriz','matriz','matrizcaico','mt'].includes(k)?'MT':['disbecolpaudosferros','disbpaudosferros','filialpaudosferros','paudosferros','filial','fl'].includes(k)?'FL':null;};
 const code=v=>/^\d{1,10}$/.test(text(v))?text(v).replace(/^0+(?=\d)/,''):'';
 const flag=v=>['sim','true','1'].includes(key(v))?true:['nao','false','0'].includes(key(v))?false:null;
 function positions(cells,kind){
  const h=cells.map(key), out={};
  for(const [name,aliases] of Object.entries(keys[kind])){
   const found=h.flatMap((value,i)=>aliases.includes(value)?[i]:[]);
   if(found.length!==1)return null;
   out[name]=found[0];
  }
  return out;
 }
 function csvParse(input){
  let best=null;
  for(const sep of [';',',','\t']){
   const source=input.replace(/^\uFEFF/,'').replace(/^sep=[;,\t]\r?\n/i,'');
   const first=source.trimStart().split(/\r?\n/,1)[0].split(sep).map(x=>x.replace(/^"|"$/g,''));
   if(!positions(first,'detail')&&!positions(first,'tasks'))continue;
   best=sep;break;
  }
  if(!best)throw Error('Cabeçalhos não reconhecidos. Use o relatório original exportado pelo BI.');
  return globalThis.DISB_SALES_KPI_IMPORT.csvRows(input.replace(/^\uFEFF/,'').replace(/^sep=[;,\t]\r?\n/i,''),best,limits.maxRows).map((cells,line)=>({cells,line:line+1}));
 }
 async function read(file,loadZip){
  if(!file||file.size>limits.maxBytes)throw Error('Selecione um CSV ou Excel de até 24 MB. Se necessário, filtre a exportação no BI.');
  if(/\.xlsx$/i.test(file.name)){
   await loadZip();return globalThis.DISB_SALES_KPI_IMPORT.readWorkbook(await file.arrayBuffer(),limits);
  }
  if(!/\.csv$/i.test(file.name))throw Error('Use arquivo .csv ou .xlsx.');
  const bytes=await file.arrayBuffer();let s;
  try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{s=new TextDecoder('windows-1252').decode(bytes);}
  return {rows:csvParse(s),date1904:false};
 }
 function prepare(input,kind,unit,date){
  const wanted=branch(unit), first=input.rows.findIndex(r=>r.cells.some(v=>text(v)));
  const pos=first<0?null:positions(input.rows[first].cells,kind);
  if(!wanted||!pos)throw Error('O arquivo selecionado não corresponde ao relatório ou à unidade. Use a exportação original do BI.');
  const rows=new Map(), seen=new Set();let coverage=0,unknown=0;
  for(const {cells,line} of input.rows.slice(first+1)){
   const get=k=>cells[pos[k]];
   const u=branch(get('unit')), pdv=code(get('pdv')), sector=code(get('sector'));
   if(!u){if(pdv&&sector)unknown++;continue;}
   if(u!==wanted)continue;
   if(kind==='detail'){
    if(!pdv||pdv==='0'||!sector)throw Error('Linha '+line+': PDV ou setor inválido.');
    if(rows.has(pdv))throw Error('Linha '+line+': PDV repetido na unidade.');
    const days=text(get('day')).split(/[\s,;/]+/).map(x=>weekday[key(x).slice(0,3)]).filter(Boolean);
    const joined=flag(get('joined')),adhered=flag(get('adhered')),executed=flag(get('executed'));
    if((joined===true&&!(adhered===true&&executed===true))||(joined===false&&adhered===true&&executed===true))
     throw Error('Linha '+line+': situação de aderência e execução inconsistente.');
    const name=text(get('name'));if(!name||name.length>180)throw Error('Linha '+line+': nome do PDV ausente ou fora do limite.');
    rows.set(pdv,{pdv,sector,name,days:[...new Set(days)],joined,adhered,executed});coverage++;
   }else{
    const category=groups[text(get('task'))], valid=flag(get('valid'));
    const open=!!category&&key(get('status'))==='open'&&valid===false;
    let dateText=get('day');
    if(typeof dateText==='string')dateText=dateText.trim().replace(/^(\d{4}-\d\d-\d\d|\d{1,2}\/\d{1,2}\/\d{4})[ T].*$/,'$1');
    let day;
    try{day=globalThis.DISB_SALES_KPI_IMPORT.month(dateText,input.date1904,'DAY');}catch{if(open)throw Error('Linha '+line+': Data Visita inválida em tarefa aberta de TTC.');continue;}
    if(day!==date)continue;
    coverage++;if(pdv)seen.add(pdv);
    if(!open)continue;
    if(!pdv||pdv==='0'||!sector)throw Error('Linha '+line+': PDV ou setor inválido em tarefa aberta de TTC.');
    const id=pdv+'|'+sector;
    const item=rows.get(id)||{pdv,sector,reasons:[]};
    if(!item.reasons.includes(category))item.reasons.push(category);
    rows.set(id,item);
   }
  }
  if(unknown)throw Error('Há operações não reconhecidas. Confira o filtro e a coluna Operação do BI.');
  if(!coverage)throw Error(kind==='tasks'?'O arquivo não tem registros da unidade para esta Data Visita. Não foi interpretado como zero.':'O arquivo não contém PDVs desta unidade.');
  if(rows.size>5000)throw Error('Arquivo acima do limite para uma unidade e data.');
  return {rows:[...rows.values()],coverage,unique:kind==='tasks'?seen.size:rows.size};
 }
 globalThis.DISB_SPO_PC_IMPORT={read,prepare,csvParse,branch};
})();
