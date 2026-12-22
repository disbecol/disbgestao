(() => {
'use strict';
const catalog=[
 ['pagv','PAGV',30,1,'%'],['toos','TOOS Falta Teórica',40,1,'%'],['stockout','Stockout Cesta Foco',30,1,'%'],['nps','NPS PDV (Meta Regional)',30,1,'%'],
 ['expansao','Expansão Indústrias MKT',20,2],['cerveja-tt','Volume Cerveja TT',50,2],['rgb','Volume RGB',50,2],['high-end','Volume High End',50,2],
 ['sem-alcool','Volume Cerveja Sem Álcool',30,3],['match','Volume MATCH',30,3],['nab','Volume NAB TT',40,3],['refri-zero','Volume Refri Zero',20,3],
 ['marketplace','GMV Marketplace 1P + 3P Core',20,3,'R$'],['ze-delivery','GMV Zé Delivery',20,3,'R$'],['dist-rgb','Distribuição RGB',20,3],['dist-foco','Distribuição Marcas Foco',20,3]
];
const months=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const periods=Object.fromEntries([['mt','MT anual'],['ytd','Acumulado (YTD)'],...months.map((m,i)=>[String(i+1).padStart(2,'0'),m])]);
const fmt=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:4});
const brl=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const display=(n,unit)=>n==null?'—':unit==='R$'?brl.format(n):fmt.format(n)+(unit==='%'?'%':'');
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function summarize(defs,cells){
 const values=defs.map(([id])=>cells['score:'+id]?.points).filter(Number.isFinite);
 return {entered:values.length,total:values.reduce((a,b)=>a+b,0),max:defs.reduce((a,x)=>a+x[2],0)};
}
function create({context,hasPermission}){
 let release,view='score',metric=catalog[0][0];
 function stop(){release?.stop();release=null;}
 function canLeave(){return release?.canLeave()??true;}
 async function enter(){
  stop();
  const root=document.getElementById('salesPnrRoot');
  const initial=context();
  if(!root||!initial.user||!initial.unit||!initial.client||!['SALES_PNR_VIEW','SALES_PNR_MANAGE'].some(hasPermission))return;
  let year=Math.max(2026,Math.min(2100,Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'America/Fortaleza'}).format(new Date()))));
  let seq=0,closed=false,saving=false,dirty=false,snapshot=null,editing=null;
  const active=()=>!closed&&context().user?.id===initial.user.id&&context().unit===initial.unit;
  const manage=()=>hasPermission('SALES_PNR_MANAGE');
  const guard=()=>!saving&&(!dirty||confirm('Descartar as alterações ainda não salvas no PNR?'));
  release={canLeave:guard,stop(){closed=true;root.onchange=root.onclick=root.onsubmit=root.oninput=null;root.replaceChildren();}};
  const rpc=async(edit)=>{const {data,error}=await initial.client.rpc('sales_pnr',{p_unit:initial.unit,p_year:year,p_edit:edit??null});if(error)throw error;return data;};
  root.innerHTML=`<div class="pnr-tools"><label>Ano de referência <input data-pnr-year type="number" min="2026" max="2100" step="1" value="${year}"></label><span class="pnr-unit">${escape(initial.unit)}</span><button type="button" class="btn secondary" data-pnr-reload>Atualizar</button></div><div class="pnr-tabs" aria-label="Visão do PNR"><button type="button" class="btn secondary" data-pnr-tab="score">Pontuação</button><button type="button" class="btn secondary" data-pnr-tab="month">Mês a mês</button></div><p data-pnr-status role="status" aria-live="polite"></p><div data-pnr-edit></div><div data-pnr-body></div>`;
  const status=root.querySelector('[data-pnr-status]'),body=root.querySelector('[data-pnr-body]'),editor=root.querySelector('[data-pnr-edit]');
  const say=s=>{status.textContent=s;};
  const setLocked=()=>root.querySelectorAll('button,input,select').forEach(el=>{el.disabled=saving;});
  const editButton=(p,id,label)=>manage()?`<button type="button" class="btn secondary pnr-edit-btn" data-pnr-period="${p}" data-pnr-id="${id}" aria-label="Editar ${escape(label)}">Editar</button>`:'';
  function render(){
   root.querySelectorAll('[data-pnr-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pnrTab===view)));
   if(!snapshot){body.replaceChildren();return;}
   const {cells}=snapshot;
   if(view==='score'){
    const s=summarize(catalog,cells);
    body.innerHTML=`<div class="pnr-overview"><div><span>Pontos lançados</span><strong>${s.entered?fmt.format(s.total):'—'} <small>/ ${s.max}</small></strong><span>${s.entered} de ${catalog.length} indicadores preenchidos</span></div><p>Os pontos são informados no quadro e somados por bloco. Não são calculados a partir das metas ou do realizado.</p></div>`+
     [1,2,3].map(g=>{const defs=catalog.filter(x=>x[3]===g),b=summarize(defs,cells);
      return `<section class="pnr-block"><h2>Bloco ${g} <span>${b.entered?fmt.format(b.total):'—'} / ${b.max}</span></h2><ul>${defs.map(([id,name,max])=>`<li><button type="button" class="pnr-indicator" data-pnr-open="${id}">${name}</button><span class="pnr-value">${display(cells['score:'+id]?.points)} <small>/ ${max}</small></span>${editButton('score',id,'pontuação de '+name)}</li>`).join('')}</ul></section>`;
     }).join('');
   }else{
    const [,name,, ,unit]=catalog.find(x=>x[0]===metric);
    body.innerHTML=`<label class="pnr-select">Indicador <select data-pnr-select>${catalog.map(([id,n])=>`<option value="${id}" ${id===metric?'selected':''}>${n}</option>`).join('')}</select></label><p>Meta e realizado são lançados por período. MT anual e acumulado são lançamentos separados, sem soma automática.</p><div class="pnr-table"><table><thead><tr><th scope="col">Período</th><th scope="col">Meta</th><th scope="col">Realizado</th>${manage()?'<th scope="col">Ação</th>':''}</tr></thead><tbody>${[...months.map((_,i)=>String(i+1).padStart(2,'0')),'mt','ytd'].map(p=>{const r=cells[p+':'+metric]??{};return `<tr><th scope="row">${periods[p]}</th><td>${display(r.target,unit)}</td><td>${display(r.actual,unit)}</td>${manage()?'<td>'+editButton(p,metric,periods[p]+' de '+name)+'</td>':''}</tr>`;}).join('')}</tbody></table></div>`;
   }
  }
  function edit(period,id){
   const [,name,max,,unit]=catalog.find(x=>x[0]===id),row=snapshot.cells[period+':'+id]??{};
   editing={period,metric:id,revision:snapshot.revision};
   const input=(key,label,limits='')=>`<label>${label}<input name="${key}" type="text" inputmode="decimal" maxlength="24" ${limits} value="${row[key]==null?'':fmt.format(row[key])}"></label>`;
   editor.innerHTML=`<form class="pnr-form"><h2>${name} <span>· ${period==='score'?'Pontuação do quadro':periods[period]}</span></h2><p>${period==='score'?'Informe os pontos de 0 a '+max+'.':'Informe os valores'+(unit?' em '+unit:'')+'.'} Campo em branco fica sem lançamento.</p><div class="pnr-fields">${period==='score'?input('points','Pontos'):input('target','Meta')+input('actual','Realizado')}</div><div class="pnr-actions"><button class="btn" type="submit">Salvar lançamento</button><button class="btn secondary" type="button" data-pnr-cancel>Cancelar</button></div></form>`;
   editor.querySelector('input').focus();
  }
  function clear(){dirty=false;editing=null;editor.replaceChildren();}
  async function load(){
   const id=++seq;clear();snapshot=null;render();say('Carregando lançamentos do PNR…');
   try{const data=await rpc();if(!active()||id!==seq)return;snapshot=data;render();say('');}
   catch{if(active()&&id===seq)say('Não foi possível carregar o PNR. Use Atualizar para tentar novamente.');}
  }
  root.oninput=e=>{if(e.target.closest('.pnr-form'))dirty=true;};
  root.onchange=e=>{
   const t=e.target;
   if(t.matches('[data-pnr-year]')){
    const n=Number(t.value);
    if(!Number.isInteger(n)||n<2026||n>2100||!guard()){t.value=year;return;}
    year=n;void load();
   }else if(t.matches('[data-pnr-select]')){
    if(!guard()){t.value=metric;return;}
    metric=t.value;clear();say('');render();
   }
  };
  root.onclick=e=>{
   const b=e.target.closest('button');if(!b||b.type==='submit'||!guard())return;
   if(b.hasAttribute('data-pnr-reload')){void load();return;}
   if(b.hasAttribute('data-pnr-cancel')){clear();say('');return;}
   if(b.dataset.pnrTab){clear();view=b.dataset.pnrTab;render();return;}
   if(b.dataset.pnrOpen){clear();metric=b.dataset.pnrOpen;view='month';render();body.querySelector('select')?.focus();return;}
   if(b.dataset.pnrPeriod&&snapshot&&manage()){clear();say('');edit(b.dataset.pnrPeriod,b.dataset.pnrId);}
  };
  root.onsubmit=async e=>{
   if(!e.target.matches('.pnr-form'))return;e.preventDefault();
   if(saving||!snapshot||!editing||!manage())return;
   const row={},max=catalog.find(x=>x[0]===editing.metric)[2];
   for(const [k,v] of new FormData(e.target)){
    const raw=v.trim();if(!raw)continue;
    const normalized=raw.includes(',')||/^-?\d{1,3}(?:\.\d{3})+$/.test(raw)?raw.replace(/\./g,'').replace(',','.'):raw;
    if(!/^-?\d+(?:\.\d{1,4})?$/.test(normalized)||!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,4})?$|^-?\d+\.\d{1,4}$/.test(raw)){say('Use um número válido, por exemplo 1.234,50.');return;}
    const n=Number(normalized);
    if(Math.abs(n)>1e12||(k==='points'&&(n<0||n>max))){say(k==='points'?'Informe pontos entre 0 e '+max+'.':'Valor acima do limite.');return;}
    row[k]=n;
   }
   saving=true;setLocked();say('Salvando…');
   try{const data=await rpc({...editing,row});if(!active())return;snapshot=data;clear();render();say('Lançamento salvo.');}
   catch(err){if(active())say(/PNR_CONFLICT/.test(err?.message)?'Outro lançamento foi salvo neste ano. Atualize antes de editar novamente.':'Não foi possível salvar. O formulário foi mantido.');}
   finally{if(active()){saving=false;setLocked();}}
  };
  await load();
 }
 return {enter,stop,canLeave};
}
globalThis.DISB_SALES_PNR={create,catalog,summarize};
})();
