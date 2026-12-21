/* Matriz de ocorrências de vendedores. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DISB_SALES_MATRIX=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 'use strict';
 const steps=['1ª Advertência verbal','2ª Rota com supervisor','3ª Advertência escrita','4ª Advertência escrita','5ª Suspensão de 1 dia','6ª Suspensão de 2 dias','7ª Suspensão de 3 dias','8ª Suspensão de 4 dias','9ª Avaliar perfil do vendedor'];
 const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const day=v=>new Date(v+'T12:00:00Z').getTime()/86400000;
 const shift=(v,n)=>new Date((day(v)+n)*86400000).toISOString().slice(0,10);
 const date=v=>v?String(v).slice(0,10).split('-').reverse().join('/'):'—';
 const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
 function sequence(events,now=today()){
  const sorted=[...events].sort((a,b)=>a.occurrence_date.localeCompare(b.occurrence_date)||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
  let prior='',cycle=[];const stages=new Map();
  for(const event of sorted){if(prior&&day(event.occurrence_date)-day(prior)>=45)cycle=[];cycle.push(event);stages.set(event.id,steps[Math.min(cycle.length-1,steps.length-1)]);prior=event.occurrence_date;}
  return {events:sorted,stages,current:prior&&day(now)-day(prior)<45?cycle:[],remaining:prior?Math.max(0,day(prior)+45-day(now)):null};
 }
 function create(adapter){
  const root=()=>document.getElementById('view-sales-return-matrix');
  let unit='Matriz Caicó',sellers=[],events=[],selected=null,loading=false,error='',token=0,busy=false,dirty=false,draftId=null,cases=[],caseError='',serverDate='';const noteDrafts=new Map();
  const ctx=()=>adapter.context();
  function stop(){token++;sellers=[];events=[];selected=null;error='';loading=false;busy=false;dirty=false;draftId=null;cases=[];caseError='';serverDate='';unit='Matriz Caicó';noteDrafts.clear();const box=root();if(box)box.innerHTML='';}
  function canLeave(){if(busy){adapter.toast('Aguarde a conclusão da operação.','error');return false;}if(dirty&&!confirm('Há alterações não salvas. Deseja descartá-las?'))return false;dirty=false;return true;}
  async function allRows(table,order,filter){
   const rows=[];
   for(let from=0;;from+=1000){
    let query=ctx().client.from(table).select('*');if(filter)query=query.eq('unit',filter);
    const result=await query.order(order).order('id').range(from,from+999);
    if(result.error)throw result.error;rows.push(...result.data);if(result.data.length<1000)return rows;
   }
  }
  async function load(){
   if(!ctx().client||!ctx().user)return;
   const request=++token;loading=true;error='';render();
   try{
    const [people,records,clock]=await Promise.all([allRows('sales_return_matrix_sellers','sector',unit),allRows('sales_return_matrix_events','occurrence_date'),ctx().client.rpc('sales_return_matrix_today')]);
    if(clock.error)throw clock.error;if(!/^\d{4}-\d{2}-\d{2}$/.test(clock.data))throw Error('Data do servidor indisponível.');
    if(request!==token)return;sellers=people;serverDate=clock.data;const ids=new Set(sellers.map(s=>s.id));events=records.filter(e=>ids.has(e.seller_id));
   }catch(e){if(request===token)error=String(e.message||e);}
   finally{if(request===token){loading=false;render();}}
  }
  function render(){
   const box=root();if(!box)return;
   if(loading||error){box.innerHTML=`<div class="page-head"><h1>Matriz de punição de vendedores</h1></div><div class="rt-workspace"><div class="rt-actions"><button class="btn secondary" data-matrix-unit="Matriz Caicó">Matriz</button><button class="btn secondary" data-matrix-unit="Filial Pau dos Ferros">Filial</button><button class="btn secondary" data-matrix-refresh>Atualizar</button></div>${loading?'<p>Carregando…</p>':`<p class="rt-error" role="alert">Não foi possível carregar a matriz: ${escape(error)}</p>`}</div>`;return;}
   const states=new Map(sellers.map(s=>[s.id,sequence(events.filter(e=>e.seller_id===s.id),serverDate||today())]));
   const rows=sellers.map(s=>{const state=states.get(s.id);return `<tr><td>${escape(s.name)}</td><td>${escape(s.sector)}</td>${steps.map((_,i)=>`<td class="rt-penalty-${i<4?'LIBERADO':i<8?'BLOQUEAR':'BLOQUEADO'}">${i===steps.length-1?state.current.slice(i).map(e=>date(e.occurrence_date)).join(' / ')||'—':date(state.current[i]?.occurrence_date)}</td>`).join('')}<td>${escape(s.observation||'—')} <button class="btn secondary" data-matrix-note="${escape(s.id)}">Editar</button></td><td>${state.remaining??'—'}</td></tr>`;}).join('');
   const history=[...events].sort((a,b)=>b.occurrence_date.localeCompare(a.occurrence_date)||b.created_at.localeCompare(a.created_at));
   box.innerHTML=`<div class="page-head"><div><div class="breadcrumb">Entrega / Devoluções</div><h1>Matriz de punição de vendedores</h1><p>Ocorrências registradas manualmente; a sequência reinicia após 45 dias sem ocorrência.</p></div></div>
    <div class="rt-workspace"><div class="rt-actions"><button class="btn secondary" data-matrix-unit="Matriz Caicó" aria-pressed="${unit==='Matriz Caicó'}">Matriz</button><button class="btn secondary" data-matrix-unit="Filial Pau dos Ferros" aria-pressed="${unit==='Filial Pau dos Ferros'}">Filial</button><button class="btn secondary" data-matrix-refresh>Atualizar</button></div>
    ${error?`<p class="rt-error" role="alert">${escape(error)}</p>`:''}${loading?'<p>Carregando…</p>':''}
    <section class="rt-panel"><header><h2>Matriz · ${escape(unit)}</h2></header><div class="rt-table-wrap"><table class="rt-table"><thead><tr><th>Colaborador</th><th>Setor</th>${steps.map(s=>`<th>${escape(s)}</th>`).join('')}<th>Observação</th><th>Prazo (dias)</th></tr></thead><tbody>${rows||'<tr><td colspan="13">Nenhum vendedor cadastrado.</td></tr>'}</tbody></table></div></section>
    <section class="rt-panel"><header><h2>${selected?.id?'Editar ocorrência':'Registrar ocorrência'}</h2></header>
    <p>Para vincular uma devolução auditada, informe o período e consulte. O acesso às devoluções continua sujeito às permissões existentes.</p>
    <form data-matrix-search><div class="rt-grid"><label class="rt-field"><span>De</span><input type="date" name="from" value="${shift(serverDate||today(),-60)}" required></label><label class="rt-field"><span>Até</span><input type="date" name="to" value="${serverDate||today()}" required></label><button class="btn secondary">Consultar devoluções</button></div></form>
    ${caseError?`<p class="rt-error" role="alert">${escape(caseError)}</p>`:''}${cases.length?`<label class="rt-field"><span>Devolução auditada</span><select data-matrix-case><option value="">Selecione</option>${cases.map(c=>`<option value="${escape(c.id)}">${date(c.operation_date)} · ${escape(c.customer_code)} · ${escape(c.customer_name)} · mapa ${escape(c.map_number)}</option>`).join('')}</select></label>`:''}
    ${selected?.case_id?'<p class="rt-note">Ocorrência vinculada a uma devolução auditada.</p>':''}<form data-matrix-form><div class="rt-grid">
    <label class="rt-field"><span>Vendedor</span><select name="seller_id" required><option value="">Selecione</option>${sellers.map(s=>`<option value="${escape(s.id)}" ${selected?.seller_id===s.id?'selected':''}>${escape(s.sector)} · ${escape(s.name)}</option>`).join('')}</select></label>
    <label class="rt-field"><span>Data da devolução</span><input type="date" name="occurrence_date" max="${serverDate||today()}" value="${escape(selected?.occurrence_date||serverDate||today())}" required></label>
    <label class="rt-field"><span>Código do cliente</span><input name="customer_code" maxlength="40" value="${escape(selected?.customer_code||'')}"></label>
    <label class="rt-field"><span>Cliente</span><input name="customer_name" maxlength="200" value="${escape(selected?.customer_name||'')}" required></label>
    <label class="rt-field"><span>Valor (R$)</span><input name="amount" type="number" step="0.01" min="0" value="${selected?.amount_cents==null?'':escape((selected.amount_cents/100).toFixed(2))}"></label>
    <label class="rt-field"><span>Justificativa</span><textarea name="justification" maxlength="2000" required>${escape(selected?.justification||'')}</textarea></label>
    </div><div class="rt-actions"><button class="btn primary" ${busy?'disabled':''}>Salvar ocorrência</button>${selected?'<button class="btn secondary" type="button" data-matrix-cancel>Cancelar edição</button>':''}</div><p data-matrix-error class="rt-error" role="alert"></p></form></section>
    <section class="rt-panel"><header><h2>Histórico de ocorrências</h2></header><div class="rt-table-wrap"><table class="rt-table"><thead><tr><th>Data</th><th>Vendedor</th><th>Etapa</th><th>Código</th><th>Cliente</th><th>Justificativa</th><th>Valor</th><th>Ações</th></tr></thead><tbody>${history.map(e=>`<tr><td>${date(e.occurrence_date)}</td><td>${escape(sellers.find(s=>s.id===e.seller_id)?.name)}</td><td>${escape(states.get(e.seller_id)?.stages.get(e.id))}</td><td>${escape(e.customer_code)}</td><td>${escape(e.customer_name)}</td><td>${escape(e.justification)}</td><td>${e.amount_cents==null?'—':escape((e.amount_cents/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}))}</td><td><button class="btn secondary" data-matrix-edit="${escape(e.id)}">Editar</button></td></tr>`).join('')||'<tr><td colspan="8">Nenhuma ocorrência registrada.</td></tr>'}</tbody></table></div></section></div>`;
  }
  async function save(form){
   const values=Object.fromEntries(new FormData(form)),amount=values.amount.trim();
   if(amount!==''&&(!/^\d+(?:\.\d{1,2})?$/.test(amount)||Number(amount)>1000000000))throw Error('Informe um valor válido.');
   const payload={seller_id:values.seller_id,occurrence_date:values.occurrence_date,customer_code:values.customer_code,customer_name:values.customer_name,justification:values.justification,amount_cents:amount===''?null:Math.round(Number(amount)*100),case_id:selected?.case_id||null};
   if(!draftId)draftId=selected?.id||crypto.randomUUID();
   const {error}=await ctx().client.rpc('sales_return_matrix_save',{p_id:draftId,p_revision:selected?.revision||0,p_data:payload});if(error)throw error;
   selected=null;draftId=null;cases=[];dirty=false;await load();adapter.toast('Ocorrência salva.');
  }
  document.addEventListener('click',async e=>{
   const box=root(),target=e.target.closest('button');if(!box||!target||!box.contains(target))return;
   if(target.dataset.matrixUnit){if(!canLeave())return;unit=target.dataset.matrixUnit;selected=null;draftId=null;cases=[];caseError='';await load();}
   else if(target.hasAttribute('data-matrix-refresh')){if(!canLeave())return;selected=null;await load();}
   else if(target.dataset.matrixNote){
    if(!canLeave())return;const seller=sellers.find(s=>s.id===target.dataset.matrixNote);if(!seller)return;selected=null;draftId=null;render();
    const note=prompt('Observação para '+seller.name,noteDrafts.get(seller.id)??seller.observation??'');if(note===null)return;
    let saved=false;busy=true;try{const result=await ctx().client.rpc('sales_return_matrix_note',{p_id:seller.id,p_revision:seller.revision,p_note:note});if(result.error)throw result.error;noteDrafts.delete(seller.id);await load();adapter.toast('Observação salva.');saved=true;}
    catch(err){noteDrafts.set(seller.id,note);dirty=true;adapter.toast('Não foi possível salvar a observação. Reabra para tentar novamente: '+String(err.message||err),'error');}finally{busy=false;if(saved)render();}
   }
   else if(target.hasAttribute('data-matrix-cancel')){if(!canLeave())return;selected=null;draftId=null;render();}
   else if(target.dataset.matrixEdit){if(!canLeave())return;selected=events.find(v=>v.id===target.dataset.matrixEdit)||null;draftId=null;render();box.querySelector('[data-matrix-form]')?.scrollIntoView();}
  });
  document.addEventListener('change',e=>{
   if(!e.target.matches('[data-matrix-case]'))return;
   const item=cases.find(c=>c.id===e.target.value);if(!item||!canLeave())return;
   selected={case_id:item.id,occurrence_date:item.operation_date,customer_code:item.customer_code,customer_name:item.customer_name,amount_cents:item.amount_cents};draftId=null;dirty=true;render();
  });
  document.addEventListener('submit',async e=>{
   if(e.target.matches('[data-matrix-search]')){
    e.preventDefault();if(!canLeave())return;const values=Object.fromEntries(new FormData(e.target));if(values.to<values.from){caseError='Confira as datas da consulta.';render();return;}
    const request=token;
    try{const result=await ctx().client.rpc('returns_snapshot',{p_unit:unit,p_from:values.from,p_to:values.to});if(result.error)throw result.error;
     if(request!==token)return;const reports=window.DISB_RETURNS.occurrences(result.data.reports||[]);
     cases=(result.data.cases||[]).map(c=>{const report=reports.find(r=>window.DISB_RETURNS.customerDay(r)===window.DISB_RETURNS.customerDay(c));return {...c,customer_name:report?.customer_name||'',amount_cents:report?.amount_cents??null};});
     caseError=cases.length?'':'Nenhuma devolução auditada encontrada neste período.';
    }catch(err){if(request!==token)return;caseError='Não foi possível consultar devoluções: '+String(err.message||err);}
    render();return;
   }
   if(!e.target.matches('[data-matrix-form]'))return;e.preventDefault();if(busy)return;busy=true;
   let saved=false;
   try{await save(e.target);saved=true;}catch(err){const output=e.target.querySelector('[data-matrix-error]');if(output)output.textContent=err.code==='23505'?'Esta devolução já foi registrada na matriz.':/MATRIX_VERSION_CONFLICT/.test(String(err.message))?'Esta ocorrência foi alterada por outra pessoa. Atualize e confira antes de tentar novamente.':String(err.message||err);}
   finally{busy=false;if(saved)render();}
  });
  document.addEventListener('input',e=>{if(e.target.closest('[data-matrix-form]'))dirty=true;});
  document.addEventListener('change',e=>{if(e.target.closest('[data-matrix-form]'))dirty=true;});
  return {enter:load,stop,canLeave};
 }
 return {create,sequence,shift,steps};
});
