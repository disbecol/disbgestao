(() => {
 const labels={ttc:'Foto do TTC de cerveja no menu ou cardápio',faixa:'Foto da faixa externa precificada',cardapio:'Foto do cardápio físico'};
 const states={op:'Execução não validada',ok:'Aderido e executado',missing:'Sem avaliação completa',not_adhered:'Ainda não aderido',without_task:'Aderido, sem tarefa em aberto no arquivo'};
 const make=(tag,s)=>{const el=document.createElement(tag);if(s!=null)el.textContent=s;return el;};
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const datestr=d=>d?d.split('-').reverse().join('/'):'não recebido';
 const now=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Fortaleza',dateStyle:'short'}).format(new Date());
 const error=e=>{
   const s=e?.message||'';
   if(/FORBIDDEN|42501/.test(s))return 'Seu login não tem acesso a esta operação.';
   if(/PC_CONFLICT/.test(s))return 'Já houve uma atualização nessa data. Confira o arquivo de novo.';
   if(/PC_NO_METRIC/.test(s))return 'Primeiro selecione o indicador de Aderência.';
   if(/PC_INVALID/.test(s))return 'Confira o relatório, a data, a unidade e os vínculos.';
   if(/PGRST|function|fetch|network/i.test(s))return 'Não foi possível consultar o servidor.';
   return s||'Não foi possível concluir.';
 };
 async function rpc(client,name,args){const r=await client.rpc(name,args);if(r.error)throw r.error;return r.data;}
 async function admin(el,{context,accounts,metrics,loadZip}){
  const c=context(), unit=c.unit, user=c.user?.id;
  const current=()=>el.isConnected&&context().unit===unit&&context().user?.id===user;
  const cmd=(p_op,p_data={})=>rpc(c.client,'sales_spo_pc_manage',{p_unit:unit,p_op,p_data});
  const options=(arr,fn)=>arr.map(x=>'<option value="'+esc(x.id)+'">'+esc(fn(x))+'</option>').join('');
  el.innerHTML='<details class="sk-setup sk-pc"><summary>Dados por cliente · Aderência</summary>'+
   '<p>Envie as exportações originais em CSV ou Excel. Cada envio é conferido para <strong>'+esc(unit)+'</strong>; o placar do SPO não é alterado.</p>'+
   '<div data-pc-config></div><div data-pc-sources></div>'+
   '<form data-pc-upload><label>Relatório<select name="pc_kind"><option value="tasks">BEES Force · tarefas</option><option value="detail">BI por PDV · Coleta TTC e Execução</option></select></label>'+
   '<label><span data-pc-date-label>Data Visita</span><input type="date" name="pc_date" required value="'+now()+'"></label>'+
   '<label>Arquivo original<input name="pc_file" type="file" accept=".csv,.xlsx" required></label>'+
   '<button class="btn primary" type="submit">Conferir arquivo</button></form>'+
   '<div data-pc-preview></div><p role="status" aria-live="polite" data-pc-status></p></details>';
  const $=x=>el.querySelector(x);
  const inform=s=>{$('[data-pc-status]').textContent=s;};
  let config=null, pending=null, busy=false;
  async function sync(){
   config=await cmd('CONFIG');if(!current())return;
   const linked=accounts.filter(a=>a.linked);
   $('[data-pc-config]').innerHTML='<form data-pc-metric><label>Indicador que receberá o detalhe<select name="pc_metric" required><option value="">Selecione Aderência</option>'+options(metrics,m=>m.name)+'</select></label><button class="btn secondary">Salvar indicador</button></form>'+
   '<form data-pc-sector><label>Setor do relatório<input name="pc_sector" inputmode="numeric" pattern="[0-9]{1,10}" required placeholder="Ex.: 130"></label>'+
   '<label>RN vinculado<select name="pc_person"><option value="">Remover vínculo deste setor</option>'+options(linked,a=>a.name+' ('+a.username+')')+'</select></label>'+
   '<button class="btn secondary">Salvar setor</button></form>'+
   '<p>'+ (config.sectors.length?config.sectors.map(x=>esc(x.sector)+' → '+esc(linked.find(p=>p.id===x.profile_id)?.username||'RN sem acesso')).join(' · '):'Nenhum setor vinculado a RN. O sistema não atribui clientes por nome.')+'</p>';
   $('[name=pc_metric]').value=config.metric_id||'';
   $('[data-pc-sources]').textContent=config.sources.map(s=>(s.kind==='tasks'?'Último BEES Force':'Última posição por PDV')+': '+datestr(s.source_date)+' ('+s.count+' registros preparados)').join(' · ')||'Ainda não há relatórios publicados.';
  }
  const preview=$('[data-pc-preview]');
  const clear=()=>{pending=null;preview.replaceChildren();};
  const locked=(x)=>{busy=x;el.querySelectorAll('input,select,button').forEach(n=>n.disabled=x);};
  el.addEventListener('change',e=>{if(e.target.closest('[data-pc-upload]')){clear();$('[data-pc-date-label]').textContent=$('[name=pc_kind]').value==='tasks'?'Data Visita':'Data da posição do BI';}});
  el.addEventListener('submit',async e=>{
   const f=e.target;if(!el.contains(f))return;e.preventDefault();
   if(!current()||busy)return;
   const d=new FormData(f);
   locked(true);
   try{
    if(f.matches('[data-pc-metric]')){
      if(config.metric_id&&config.metric_id!==d.get('pc_metric')&&!confirm('Trocar o indicador que recebe os dados por cliente nesta unidade?'))return;
      await cmd('METRIC',{metric_id:d.get('pc_metric')});clear();await sync();inform('Indicador salvo.');
    }else if(f.matches('[data-pc-sector]')){
      const sector=String(d.get('pc_sector')).replace(/^0+(?=\d)/,'');
      const person=d.get('pc_person')||null;
      const rn=accounts.find(a=>a.id===person);
      if(!confirm(person?'Liberar os PDVs do setor '+sector+' para '+rn?.name+' ('+rn?.username+') em '+unit+'?':'Retirar o acesso por cliente do setor '+sector+' em '+unit+'?'))return;
      await cmd('SECTOR',{sector,profile_id:person});clear();await sync();inform('Vínculo do setor atualizado.');
    }else if(f.matches('[data-pc-upload]')){
      clear();
      if(!config?.metric_id)throw Error('PC_NO_METRIC');
      inform('Lendo e conferindo o relatório…');
      const kind=d.get('pc_kind'),date=d.get('pc_date'),file=d.get('pc_file');
      const parser=globalThis.DISB_SPO_PC_IMPORT;
      const parsed=parser.prepare(await parser.read(file,loadZip),kind,unit,date);
      if(!current())return;
      const p={kind,date,rows:parsed.rows,coverage:parsed.coverage};
      const checked=await cmd('PREVIEW',p);if(!current())return;
      pending={...p,revision:checked.revision};
      preview.innerHTML='<div class="sk-pc-review"><strong>'+esc(unit)+' · '+datestr(date)+'</strong>'+
        '<p>'+checked.coverage+' linhas de origem · '+checked.rows+' registros preparados · '+(checked.rows-checked.mapped)+' sem RN vinculado.</p>'+
        (checked.previous!=null?'<p>Já existem '+checked.previous+' registros nesta data. A confirmação substitui somente este relatório, nesta unidade e data.</p>':'')+
        (checked.rows===0?'<p>O arquivo tem dados para a data, mas não trouxe tarefas abertas dos tipos de TTC previstos.</p>':'')+
        '<form data-pc-publish><label class="sk-pc-check"><input name="pc_full" type="checkbox" required> Confirmo que é o relatório completo desta unidade e data.</label>'+
        '<button class="btn primary">Liberar para os RNs</button></form></div>';
      inform('Confira a data e a cobertura antes de liberar.');
    }else if(f.matches('[data-pc-publish]')&&pending&&d.get('pc_full')){
      const saved=await cmd('APPLY',{...pending,full:true});
      if(!current())return;
      clear();await sync();inform('Relatório publicado nesta unidade: '+saved.rows+' registros. O placar geral não mudou.');
    }
   }catch(e){if(current())inform(error(e));}
   finally{if(current())locked(false);}
  });
  el.querySelector('details').addEventListener('toggle',async e=>{
   if(!e.target.open||config||busy)return;
   locked(true);try{await sync();}catch(e){if(current())inform(error(e));}finally{if(current())locked(false);}
  });
 }
 function own(el,{context,metric}){
  const c=context(),unit=c.unit,user=c.user?.id;let seq=0,result=null,scope='route';
  const current=()=>el.isConnected&&context().unit===unit&&context().user?.id===user;
  const $=x=>el.querySelector(x);
  el.innerHTML='<section class="sk-setup sk-pc"><h2>Por cliente</h2>'+
   '<div class="sk-pc-controls"><div role="group" aria-label="Clientes"><button class="btn secondary" type="button" data-pc-scope="route" aria-pressed="true">Rota do dia</button> '+
   '<button class="btn secondary" type="button" data-pc-scope="book" aria-pressed="false">Minha carteira</button></div>'+
   '<label>Data de referência<input type="date" data-pc-date value="'+now()+'"></label>'+
   '<label>Buscar PDV<input type="search" data-pc-search placeholder="Nome ou código"></label></div>'+
   '<p data-pc-caption role="status" aria-live="polite"></p><div data-pc-rows></div></section>';
  const caption=$('[data-pc-caption]'), rows=$('[data-pc-rows]');
  const plain=s=>String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
  function render(){
   rows.replaceChildren();
   if(!result)return;
   if(result.status!=='ready'){
    caption.textContent={no_source:'Sem fonte de detalhe para este indicador.',no_sector:'Nenhum setor da unidade está vinculado ao seu login.',no_detail:'Sem relatório por PDV para essa data e competência.'}[result.status]||'Sem dados disponíveis.';
    return;
   }
   const raw=result.rows;
   caption.textContent=raw.length+' PDVs · '+(result.tasks_date?raw.filter(r=>r.status==='op').length+' com oportunidade · ':'BEES Force não recebido para a data · ')+
     'Posição TTC: '+datestr(result.detail_date)+'. '+(scope==='route'?'Lista pelo dia habitual de visita; não confirma remarcações.':'');
   const q=plain($('[data-pc-search]').value).trim();
   const found=raw.filter(r=>!q||plain(r.name+' '+r.pdv).includes(q));
   if(!found.length)rows.append(make('p',q?'Nenhum PDV corresponde à busca.':'Nenhum PDV encontrado neste filtro.'));
   for(const r of found){
    const d=make('details'),s=make('summary'),b=make('span',r.name+' · '+r.pdv),tag=make('small',r.status==='without_task'&&!result.tasks_date?'Tarefas do dia sem dados':states[r.status]);
    tag.className='sk-pc-tag '+r.status;s.append(b,tag);d.append(s);
    if(r.reasons?.length){const ul=make('ul');r.reasons.forEach(k=>{if(labels[k])ul.append(make('li',labels[k]));});d.append(ul);}
    if(r.status==='op')d.append(make('p','Tarefa em aberto no BEES Force. Confira se a foto já foi enviada antes de refazê-la.'));
    const mark=v=>v===true?'Sim':v===false?'Não':'Sem dados';
    d.append(make('p','Setor '+r.sector+' · Aderido: '+mark(r.adhered)+' · Executado: '+mark(r.executed)));
    rows.append(d);
   }
  }
  async function load(){
   const token=++seq,date=$('[data-pc-date]').value;
   if(!date)return;
   rows.replaceChildren();result=null;caption.textContent='Buscando clientes…';
   try{
    const data=await rpc(c.client,'sales_spo_pc_view',{p_unit:unit,p_metric:metric,p_date:date,p_scope:scope});
    if(!current()||seq!==token)return;
    result=data;render();
   }catch(e){if(current()&&seq===token)caption.textContent=error(e);}
  }
  el.addEventListener('click',e=>{const b=e.target.closest('[data-pc-scope]');if(!b)return;
    scope=b.dataset.pcScope;el.querySelectorAll('[data-pc-scope]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));void load();
  });
  $('[data-pc-date]').addEventListener('change',load);$('[data-pc-search]').addEventListener('input',render);
  void load();
 }
 globalThis.DISB_SPO_PC={admin,own};
})();
