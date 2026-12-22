/* SPO: estado volátil, escopo por login/unidade, sem cache local. */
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
  const gap=(metric,row)=>row?.actual==null||row.target==null?null:Math.max(0,Math.round((metric.direction==='LOWER'?Number(row.actual)-Number(row.target):Number(row.target)-Number(row.actual))*10000)/10000);
  const change=(row,prior)=>row?.actual!=null&&prior?.actual!=null?Math.round((Number(row.actual)-Number(prior.actual))*10000)/10000:null;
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
    if(/KPI_METRIC_HAS_SOURCE/.test(m))return 'Este indicador está ligado ao upload de Aderência. Troque o indicador de destino antes de arquivar.';
    if(/KPI_INVALID_METRIC/.test(m))return 'Indicador não disponível nesta unidade. Atualize o painel.';
    if(/KPI_INVALID_BATCH/.test(m))return 'Confira os indicadores e as competências no arquivo.';
    if(/KPI_INVALID|23514|23502|22P02|22003/.test(m))return 'Confira a competência e os valores informados.';
    if(e?.code==='PGRST202'||/sales_kpi_(state|command|import_actuals)/i.test(m))return 'O painel ainda não está disponível no servidor.';
    return 'Não foi possível concluir. Confira a conexão e tente novamente.';
  };
  function trend(metric,rows,month,frequency='MONTH',expanded=false){
    const daily=frequency==='DAY';
    const months=Array.from({length:daily?7:6},(_,i)=>daily?dayOffset(month,i-6):monthOffset(month,i-5));
    const byMonth=new Map(rows.map(r=>[daily?r.period:r.period.slice(0,7),r]));
    const values=months.map(m=>byMonth.get(m)); const populated=values.filter(Boolean);
    const coords=populated.flatMap(r=>[r.actual,r.target].filter(v=>v!=null).map(Number));
    const min=Math.min(...coords), max=Math.max(...coords);
    const y=v=>min===max?30:53-46*((Number(v)-min)/(max-min)); const x=i=>15+i*(daily?250/6:50);
    const points=(key)=>values.map((r,i)=>r?.[key]!=null?[x(i),y(r[key])]:null);
    const series=(key,cls)=>points(key).map((p,i,a)=>!p?'':(a[i-1]?'<line x1="'+a[i-1][0]+'" y1="'+a[i-1][1]+'" x2="'+p[0]+'" y2="'+p[1]+'"/>':'')+'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="2.7"/>').join('');
    const plot=(expanded?populated.length>1:populated.length>0)?'<div class="sk-trend-chart"><svg class="sk-graph" viewBox="0 0 280 60" aria-hidden="true"><g class="sk-target">'+series('target')+'</g><g class="sk-actual">'+series('actual')+'</g></svg><p class="sk-key"><span>Realizado</span><span>Meta</span></p></div>':'';
    return '<details class="sk-history"'+(expanded?' open':'')+'><summary>'+ (daily?'Evolução em 7 dias':'Evolução em 6 meses')+'</summary><div class="sk-trend-body'+(plot?' sk-has-plot':'')+'">'+plot+
      '<div class="sk-trend-wrap"><table><thead><tr><th scope="col">'+(daily?'Dia':'Mês')+'</th><th scope="col">Realizado</th><th scope="col">Meta</th></tr></thead><tbody>'+
      values.map((r,i)=>'<tr><th scope="row">'+esc(daily?dayLabel(months[i]):monthLabel(months[i],true)+'/'+months[i].slice(0,4))+'</th><td>'+esc(format(r?.actual,metric.format))+'</td><td>'+esc(format(r?.target,metric.format))+'</td></tr>').join('')+'</tbody></table></div></div></details>';
  }
  const icon=(d)=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>';
  const chartIcon=icon('M3 17l6-6 4 4 7-8m-5 0h5v5');
  const arrowIcon=icon('M9 6l6 6-6 6');
  const rowFor=(rows,metric,selected,daily)=>rows.find(r=>r.metric_id===metric.id&&(daily?r.period:r.period.slice(0,7))===selected);
  const metricStatus=(metric,row)=>{
    const amount=gap(metric,row);
    return row?.actual==null?['missing','Sem lançamento']:amount==null?['missing','Sem meta cadastrada']:amount>0?['gap','Fora da meta']:['ok','Meta atingida'];
  };
  const badge=(signal)=>'<span class="sk-pill sk-'+signal[0]+'">'+signal[1]+'</span>';
  function overview(metrics,rows,selected,daily){
    const entries=metrics.map(m=>({m,r:rowFor(rows,m,selected,daily)})).map(v=>({...v,status:metricStatus(v.m,v.r)}));
    const totals=[['ok','Na meta'],['gap','Fora da meta'],['missing','Sem meta ou resultado']].map(([key,label])=>({key,label,n:entries.filter(e=>e.status[0]===key).length}));
    return '<section class="sk-overview sk-surface" aria-labelledby="sk-overview-title"><h2 id="sk-overview-title">Situação dos indicadores</h2>'+
      '<div class="sk-status-strip" aria-hidden="true">'+totals.filter(o=>o.n).map(o=>'<span class="sk-segment-'+o.key+'" style="flex-grow:'+o.n+'"></span>').join('')+'</div>'+
      '<ul class="sk-overview-legend">'+totals.map(o=>'<li><i class="sk-segment-'+o.key+'" aria-hidden="true"></i><strong>'+o.n+'</strong> '+o.label+'</li>').join('')+'</ul></section>'+
      '<section class="sk-overview sk-surface" aria-labelledby="sk-indicators-title"><h2 id="sk-indicators-title">Indicadores</h2><ul class="sk-index">'+entries.map(({m,r,status})=>
        '<li><button type="button" data-sk-open="'+esc(m.id)+'"><span class="sk-index-label">'+chartIcon+'<strong>'+esc(m.name)+'</strong></span>'+
        '<span class="sk-index-value">'+esc(format(r?.actual,m.format))+'</span>'+badge(status)+arrowIcon+'</button></li>').join('')+'</ul></section>';
  }
  function dailyRows(results,defaults,day){
    const byDay=new Map(results.map(r=>[r.metric_id+'|'+r.period,r]));
    const byMonth=new Map();
    for(const t of defaults||[])if(t.target!=null){
      if(!byMonth.has(t.month))byMonth.set(t.month,[]);
      byMonth.get(t.month).push(t);
    }
    for(let offset=-6;offset<=0;offset++){
      const period=dayOffset(day,offset);
      for(const t of byMonth.get(period.slice(0,7)+'-01')||[]){
        const key=t.metric_id+'|'+period,r=byDay.get(key);
        if(r?.target==null)byDay.set(key,{...r,metric_id:t.metric_id,period,target:t.target,defaultTarget:true});
      }
    }
    return [...byDay.values()];
  }
  function card(metric,all,month,frequency='MONTH',focused=false){
    const daily=frequency==='DAY';
    const rows=all.filter(r=>r.metric_id===metric.id);
    const period=r=>daily?r.period:r.period.slice(0,7);
    const row=rows.find(r=>period(r)===month),prior=rows.find(r=>period(r)===(daily?dayOffset(month,-1):monthOffset(month,-1)));
    const amount=gap(metric,row),delta=change(row,prior);
    const signal=metricStatus(metric,row);
    const previous=daily?'dia anterior':'mês anterior';
    const deltaLabel=(daily?month===dayNow():month===monthNow())&&row?.actual!=null?(daily?'Dia em andamento.':'Mês em andamento.')+' Comparação após o fechamento.':delta==null?'Sem comparação com o '+previous:(delta>0?'+':'')+format(delta,metric.format,true)+' vs. '+previous;
    const updated=row?.updated_at?new Date(row.updated_at).toLocaleDateString('pt-BR',{timeZone:'America/Fortaleza'}):null;
    const pct=row?.actual!=null&&row?.target!=null&&Number(row.target)>0&&Number(row.actual)>=0&&metric.direction==='HIGHER'?Number(row.actual)/Number(row.target)*100:null;
    const bar=focused&&pct!=null?'<div class="sk-progress"><div><span>Percentual da meta</span><strong>'+esc(format(pct,'PERCENT'))+'</strong></div>'+
      '<div class="sk-meter" aria-hidden="true"><i class="sk-segment-'+signal[0]+'" style="width:'+Math.min(100,pct)+'%"></i></div></div>':'';
    return '<article class="sk-metric'+(focused?' sk-detail':'')+'"><header><h2>'+(focused?'Desempenho no período':esc(metric.name))+'</h2>'+badge(signal)+'</header>'+
      '<div class="sk-detail-values"><div class="sk-real"><small>REALIZADO</small><strong>'+esc(format(row?.actual,metric.format))+'</strong></div>'+
      '<dl><div><dt>Meta</dt><dd>'+esc(format(row?.target,metric.format))+'</dd></div><div><dt>Gap para a meta</dt><dd>'+esc(format(amount,metric.format,true))+'</dd></div></dl></div>'+
      bar+'<p class="sk-delta">'+esc(deltaLabel)+'</p>'+trend(metric,rows,month,frequency,focused)+(updated?'<small class="sk-date">Lançamento atualizado em '+esc(updated)+'</small>':'')+'</article>';
  }
  const option=(v,label,selected)=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(label)+'</option>';
  function create({context,hasPermission,loadZip,openIndicator}){
    let customer=false, root=null, view='', month='', profile='', metric='', data=null, seq=0, busy=null, notice='', batch=null, frequency='MONTH', day='', focused='', catalog=[], menuType='', menuKey='', menuSeq=0, menuPending=false;
    const daily=()=>frequency==='DAY';
    const period=()=>daily()?day:month+'-01';
    const selected=()=>daily()?day:month;
    const label=()=>daily()?'diário':'mensal';
    const dailyMonth=()=>day.slice(0,7)+'-01';
    const goalFor=id=>data?.daily_targets?.find(t=>t.metric_id===id&&t.month===dailyMonth());
    const manage=()=>view==='sales-kpi-manage';
    const identity=()=>{const c=context();return (c.user?.id||'')+'|'+c.unit+'|'+view;};
    const message=(s,type='status')=>{const box=root?.querySelector('[data-sk-status]');if(box){box.textContent=s;box.dataset.kind=type;}};
    const guard=()=>!!context().user?.id&&!!context().unit&&hasPermission(manage()?MANAGE:OWN);
    const setDisabled=state=>root?.querySelectorAll('button,input,select').forEach(control=>{control.disabled=state;});
    const scopeKey=()=>{const c=context();return (c.user?.id||'')+'|'+c.unit;};
    const nav=()=>document.querySelector('[data-sk-nav]');
    const title=()=>document.querySelector('#view-sales-kpi-own [data-sk-title]');
    const navView=()=>manage()||menuType==='MANAGE'?'sales-kpi-manage':'sales-kpi-own';
    function drawNav(){
      const el=nav();if(!el)return;
      const selectedId=focused;
      const canRead=menuType&&hasPermission(menuType==='MANAGE'?MANAGE:OWN);
      const entries=canRead&&menuKey===scopeKey()?catalog:[];
      const html=entries.map(m=>'<button type="button" class="nav-item sk-nav-item'+(view&&selectedId===m.id?' active':'')+'" data-sk-link="'+esc(m.id)+'"'+
        (view&&selectedId===m.id?' aria-current="page"':'')+'>'+chartIcon+'<b>'+esc(m.name)+'</b></button>').join('');
      if(el._skHtml!==html){el.innerHTML=html;el._skHtml=html;}
      el.onclick=e=>{
        const id=e.target.closest('[data-sk-link]')?.dataset.skLink;
        if(id&&entries.some(m=>m.id===id)&&!busy&&openIndicator&&scopeKey()===menuKey&&hasPermission(navView()==='sales-kpi-manage'?MANAGE:OWN))openIndicator(navView(),id);
      };
      const general=el.parentElement?.querySelector('[data-view=sales-kpi-own]');
      if(general){
        const active=view==='sales-kpi-own'&&!focused;
        general.classList.toggle('active',active);
        if(active)general.setAttribute('aria-current','page');else general.removeAttribute('aria-current');
      }
    }
    function clearMenu(){
      menuSeq++;menuKey='';menuType='';catalog=[];menuPending=false;drawNav();
    }
    function syncPermissions(){
      if(menuType&&!hasPermission(menuType==='MANAGE'?MANAGE:OWN))clearMenu();
    }
    function setCatalog(metrics,type){
      menuSeq++;menuKey=scopeKey();menuType=type;catalog=metrics;menuPending=false;drawNav();
    }
    async function loadMenu(){
      const c=context(),key=scopeKey(),type=hasPermission(MANAGE)?'MANAGE':hasPermission(OWN)?'OWN':'';
      if(!c.user?.id||!c.unit||!type){clearMenu();return;}
      if(view){drawNav();return;}
      if(menuPending&&menuKey===key&&menuType===type)return;
      if(menuKey!==key||menuType!==type)clearMenu();
      const op=++menuSeq;menuKey=key;menuType=type;menuPending=true;
      try{
        const {data:response,error}=await c.client.rpc('sales_kpi_state',{p_unit:c.unit,p_period:monthNow()+'-01',p_profile:null,p_manage:type==='MANAGE',p_frequency:'MONTH'});
        if(op!==menuSeq||key!==scopeKey()||!hasPermission(type==='MANAGE'?MANAGE:OWN))return;
        if(error)throw error;
        setCatalog(response.metrics,type);
      }catch(e){
        if(op===menuSeq&&key===scopeKey()){menuPending=false;if(e?.code==='42501'||/FORBIDDEN/.test(e?.message||''))clearMenu();}
      }
    }
    function selectIndicator(id,{focus=false}={}){
      if(!root||!guard()||busy)return;
      const entries=data?.metrics||(menuKey===scopeKey()?catalog:[]);
      if(id&&!entries.some(m=>m.id===id))return;
      if(manage()){
        if(!id)return;
        metric=id;focused=id;
        const picker=root.querySelector('[data-sk-form=SAVE_RESULT] select');
        if(picker){picker.value=id;resultFields();if(focus)picker.focus();}
        drawNav();
      }else{
        focused=id;customer=false;render();
        if(focus)title()?.focus({preventScroll:true});
      }
    }
    function resultFields(){
      const goalForm=root?.querySelector('[data-sk-form=SET_DAILY_TARGET]');
      const fallback=goalFor(metric);
      if(goalForm){
        goalForm.querySelector('[name=metric_id]').value=metric;
        goalForm.querySelector('[name=target]').value=fallback?.target??'';
        goalForm.querySelector('[data-sk-clear-daily-target]').hidden=fallback?.target==null;
      }
      const form=root?.querySelector('[data-sk-form=SAVE_RESULT]');if(!form)return;
      form.querySelector('[name=metric_id]').value=metric;
      const row=data.results.find(r=>r.metric_id===metric&&r.period===period());
      const def=data.metrics.find(m=>m.id===metric);
      const set=(key,v)=>{const field=form.querySelector('[name='+key+']');if(field)field.value=v??'';};
      set('target',row?.target);set('actual',row?.actual);
      form.querySelector('[name=target]').placeholder=daily()&&fallback?.target!=null?'Padrão: '+format(fallback.target,def?.format):'';
      form.querySelector('[data-sk-result-help]').textContent=def?.format==='PERCENT'?'Digite 85,5 para 85,5%.':def?.format==='BRL'?'Digite o valor em reais, sem o símbolo R$.':'Digite o valor numérico.';
      form.querySelector('[type=submit]').textContent=row?'Salvar correção':'Salvar lançamento';
    }
    const blank=(title,detail)=>'<div class="sk-empty"><strong>'+esc(title)+'</strong><p>'+esc(detail)+'</p></div>';
    function management(){
      const chosen=data.accounts.find(a=>a.id===profile&&a.linked);
      const candidates=data.accounts.filter(a=>!a.linked);
      const linked=data.accounts.filter(a=>a.linked);
      const archived=data.archived_metrics??[];
      return '<div class="sk-admin"><details class="sk-setup" '+(!linked.length?'open':'')+'><summary>RNs do SPO ('+linked.length+')</summary>'+
        '<p>Vincule cada RN uma única vez nesta unidade. Ele verá todos os indicadores ativos do SPO, com acesso apenas aos próprios resultados.</p>'+
        (candidates.length?'<form data-sk-form="LINK"><label>Login do RN<select name="profile_id" required>'+option('','Selecione o login','')+candidates.map(a=>option(a.id,a.name+' ('+a.username+')')).join('')+'</select></label><button class="btn primary">Vincular RN</button></form>':'<p>Nenhum login novo disponível. O login precisa estar ativo na unidade e ter a permissão “Meus indicadores”.</p>')+
        (linked.length?'<form data-sk-form="UNLINK"><label>RN vinculado<select name="profile_id" required>'+option('','Selecione o RN','')+
          linked.map(a=>option(a.id,a.name+' ('+a.username+')')).join('')+'</select></label>'+
          '<button class="btn secondary" type="submit">Desvincular RN</button></form><p>Desvincular remove o acesso ao SPO desta unidade, sem apagar o login ou o histórico.</p>':'')+
        '</details>'+
        '<details class="sk-setup"><summary>Catálogo da unidade</summary><p>Arquivar retira o indicador do SPO e dos novos lançamentos. Metas e resultados ficam guardados.</p>'+
        (data.metrics.length?'<form data-sk-form="ARCHIVE_METRIC"><label>Indicador ativo<select name="metric_id" required>'+option('','Selecione o indicador','')+
          data.metrics.map(m=>option(m.id,m.name)).join('')+'</select></label><button class="btn secondary" type="submit">Arquivar indicador</button></form>':'<p>Nenhum indicador ativo nesta unidade.</p>')+
        (archived.length?'<form data-sk-form="RESTORE_METRIC"><label>Indicador arquivado<select name="metric_id" required>'+option('','Selecione o indicador','')+
          archived.map(m=>option(m.id,m.name)).join('')+'</select></label><button class="btn secondary" type="submit">Reativar indicador</button></form>':'')+
        '</details></div>'+
        (data.metrics.length&&data.accounts.some(a=>a.linked)?bulkSection():'')+
        (chosen&&data.metrics.length&&daily()?'<details class="sk-setup" open><summary>Meta diária padrão do mês</summary>'+
          '<p>Vale para todos os dias de '+esc(monthLabel(day.slice(0,7)))+' para '+esc(chosen.name)+
          '. Metas específicas de um dia têm prioridade. A meta mensal e os resultados não mudam.</p>'+
          '<form data-sk-form="SET_DAILY_TARGET"><label>Indicador<select name="metric_id">'+
          data.metrics.map(m=>option(m.id,m.name,metric)).join('')+'</select></label>'+
          '<label>Meta por dia<input name="target" maxlength="24" inputmode="decimal" required></label>'+
          '<button class="btn primary" type="submit">Salvar para todo o mês</button>'+
          '<button class="btn secondary" type="submit" formnovalidate data-sk-clear-daily-target hidden>Remover meta padrão</button></form></details>':'')+
        (chosen&&data.metrics.length?'<section class="sk-setup"><h2>Lançar resultado de '+esc(chosen.name)+' ('+label()+')</h2><form data-sk-form="SAVE_RESULT">'+
          '<label>Indicador<select name="metric_id">'+data.metrics.map(m=>option(m.id,m.name,metric)).join('')+'</select></label>'+
          '<label>'+(daily()?'Meta específica do dia (opcional)':'Meta (opcional)')+'<input name="target" maxlength="24" inputmode="decimal"></label><label>Realizado<input name="actual" required maxlength="24" inputmode="decimal"></label>'+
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
      const rows=data?(daily()?dailyRows(data.results,data.daily_targets,day):data.results):[];
      const definitions=data?.metrics||(menuKey===scopeKey()&&menuType==='OWN'&&!manage()?catalog:[]);
      if(data&&!data.metrics.some(m=>m.id===metric))metric=data.metrics[0]?.id||'';
      if(data&&focused&&!definitions.some(m=>m.id===focused))focused='';
      const definition=definitions.find(m=>m.id===focused);
      const ownTitle=!manage()?title():null;
      if(ownTitle)ownTitle.textContent=definition?.name||'Visão geral';
      const subtitle=!manage()?document.querySelector('#view-sales-kpi-own [data-sk-subtitle]'):null;
      if(subtitle)subtitle.textContent=definition?'Acompanhe o realizado, a meta e a evolução.':'Resultados, metas e evolução dos seus indicadores.';
      const periodName=daily()?dayLabel(day):monthLabel(month);
      const cards=data?.linked&&manage()?definitions.filter(m=>rows.some(r=>r.metric_id===m.id)):[];
      const ownResult=data&&(!data.linked?blank('SPO ainda não vinculado','Peça à gestão para vincular o seu login nesta unidade.'):
        !definitions.length?blank('Nenhum indicador cadastrado','Os indicadores da unidade aparecerão aqui assim que forem cadastrados.'):
        definition?(globalThis.DISB_SPO_PC?'<div class="sk-segments" role="group" aria-label="Detalhamento"><button type="button" class="btn secondary" data-sk-pc="summary" aria-pressed="'+!customer+'">Visão geral</button><button type="button" class="btn secondary" data-sk-pc="client" aria-pressed="'+customer+'">Por cliente</button></div>':'')+
          (customer?'<div data-sk-pc-own></div>':card(definition,rows,selected(),frequency,true)):overview(definitions,rows,selected(),daily()));
      root.innerHTML='<div class="sk-toolbar'+(manage()?'':' sk-surface')+'"><div class="sk-toolbar-head"><p class="sk-scope">'+esc(context().unit)+'</p>'+
        (!manage()&&definitions.length?'<label class="sk-mobile-selector">Indicador<select data-sk-picker>'+option('','Visão geral',focused)+definitions.map(m=>option(m.id,m.name,focused)).join('')+'</select></label>':'')+'</div>'+
        '<div class="sk-toolbar-fields"><div class="sk-segments" role="group" aria-label="Visualização">'+
        '<button type="button" class="btn secondary" data-sk-frequency="MONTH" aria-pressed="'+(!daily())+'">Mensal</button>'+
        '<button type="button" class="btn secondary" data-sk-frequency="DAY" aria-pressed="'+daily()+'">Diário</button></div>'+
        '<div class="sk-filters"><label>'+(daily()?'Data <input data-sk-day type="date" value="'+day+'" min="2020-01-01" max="2100-12-31"':'Competência <input data-sk-month type="month" value="'+month+'" min="2020-01" max="2100-12"')+' required></label>'+
        (manage()&&data?'<label>RN vinculado<select data-sk-person>'+option('','Selecione um RN',profile)+data.accounts.filter(a=>a.linked).map(a=>option(a.id,a.name+' ('+a.username+')',profile)).join('')+'</select></label>':'')+
        '<button class="btn secondary" type="button" data-sk-refresh>Atualizar</button></div></div></div>'+
        '<p data-sk-status role="status" aria-live="polite"></p>'+
        (manage()?((data?management()+(globalThis.DISB_SPO_PC?'<div data-sk-pc-admin></div>':''):'')+(cards.length?'<div class="sk-section-title"><h2>'+(daily()?'Resultado do dia':'Resultado do mês')+'</h2><span>'+esc(periodName)+'</span></div><div class="sk-results">'+cards.map(m=>card(m,rows,selected(),frequency)).join('')+'</div>':
          data?(profile?blank('Sem lançamentos no período','Os resultados aparecem aqui depois que forem registrados.'):blank('Selecione um RN','Vincule um login se ele ainda não estiver na lista.')):'')):(ownResult||''));
      resultFields();drawNav();
      const pcAdmin=root.querySelector('[data-sk-pc-admin]'), pcOwn=root.querySelector('[data-sk-pc-own]');
      if(pcAdmin&&data)void globalThis.DISB_SPO_PC.admin(pcAdmin,{context,accounts:data.accounts,metrics:data.metrics,loadZip});
      if(pcOwn&&definition)globalThis.DISB_SPO_PC.own(pcOwn,{context,metric:definition.id});
    }
    async function load(){
      const op=++seq,id=identity();data=null;batch=null;render();
      if(!guard()){message('Seu login não tem acesso ao painel nesta unidade.','error');return;}
      message('Carregando indicadores…');
      const args={p_unit:context().unit,p_period:period(),p_profile:manage()?(profile||null):null,p_manage:manage(),p_frequency:frequency};
      try{
        const {data:loaded,error}=await context().client.rpc('sales_kpi_state',args);if(error)throw error;
        if(op!==seq||id!==identity()||!guard())return;
        data=loaded;setCatalog(loaded.metrics,manage()?'MANAGE':'OWN');render();message(notice);notice='';
      }catch(e){if(op===seq&&id===identity()){
        if(e?.code==='42501'||/FORBIDDEN/.test(e?.message||'')){clearMenu();focused='';render();}
        message(statusText(e),'error');
      }}
    }
    async function submit(event){
      const form=event.target.closest('[data-sk-form]');
      if(!form)return;
      event.preventDefault();
      const clearGoal=event.submitter?.hasAttribute('data-sk-clear-daily-target');
      if(busy||!manage()||!data||!guard()||(!clearGoal&&!form.reportValidity()))return;
      const action=form.dataset.skForm;
      const payload=Object.fromEntries(new FormData(form));
      try{
        if(action==='UNLINK'){
          const person=data.accounts.find(a=>a.linked&&a.id===payload.profile_id);
          if(!person)throw Error('KPI_PROFILE_UNAVAILABLE');
          if(!confirm('Desvincular '+person.name+' ('+person.username+') do SPO em '+context().unit+'? As metas e os resultados ficam preservados.'))return;
        }else if(action==='ARCHIVE_METRIC'||action==='RESTORE_METRIC'){
          const archive=action==='ARCHIVE_METRIC';
          const def=(archive?data.metrics:data.archived_metrics??[]).find(m=>m.id===payload.metric_id);
          if(!def)throw Error('KPI_INVALID_METRIC');
          if(!confirm((archive?'Arquivar ':'Reativar ')+def.name+' no SPO de '+context().unit+'? '+(archive?'Metas e resultados serão preservados.':'Ele voltará a aparecer para todos os RNs vinculados.')))return;
        }else if(action==='SET_DAILY_TARGET'){
          const def=data.metrics.find(m=>m.id===payload.metric_id);
          const person=data.accounts.find(a=>a.id===profile&&a.linked);
          if(!daily()||!def||!person)throw Error('KPI_INVALID');
          const previous=goalFor(def.id);
          if(clearGoal&&(!previous||previous.target==null||!confirm('Remover a meta diária padrão de '+def.name+' para '+person.name+' em '+monthLabel(day.slice(0,7))+'?')))return;
          Object.assign(payload,{profile_id:profile,period:dailyMonth(),revision:previous?.revision??0,
            target:clearGoal?null:cleanNumber(payload.target,def.format==='NUMBER'?4:2)});
        }else if(action==='SAVE_RESULT'){
          const row=data.results.find(r=>r.metric_id===metric&&r.period===period());
          const def=data.metrics.find(m=>m.id===metric);
          const places=def?.format==='NUMBER'?4:2;
          payload.target=payload.target.trim()?cleanNumber(payload.target,places):null;payload.actual=cleanNumber(payload.actual,places);
          Object.assign(payload,{profile_id:profile,period:period(),frequency,revision:row?.revision??0,metric_id:metric});
        }
      }catch(e){message(statusText(e),'error');return;}
      const id=identity(),op=++seq;busy=op;setDisabled(true);message('Salvando…');
      try{
        const {error}=await context().client.rpc('sales_kpi_command',{p_unit:context().unit,p_action:action,p_data:payload});
        if(error)throw error;
        if(op!==seq||id!==identity())return;
        if(action==='LINK')profile=payload.profile_id;
        if(action==='UNLINK'&&profile===payload.profile_id)profile='';
        notice={SET_DAILY_TARGET:clearGoal?'Meta diária padrão removida.':'Meta diária padrão salva para todo o mês.',ARCHIVE_METRIC:'Indicador arquivado. O histórico foi preservado.',RESTORE_METRIC:'Indicador reativado.',LINK:'RN vinculado ao SPO de toda a unidade.',UNLINK:'RN desvinculado nesta unidade. O histórico foi preservado.',SAVE_RESULT:'Resultado salvo.'}[action];
        await load();
      }catch(e){if(op===seq&&id===identity())message(statusText(e),'error');}
      finally{if(busy===op&&id===identity()){busy=null;setDisabled(false);}}
    }
    function bind(el){
      el.onsubmit=submit;
      el.onclick=e=>{
        if(busy)return;
        const pc=e.target.closest('[data-sk-pc]')?.dataset.skPc;
        if(pc){customer=pc==='client';render();return;}
        const mode=e.target.closest('[data-sk-frequency]')?.dataset.skFrequency;
        if(mode&&mode!==frequency){frequency=mode;void load();return;}
        const item=e.target.closest('[data-sk-open]');if(item){selectIndicator(item.dataset.skOpen,{focus:true});return;}
        if(e.target.closest('[data-sk-refresh]'))void load();
        if(e.target.closest('[data-sk-model]'))void bulk('model');
        if(e.target.closest('[data-sk-check]'))void bulk('check');
        if(e.target.closest('[data-sk-apply]'))void bulk('apply');
      };
      el.onchange=e=>{
        if(busy)return;
        if(e.target.matches('[data-sk-picker]')){selectIndicator(e.target.value,{focus:true});return;}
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
        if(e.target.matches('[name=metric_id]')){metric=e.target.value;focused=metric;resultFields();drawNav();}
      };
    }
    function stop(keepMenu=false){
      seq++;busy=null;customer=false;notice='';data=null;batch=null;profile='';metric='';focused='';view='';
      if(root){root.onsubmit=root.onchange=root.onclick=null;root.replaceChildren();}
      root=null;
      if(!keepMenu)clearMenu();else drawNav();
      const ownTitle=title();if(ownTitle)ownTitle.textContent='Visão geral';
    }
    async function enter(name,id=''){
      stop(true);menuSeq++;menuPending=false;view=name;month=monthNow();day=dayNow();frequency='MONTH';
      focused=id;if(manage())metric=id;
      root=document.getElementById('view-'+name)?.querySelector('[data-sk-root]');
      if(root){bind(root);await load();if(id&&!manage()&&view===name&&focused===id)title()?.focus({preventScroll:true});}
    }
    return {enter,stop,loadMenu,syncPermissions,selectIndicator,canLeave:()=>!busy};
  }
  globalThis.DISB_SALES_KPI={OWN,MANAGE,create,gap,change,cleanNumber,monthOffset,card,dailyRows};
})();
