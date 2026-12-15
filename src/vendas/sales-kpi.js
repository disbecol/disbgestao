/* Painel de Indicadores: estado volátil, escopo por login/unidade, sem cache local. */
(() => {
  'use strict';
  const OWN='SALES_KPI_OWN', MANAGE='SALES_KPI_MANAGE';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const dayNow=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).format();
  const monthNow=()=>dayNow().slice(0,7);
  const dayOffset=(value,n)=>new Date(Date.parse(value+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
  const dayLabel=ymd=>ymd.slice(8,10)+'/'+ymd.slice(5,7)+'/'+ymd.slice(0,4);
  const validDay=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&v>='2020-01-01'&&v<='2100-12-31'&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&dayOffset(v,0)===v;
  const monthOffset=(ym,offset)=>{const [y,m]=ym.split('-').map(Number);return new Date(Date.UTC(y,m-1+offset,1)).toISOString().slice(0,7);};
  const monthLabel=(ym,short=false)=>new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC',month:short?'short':'long',...(!short&&{year:'numeric'})}).format(new Date(ym.slice(0,7)+'-01T12:00:00Z'));
  const cleanNumber=(value,places=4)=>{
    const s=String(value??'').trim();
    if(!new RegExp('^-?\\d+(?:[.,]\\d{1,'+places+'})?$').test(s)||Math.abs(Number(s.replace(',','.')))>=1e12)throw Error('KPI_NUMBER');
    return s.replace(',','.');
  };
  const gap=(metric,row)=>!row||row.target==null?null:Math.max(0,Math.round((metric.direction==='LOWER'?Number(row.actual)-Number(row.target):Number(row.target)-Number(row.actual))*10000)/10000);
  const change=(row,prior)=>row&&prior?Math.round((Number(row.actual)-Number(prior.actual))*10000)/10000:null;
  const format=(value,type,difference=false)=>{
    if(value==null)return '—';
    if(type==='BRL')return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value);
    return new Intl.NumberFormat('pt-BR',{maximumFractionDigits:type==='PERCENT'?2:4}).format(value)+(type==='PERCENT'?(difference?' p.p.':'%'):'');
  };
  const validMonth=m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)&&m>='2020-01'&&m<='2100-12';
  const statusText=e=>{
    const m=String(e?.message||e);
    if(/FORBIDDEN/.test(m)||e?.code==='42501')return 'Seu login não tem acesso a esta operação nesta unidade.';
    if(/KPI_REVISION_CONFLICT/.test(m))return 'Outro lançamento foi salvo para esta competência. Copie seus valores, atualize o painel e confira antes de salvar.';
    if(/unique|duplicate/i.test(m)||e?.code==='23505')return 'Já existe um indicador com esse nome na unidade.';
    if(/KPI_PROFILE_UNAVAILABLE/.test(m))return 'O login selecionado não está disponível para o painel nesta unidade.';
    if(/KPI_NUMBER/.test(m))return 'Digite os valores sem separador de milhar. Use até duas casas decimais para R$ ou % e até quatro para número.';
    if(/KPI_INVALID_BATCH/.test(m))return 'Confira os indicadores e as competências no arquivo.';
    if(/KPI_INVALID|23514|23502|22P02|22003/.test(m))return 'Confira a competência e os valores informados.';
    if(e?.code==='PGRST202'||/sales_kpi_(state|command|import_actuals)/i.test(m))return 'O painel ainda não está disponível no servidor.';
    return 'Não foi possível concluir. Confira a conexão e tente novamente.';
  };
  function trend(metric,rows,month,frequency='MONTH'){
    const daily=frequency==='DAY';
    const months=Array.from({length:daily?7:6},(_,i)=>daily?dayOffset(month,i-6):monthOffset(month,i-5));
    const byMonth=new Map(rows.map(r=>[daily?r.period:r.period.slice(0,7),r]));
    const values=months.map(m=>byMonth.get(m)); const populated=values.filter(Boolean);
    const coords=populated.flatMap(r=>[r.actual,r.target].filter(v=>v!=null).map(Number));
    const min=Math.min(...coords), max=Math.max(...coords);
    const y=v=>min===max?30:53-46*((Number(v)-min)/(max-min)); const x=i=>15+i*(daily?250/6:50);
    const points=(key)=>values.map((r,i)=>r?.[key]!=null?[x(i),y(r[key])]:null);
    const series=(key,cls)=>points(key).map((p,i,a)=>!p?'':(a[i-1]?'<line x1="'+a[i-1][0]+'" y1="'+a[i-1][1]+'" x2="'+p[0]+'" y2="'+p[1]+'"/>':'')+'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="2.7"/>').join('');
    const plot=populated.length?'<svg class="sk-graph" viewBox="0 0 280 60" aria-hidden="true"><g class="sk-target">'+series('target')+'</g><g class="sk-actual">'+series('actual')+'</g></svg><p class="sk-key"><span>● Realizado</span><span>◌ Meta</span></p>':'';
    return '<details class="sk-history"><summary>'+ (daily?'Evolução em 7 dias':'Evolução em 6 meses')+'</summary>'+plot+
      '<div class="sk-trend-wrap"><table><thead><tr><th scope="col">'+(daily?'Dia':'Mês')+'</th><th scope="col">Realizado</th><th scope="col">Meta</th></tr></thead><tbody>'+
      values.map((r,i)=>'<tr><th scope="row">'+esc(daily?dayLabel(months[i]):monthLabel(months[i],true)+'/'+months[i].slice(0,4))+'</th><td>'+esc(format(r?.actual,metric.format))+'</td><td>'+esc(format(r?.target,metric.format))+'</td></tr>').join('')+'</tbody></table></div></details>';
  }
  function card(metric,all,month,frequency='MONTH'){
    const daily=frequency==='DAY';
    const rows=all.filter(r=>r.metric_id===metric.id);
    const period=r=>daily?r.period:r.period.slice(0,7);
    const row=rows.find(r=>period(r)===month),prior=rows.find(r=>period(r)===(daily?dayOffset(month,-1):monthOffset(month,-1)));
    const amount=gap(metric,row),delta=change(row,prior);
    const signal=!row?['missing','Sem lançamento']:amount==null?['missing','Sem meta cadastrada']:amount>0?['gap','Fora da meta']:['ok','Meta atingida'];
    const previous=daily?'dia anterior':'mês anterior';
    const deltaLabel=(daily?month===dayNow():month===monthNow())&&row?(daily?'Dia em andamento.':'Mês em andamento.')+' Comparação após o fechamento.':delta==null?'Sem comparação com o '+previous:(delta>0?'+':'')+format(delta,metric.format,true)+' vs. '+previous;
    const updated=row?.updated_at?new Date(row.updated_at).toLocaleDateString('pt-BR',{timeZone:'America/Fortaleza'}):null;
    return '<article class="sk-metric"><header><h2>'+esc(metric.name)+'</h2><span class="sk-pill sk-'+signal[0]+'">'+signal[1]+'</span></header>'+
      '<div class="sk-real"><small>REALIZADO</small><strong>'+esc(format(row?.actual,metric.format))+'</strong></div>'+
      '<dl><div><dt>Meta</dt><dd>'+esc(format(row?.target,metric.format))+'</dd></div><div><dt>Gap para a meta</dt><dd>'+esc(format(amount,metric.format,true))+'</dd></div></dl>'+
      '<p class="sk-delta">'+esc(deltaLabel)+'</p>'+trend(metric,rows,month,frequency)+(updated?'<small class="sk-date">Lançamento atualizado em '+esc(updated)+'</small>':'')+'</article>';
  }
  const option=(v,label,selected)=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(label)+'</option>';
  function create({context,hasPermission,loadZip}){
    let root=null, view='', month='', profile='', metric='', data=null, seq=0, busy=null, notice='', batch=null, frequency='MONTH', day='';
    const daily=()=>frequency==='DAY';
    const period=()=>daily()?day:month+'-01';
    const selected=()=>daily()?day:month;
    const label=()=>daily()?'diário':'mensal';
    const manage=()=>view==='sales-kpi-manage';
    const identity=()=>{const c=context();return (c.user?.id||'')+'|'+c.unit+'|'+view;};
    const message=(s,type='status')=>{const box=root?.querySelector('[data-sk-status]');if(box){box.textContent=s;box.dataset.kind=type;}};
    const guard=()=>!!context().user?.id&&!!context().unit&&hasPermission(manage()?MANAGE:OWN);
    const setDisabled=state=>root?.querySelectorAll('button,input,select').forEach(control=>{control.disabled=state;});
    function resultFields(){
      const form=root?.querySelector('[data-sk-form=SAVE_RESULT]');if(!form)return;
      const row=data.results.find(r=>r.metric_id===metric&&r.period===period());
      const def=data.metrics.find(m=>m.id===metric);
      const set=(key,v)=>{const field=form.querySelector('[name='+key+']');if(field)field.value=v??'';};
      set('target',row?.target);set('actual',row?.actual);
      form.querySelector('[data-sk-result-help]').textContent=def?.format==='PERCENT'?'Digite 85,5 para 85,5%.':def?.format==='BRL'?'Digite o valor em reais, sem o símbolo R$.':'Digite o valor numérico.';
      form.querySelector('[type=submit]').textContent=row?'Salvar correção':'Salvar lançamento';
    }
    const blank=(title,detail)=>'<div class="sk-empty"><strong>'+esc(title)+'</strong><p>'+esc(detail)+'</p></div>';
    function management(){
      const chosen=data.accounts.find(a=>a.id===profile&&a.linked);
      const candidates=data.accounts.filter(a=>!a.linked);
      return '<div class="sk-admin"><details class="sk-setup" '+(!data.accounts.some(a=>a.linked)?'open':'')+'><summary>Vincular um RN</summary>'+
        '<p>Use um login ativo da unidade com a permissão “Meus indicadores”. Se ainda não existir, crie o login em Admin → Usuários.</p>'+
        (candidates.length?'<form data-sk-form="LINK"><label>Login do RN<select name="profile_id" required>'+option('','Selecione o login','')+candidates.map(a=>option(a.id,a.name+' ('+a.username+')')).join('')+'</select></label><button class="btn primary">Vincular RN</button></form>':'<p>Nenhum login novo disponível na unidade.</p>')+'</details>'+
        '<details class="sk-setup" '+(!data.metrics.length?'open':'')+'><summary>Cadastrar indicador</summary><form data-sk-form="CREATE_METRIC">'+
        '<label>Nome<input name="name" maxlength="100" required placeholder="Ex.: Volume vendido"></label>'+
        '<label>Formato<select name="format"><option value="NUMBER">Número</option><option value="PERCENT">Percentual</option><option value="BRL">Reais (R$)</option></select></label>'+
        '<label>Como atingir a meta<select name="direction"><option value="HIGHER">Quanto maior, melhor</option><option value="LOWER">Quanto menor, melhor</option></select></label>'+
        '<button class="btn primary">Cadastrar indicador</button></form></details></div>'+
        (data.metrics.length&&data.accounts.some(a=>a.linked)?bulkSection():'')+
        (chosen&&data.metrics.length?'<section class="sk-setup"><h2>Lançar resultado de '+esc(chosen.name)+' ('+label()+')</h2><form data-sk-form="SAVE_RESULT">'+
          '<label>Indicador<select name="metric_id">'+data.metrics.map(m=>option(m.id,m.name,metric)).join('')+'</select></label>'+
          '<label>Meta (opcional)<input name="target" maxlength="24" inputmode="decimal"></label><label>Realizado<input name="actual" required maxlength="24" inputmode="decimal"></label>'+
          '<p data-sk-result-help></p><button class="btn primary" type="submit">Salvar lançamento</button></form></section>':'');
    }
    function bulkSection(){
      return '<details class="sk-setup sk-bulk"><summary>Importar resultados em lote</summary>'+
        '<p>Baixe o modelo '+label()+' da unidade atual. Use uma linha por RN e '+(daily()?'dia (Data completa: DD/MM/AAAA)':'mês (Data: MM/AAAA)')+', com uma coluna por indicador. O lote atualiza só o realizado.</p>'+
        '<div class="sk-bulk-controls"><button type="button" class="btn secondary" data-sk-model>Baixar modelo Excel</button>'+
        '<label>Arquivo Excel ou CSV<input type="file" data-sk-file accept=".xlsx,.csv"></label>'+
        '<button type="button" class="btn primary" data-sk-check>Conferir arquivo</button></div>'+
        '<div data-sk-batch aria-live="polite"></div></details>';
    }
    const batchBox=()=>root?.querySelector('[data-sk-batch]');
    function batchMessage(s,kind='status'){
      const box=batchBox();if(box){box.textContent=s;box.dataset.kind=kind;}
    }
    function showPreview(items,result){
      const box=batchBox();if(!box)return;
      const importer=globalThis.DISB_SALES_KPI_IMPORT;
      const preview=new Map(result.rows.map(row=>[importer.rowKey(row),row]));
      const paired=items.map(item=>({...item,current:preview.get(importer.rowKey(item.entry))}));
      if(paired.some(r=>!r.current))throw Error('A prévia ficou incompleta. Confira a planilha novamente.');
      batch=paired;
      const summary=result.new+' novos · '+result.changed+' correções · '+result.unchanged+' sem alteração';
      box.dataset.kind='status';
      box.innerHTML='<strong>'+esc(context().unit)+'</strong> · '+esc(label())+' · '+esc(summary)+
        '<p>Células em branco não alteram resultados. Um lançamento novo sem meta ficará como “Sem meta cadastrada”.</p>'+
        '<div class="sk-trend-wrap sk-batch-list" tabindex="0" aria-label="Prévia dos resultados">'+
        '<table><thead><tr><th>RN</th><th>'+(daily()?'Dia':'Mês')+'</th><th>Indicador</th><th>Anterior</th><th>Novo</th><th>Meta atual</th><th>Situação</th></tr></thead><tbody>'+
        paired.map(({entry,person,metric,current})=>'<tr><th>'+esc(person.name)+'</th><td>'+esc(daily()?dayLabel(entry.period):entry.period.slice(5,7)+'/'+entry.period.slice(0,4))+'</td><td>'+esc(metric.name)+'</td><td>'+esc(format(current.before,metric.format))+'</td><td>'+esc(format(entry.actual,metric.format))+'</td><td>'+esc(format(current.target,metric.format))+'</td><td>'+esc({new:'Novo',change:'Correção',same:'Sem alteração'}[current.action])+'</td></tr>').join('')+
        '</tbody></table></div>'+((result.new+result.changed)>0?'<button type="button" class="btn primary" data-sk-apply>Confirmar importação</button>':'');
    }
    async function bulk(op){
      if(!data||!manage()||!guard()||busy)return;
      const importer=globalThis.DISB_SALES_KPI_IMPORT;
      const id=identity(),token=++seq,c=context(),file=root.querySelector('[data-sk-file]')?.files?.[0], snapshot={unit:c.unit,accounts:data.accounts,metrics:data.metrics,period:selected(),frequency};
      const current=()=>token===seq&&id===identity()&&guard();
      if(!importer){batchMessage('O recurso de planilhas não carregou. Atualize a página.','error');return;}
      if(op==='apply'&&!batch)return;
      busy=token;setDisabled(true);
      try{
        if(op==='model'){
          batchMessage('Preparando modelo…');await loadZip();if(!current())return;
          const bytes=importer.template(snapshot),url=URL.createObjectURL(new Blob([bytes],{type:importer.MIME}));
          const a=document.createElement('a');a.href=url;a.download='Modelo de indicadores '+label()+' - '+c.unit+'.xlsx';
          document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
          if(batch){
            const prev=batch; const rows=prev.map(r=>r.current);showPreview(prev,{rows,
              new:rows.filter(r=>r.action==='new').length,changed:rows.filter(r=>r.action==='change').length,unchanged:rows.filter(r=>r.action==='same').length});
          }else batchMessage('Modelo preparado.');
          return;
        }
        if(op==='check'){
          batch=null;
          if(!file){batchMessage('Escolha um arquivo Excel ou CSV.','error');return;}
          batchMessage('Conferindo arquivo…');
          if(/\.xlsx$/i.test(file.name))await loadZip();
          const parsed=importer.prepare(await importer.readFile(file),snapshot);
          if(!current())return;
          if(parsed.problems.length){
            const box=batchBox();box.dataset.kind='error';box.innerHTML='<p>Nada foi importado. Corrija '+parsed.problems.length+' pendência(s):</p><ul class="sk-batch-list">'+
              parsed.problems.slice(0,100).map(p=>'<li>'+esc(p)+'</li>').join('')+'</ul>'+
              (parsed.problems.length>100?'<p>Mostrando as primeiras 100 pendências.</p>':'');
            return;
          }
          const {data:result,error}=await c.client.rpc('sales_kpi_import_actuals',{p_unit:c.unit,p_rows:parsed.items.map(i=>i.entry),p_apply:false,p_frequency:frequency});
          if(!current())return;
          if(error){batchMessage(statusText(error),'error');return;}
          showPreview(parsed.items,result);
        }else if(op==='apply'){
          const payload=batch.map(r=>({...r.entry,revision:r.current.revision}));
          batch=null;batchMessage('Salvando lote…');
          const {data:result,error}=await c.client.rpc('sales_kpi_import_actuals',{p_unit:c.unit,p_rows:payload,p_apply:true,p_frequency:frequency});
          if(!current())return;
          if(error){batchMessage(statusText(error)+' Confira o arquivo novamente antes de tentar.','error');return;}
          notice='Lote concluído em '+c.unit+': '+result.new+' novos, '+result.changed+' corrigidos e '+result.unchanged+' sem alteração.';
          await load();
        }
      }catch(e){if(current())batchMessage(e?.message||'Não foi possível processar o arquivo.','error');}
      finally{if(busy===token&&id===identity()){busy=null;setDisabled(false);}}
    }
    function render(){
      if(!root)return;
      const rows=data?.results||[];
      if(data&&!data.metrics.some(m=>m.id===metric))metric=data.metrics[0]?.id||'';
      const cards=data?.linked?(manage()?data.metrics.filter(m=>rows.some(r=>r.metric_id===m.id)):data.metrics):[];
      root.innerHTML='<p class="sk-scope">'+esc(context().unit)+'</p>'+
        '<div class="sk-segments" aria-label="Visualização">'+
        '<button type="button" class="btn secondary" data-sk-frequency="MONTH" aria-pressed="'+(!daily())+'">Mensal</button>'+
        '<button type="button" class="btn secondary" data-sk-frequency="DAY" aria-pressed="'+daily()+'">Diário</button></div>'+
        '<div class="sk-filters"><label>'+(daily()?'Data <input data-sk-day type="date" value="'+day+'" min="2020-01-01" max="2100-12-31"':'Competência <input data-sk-month type="month" value="'+month+'" min="2020-01" max="2100-12"')+' required></label>'+
        (manage()&&data?'<label>RN vinculado<select data-sk-person>'+option('','Selecione um RN',profile)+data.accounts.filter(a=>a.linked).map(a=>option(a.id,a.name+' ('+a.username+')',profile)).join('')+'</select></label>':'')+
        '<button class="btn secondary" type="button" data-sk-refresh>Atualizar</button></div>'+
        '<p data-sk-status role="status" aria-live="polite"></p>'+
        (data&&manage()?management():'')+
        (cards.length?'<div class="sk-section-title"><h2>'+(daily()?'Resultado do dia':'Resultado do mês')+'</h2><span>'+esc(daily()?dayLabel(day):monthLabel(month))+'</span></div><div class="sk-results">'+cards.map(m=>card(m,rows,selected(),frequency)).join('')+'</div>':
          data?(manage()&&!profile?blank('Selecione um RN','Vincule um login se ele ainda não estiver na lista.'):!data.linked?blank('Painel ainda não vinculado','Peça à gestão para vincular o seu login nesta unidade.'):blank('Sem lançamentos no período','Os resultados aparecem aqui depois que a gestão os registrar.')):'');
      resultFields();
    }
    async function load(){
      const op=++seq,id=identity();data=null;batch=null;render();
      if(!guard()){message('Seu login não tem acesso ao painel nesta unidade.','error');return;}
      message('Carregando indicadores…');
      const args={p_unit:context().unit,p_period:period(),p_profile:manage()?(profile||null):null,p_manage:manage(),p_frequency:frequency};
      try{
        const {data:loaded,error}=await context().client.rpc('sales_kpi_state',args);if(error)throw error;
        if(op!==seq||id!==identity()||!guard())return;
        data=loaded;render();message(notice);notice='';
      }catch(e){if(op===seq&&id===identity())message(statusText(e),'error');}
    }
    async function submit(event){
      const form=event.target.closest('[data-sk-form]');
      if(!form)return;
      event.preventDefault();
      if(busy||!manage()||!data||!guard()||!form.reportValidity())return;
      const action=form.dataset.skForm;
      const payload=Object.fromEntries(new FormData(form));
      try{
        if(action==='SAVE_RESULT'){
          const row=data.results.find(r=>r.metric_id===metric&&r.period===period());
          const def=data.metrics.find(m=>m.id===metric);
          const places=def?.format==='NUMBER'?4:2;
          payload.target=payload.target.trim()?cleanNumber(payload.target,places):null;payload.actual=cleanNumber(payload.actual,places);
          Object.assign(payload,{profile_id:profile,period:period(),frequency,revision:row?.revision??0,metric_id:metric});
        }else if(action==='CREATE_METRIC'){payload.name=payload.name.trim();if(!payload.name)throw Error('KPI_INVALID');}
      }catch(e){message(statusText(e),'error');return;}
      const id=identity(),op=++seq;busy=op;setDisabled(true);message('Salvando…');
      try{
        const {error}=await context().client.rpc('sales_kpi_command',{p_unit:context().unit,p_action:action,p_data:payload});
        if(error)throw error;
        if(op!==seq||id!==identity())return;
        if(action==='LINK')profile=payload.profile_id;
        notice={LINK:'RN vinculado nesta unidade.',CREATE_METRIC:'Indicador cadastrado.',SAVE_RESULT:'Resultado salvo.'}[action];
        await load();
      }catch(e){if(op===seq&&id===identity())message(statusText(e),'error');}
      finally{if(busy===op&&id===identity()){busy=null;setDisabled(false);}}
    }
    function bind(el){
      el.onsubmit=submit;
      el.onclick=e=>{
        if(busy)return;
        const mode=e.target.closest('[data-sk-frequency]')?.dataset.skFrequency;
        if(mode&&mode!==frequency){frequency=mode;void load();return;}
        if(e.target.closest('[data-sk-refresh]'))void load();
        if(e.target.closest('[data-sk-model]'))void bulk('model');
        if(e.target.closest('[data-sk-check]'))void bulk('check');
        if(e.target.closest('[data-sk-apply]'))void bulk('apply');
      };
      el.onchange=e=>{
        if(busy)return;
        if(e.target.matches('[data-sk-file]')){batch=null;batchMessage('Confira o arquivo antes de importar.');}
        if(e.target.matches('[data-sk-day]')){
          if(!validDay(e.target.value)){e.target.value=day;message('Informe uma data válida.','error');return;}
          day=e.target.value;void load();
        }
        if(e.target.matches('[data-sk-month]')){
          if(!validMonth(e.target.value)){e.target.value=month;message('Informe uma competência válida.','error');return;}
          month=e.target.value;void load();
        }
        if(e.target.matches('[data-sk-person]')){profile=e.target.value;void load();}
        if(e.target.matches('[name=metric_id]')){metric=e.target.value;resultFields();}
      };
    }
    function stop(){
      seq++;busy=null;notice='';data=null;batch=null;profile='';metric='';view='';
      if(root){root.onsubmit=root.onchange=root.onclick=null;root.replaceChildren();}
      root=null;
    }
    async function enter(name){
      stop();view=name;month=monthNow();day=dayNow();frequency='MONTH';
      root=document.getElementById('view-'+name)?.querySelector('[data-sk-root]');
      if(root){bind(root);await load();}
    }
    return {enter,stop,canLeave:()=>!busy};
  }
  globalThis.DISB_SALES_KPI={OWN,MANAGE,create,gap,change,cleanNumber,monthOffset,card};
})();
