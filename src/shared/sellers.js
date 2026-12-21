/* Nomes de vendedores da aba Base; códigos e clientes permanecem isolados por unidade. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DISB_SELLERS=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 'use strict';
 const SPREADSHEET='1hYle_7TyEitARZOYgYPoO5hUcxHsj0xxhTP7YCccGTM',GID=1895720670;
 const clean=v=>String(v??'').trim().replace(/\s+/g,' '),norm=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const code=v=>/^\d+(?:\.0+)?$/.test(clean(v))?clean(v).replace(/\.0+$/,'').replace(/^0+(?=\d)/,''):'';
 const unit=v=>/filial|pau dos ferros/.test(norm(v))?'Filial Pau dos Ferros':/matriz|caico/.test(norm(v))?'Matriz Caicó':'';
 let directory={},customers=new Map(),owner='',last=0,task=null,epoch=0;
 function parse(rows){const result={},blocks=[];for(let r=0;r<Math.min(5,rows.length);r++)for(let c=0;c<(rows[r]||[]).length;c++){const label=unit(rows[r][c]);if(label&&!blocks.some(b=>b.unit===label))blocks.push({unit:label,column:c,start:r+1});}
  if(blocks.length!==2)throw Error('A aba Base precisa dos grupos Matriz e Filial, com código e nome lado a lado.');
  for(const block of blocks){const values={};for(let r=block.start;r<rows.length;r++){const id=code(rows[r]?.[block.column]),name=clean(rows[r]?.[block.column+1]);if(!id&&!name)continue;if(!id||!name||/^\d+$/.test(name))throw Error('Confira código e nome na aba Base, linha '+(r+1)+'.');if(values[id]&&values[id]!==name)throw Error('Código de vendedor duplicado na '+block.unit+'.');values[id]=name;}if(!Object.keys(values).length)throw Error('A aba Base está vazia para '+block.unit+'.');result[block.unit]=values;}
  return result;
 }
 function install(data){directory=structuredClone(data);}
 function setCustomers(rows){customers=new Map((rows||[]).filter(r=>r.seller_code!=null&&unit(r.branch)).map(r=>[unit(r.branch)+'|'+code(r.code),r.seller_code]));}
 function name(value,branch){const values=clean(value);if(!values)return '';return [...new Set(values.split(/\s+\/\s+|\s*;\s*/).map(part=>{const id=code(part),group=directory[unit(branch)];return id?(group?.[id]||(group?'Vendedor não cadastrado na Base':'Nome do vendedor indisponível')):part;}))].join(' / ');}
 function enrichRow(row,branch){const scope=unit(branch||row.unit||row.branch),key=code(row.customer_code||row.code),catalog=customers.get(scope+'|'+key),raw=catalog??(clean(row.seller_code)?row.seller_code:row.seller);return {...row,seller_code:catalog??row.seller_code??code(row.seller),seller:name(raw,scope)};}
 function enrichSnapshot(data,branch){const result={...data};for(const field of ['reports','cases','orders','customers','priorities','monitoring','penalties','period_rows'])if(Array.isArray(data?.[field]))result[field]=data[field].map(row=>enrichRow(row,branch));return result;}
 function read(raw){const start=raw.indexOf('{'),end=raw.lastIndexOf('}'),data=JSON.parse(raw.slice(start,end+1));if(data.status==='error'||!Array.isArray(data.table?.rows))throw Error('Não foi possível ler a aba Base.');return [data.table.cols.map(col=>col.label||''),...data.table.rows.map(row=>data.table.cols.map((_,i)=>row.c?.[i]?.v??''))];}
 async function load({userId,fetch:fetcher=globalThis.fetch,storage=globalThis.localStorage,now=Date.now}={}){
  if(!userId)return {skipped:true};if(owner!==userId){owner=userId;epoch++;directory={};customers.clear();last=0;task=null;try{const cached=JSON.parse(storage?.getItem('disb.sellers.'+owner)||'null');if(cached?.data)install(cached.data);}catch{/* invalid cache is replaced */}}
  if(globalThis.navigator?.onLine===false)return {cached:true};if(task)return task;if(last&&now()-last<120000)return {cached:true};const token=epoch,who=owner;last=now();const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),12000);
  task=(async()=>{try{const response=await fetcher(`https://docs.google.com/spreadsheets/d/${SPREADSHEET}/gviz/tq?tqx=out:json&gid=${GID}&headers=1`,{cache:'no-store',signal:abort.signal});if(!response.ok)throw Error('A aba Base não está disponível ('+response.status+').');const data=parse(read(await response.text()));if(token!==epoch||owner!==who)return {skipped:true};install(data);try{storage?.setItem('disb.sellers.'+who,JSON.stringify({data,at:now()}));}catch{/* names remain available for this session */}return {count:Object.values(data).reduce((n,v)=>n+Object.keys(v).length,0)};}catch(error){return {error:String(error?.message||error),cached:Object.keys(directory).length>0};}finally{clearTimeout(timer);if(token===epoch)task=null;}})();return task;
 }
 return {SPREADSHEET,GID,parse,install,setCustomers,name,enrichRow,enrichSnapshot,load,code,unit,read};
});
