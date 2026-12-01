/* Apresentação de Materiais. As gravações permanecem nos controladores existentes. */
(() => {
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const num=v=>(Number(v)||0).toLocaleString('pt-BR');
 const labelCells=(markup,labels)=>{let index=0;return markup.replace(/<td(\s[^>]*)?>/g,(_m,attrs='')=>`<td${attrs} data-label="${labels[index++%labels.length]}">`);};
 const badge=(text,tone='neutral')=>`<span class="mat-badge ${tone}">${esc(text)}</span>`;
 function empty(columns,title,description,action=''){
  return `<tr><td colspan="${columns}" class="mt-empty-cell"><div class="mt-empty"><strong>${esc(title)}</strong><p>${esc(description)}</p>${action}</div></td></tr>`;
 }
 const catalogAction=can=>can?'<button type="button" class="btn secondary" data-mt-go="materiais-cadastro">Cadastrar material</button>':'';
 function catalogRows(rows,{canEdit=true,hasCatalog=true}={}){
  if(!rows.length)return empty(6,hasCatalog?'Nenhum material nesta seleção':'Cadastre o primeiro material',hasCatalog?'Altere a busca ou a situação para consultar outros materiais.':'Defina o nome, a unidade de estoque e a forma de controle.',canEdit&&!hasCatalog?'<button type="button" class="btn primary" data-mt-new-material>Novo material</button>':'');
  return labelCells(rows.map(m=>`<tr><td><strong>${esc(m.name)}</strong><small>${esc(m.code)}</small>${m.notes?`<details class="mt-note"><summary>Observações</summary><p>${esc(m.notes)}</p></details>`:''}</td><td>${esc(m.category||'Sem categoria')}</td><td>${badge(m.requires_identifier?'Por identificador':'Por quantidade',m.requires_identifier?'info':'neutral')}<small>${esc(m.stock_unit||'UNIDADE')}</small></td><td>${num(m.minimum_stock)}</td><td>${badge(m.active!==false?'Ativo':'Inativo',m.active!==false?'ok':'neutral')}</td><td>${canEdit?`<button type="button" class="btn secondary compact" data-mat-edit="${esc(m.id)}">Editar</button>`:'—'}</td></tr>`).join(''),['Material','Categoria','Controle / unidade','Estoque mínimo','Situação','Ações']);
 }
 function stockRows(rows,{canMove=false,canCatalog=false,hasCatalog=true}={}){
  if(!rows.length)return empty(5,hasCatalog?'Nenhum material nesta seleção':'Seu estoque começa pelo cadastro',hasCatalog?'Altere os filtros para consultar outros materiais.':'Cadastre os materiais e registre a primeira entrada para formar o saldo.',hasCatalog?'':catalogAction(canCatalog));
  return labelCells(rows.map(({m,qty,min,isLow,ids})=>`<tr><td><strong>${esc(m.name)}</strong><small>${esc(m.code)}${m.category?' · '+esc(m.category):''}</small></td><td><strong class="mat-stock-number">${num(qty)} <small>${esc(m.stock_unit||'UNIDADE')}</small></strong><small>Mínimo: ${num(min)}</small></td><td>${badge(qty===0?'Sem estoque':isLow?'Estoque baixo':'Normal',qty===0?'neutral':isLow?'bad':'ok')}</td><td>${m.requires_identifier?`<button type="button" class="btn secondary compact" data-mat-stock-ids="${esc(m.id)}">Ver identificadores (${ids.length})</button>`:'<span class="mt-muted">Por quantidade</span>'}</td><td class="mat-actions">${canMove?`<button type="button" class="btn secondary compact" data-mat-stock-move="${esc(m.id)}" data-type="ENTRY">+ Entrada</button><button type="button" class="btn secondary compact" data-mat-stock-move="${esc(m.id)}" data-type="EXIT">− Saída</button>`:'<span class="mt-muted">Consulta</span>'}</td></tr>`).join(''),['Material','Saldo / mínimo','Situação','Controle','Movimentar']);
 }
 function movementRows(rows,{links,date,type,hasCatalog=true,canCatalog=false}={}){
  if(!rows.length)return empty(6,'Nenhuma movimentação encontrada',hasCatalog?'Registre uma entrada ou saída, ou altere os filtros para consultar o histórico.':'Cadastre um material para começar a registrar entradas e saídas.',hasCatalog?'':catalogAction(canCatalog));
  return labelCells(rows.map(r=>{const ids=links(r.id),delta=Number(r.quantity_delta)||0;return `<tr><td>${badge(type(r.movement_type),r.movement_type==='ENTRY'?'ok':r.movement_type==='EXIT'?'bad':'info')}<small>${esc(date(r.created_at))}</small><small>${r.origin_type==='INVENTORY'?'Ajuste pelo inventário':'Registro manual'}</small></td><td><strong>${esc(r.material_name)}</strong><small>${esc(r.material_code)}</small></td><td><strong class="${delta<0?'mat-negative':'mat-positive'}">${delta>0?'+':''}${num(delta)}</strong><small>Saldo após: ${num(r.balance_after)}</small></td><td>${esc(r.created_by_name||'Não informado')}</td><td><details class="mt-note"><summary>Ver justificativa</summary><p>${esc(r.justification||'Sem justificativa')}</p></details></td><td>${ids.length?`<button type="button" class="btn secondary compact" data-mat-move-ids="${esc(r.id)}">Ver identificadores (${ids.length})</button>`:'<span class="mt-muted">Sem identificadores</span>'}</td></tr>`;}).join(''),['Movimentação','Material','Quantidade / saldo','Responsável','Justificativa','Identificadores']);
 }
 const api={catalogRows,stockRows,movementRows,labelCells,empty};
 if(typeof window!=='undefined')window.DISB_MATERIALS_UI=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
})();
