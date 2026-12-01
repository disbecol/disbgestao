/* Lista e revisão das avarias de entrega. Preserva os controles de cada ação. */
(() => {
 'use strict';
 const labels={PENDENTE:'Aguardando análise',APROVADO:'Aguardando lançamento',LANCADO:'Aguardando entrega',ENTREGUE:'Entregue',REPROVADO:'Reprovada',CANCELADO:'Cancelada'};
 const stages=[['review','Para analisar',['PENDENTE']],['launch','Para lançar',['APROVADO']],['deliver','Para entregar',['LANCADO']],['closed','Finalizados',['ENTREGUE','REPROVADO','CANCELADO']]];
 let listStage='all',listUnit=null;
 function element(tag,className,text){const el=document.createElement(tag);if(className)el.className=className;if(text!=null)el.textContent=text;return el;}
 function button(className,text,click){const el=element('button',className,text);el.type='button';if(click)el.addEventListener('click',click);return el;}
 function unitContext(unit){if(unit!==listUnit){listUnit=unit;listStage='all';}}
 function filterRows(rows,unit){unitContext(unit);const stage=stages.find(([key])=>key===listStage);return stage?rows.filter(row=>(row.damage_items||[]).some(item=>stage[2].includes(item.status))):rows;}
 function renderList(rows,{unit,onChange,formatDate}){
  unitContext(unit);
  const root=document.getElementById('view-avaria-admin'),tbody=document.getElementById('tbodyAvariasAdmin');if(!root||!tbody)return;
  const visible=filterRows(rows,unit),items=rows.flatMap(row=>row.damage_items||[]);
  for(const [key,,statuses] of stages){const control=root.querySelector(`[data-damage-list-stage="${key}"]`);if(!control)continue;
   control.querySelector('strong').textContent=String(items.filter(item=>statuses.includes(item.status)).length);control.setAttribute('aria-pressed',String(listStage===key));
   if(!control.dataset.bound){control.addEventListener('click',()=>{listStage=listStage===key?'all':key;onChange();});control.dataset.bound='true';}
  }
  const all=root.querySelector('[data-damage-list-stage="all"]');if(all){all.setAttribute('aria-pressed',String(listStage==='all'));if(!all.dataset.bound){all.addEventListener('click',()=>{listStage='all';onChange();});all.dataset.bound='true';}}
  const total=document.getElementById('damageAdminCount');if(total)total.textContent=`${visible.length} ocorrência${visible.length===1?'':'s'}${visible.length!==rows.length?` de ${rows.length}`:''}`;
  const caption=document.getElementById('damageAdminCaption');if(caption)caption.textContent=listStage==='all'?'Abra uma ocorrência para conferir os produtos e executar a próxima ação.':`Ocorrências com produtos em “${stages.find(([key])=>key===listStage)[1].toLowerCase()}”.`;
  tbody.replaceChildren();
  if(!visible.length){const tr=element('tr'),td=element('td','damage-list-empty');td.colSpan=5;td.append(element('strong','','Nenhuma avaria encontrada'),element('span','','Tente outra busca, situação ou etapa.'));tr.append(td);tbody.append(tr);return;}
  for(const row of visible){
   const tr=element('tr'),customer=element('td','damage-list-customer'),date=element('td','damage-list-date'),driver=element('td','damage-list-driver'),progress=element('td','damage-list-progress'),action=element('td','damage-list-action');
   const products=row.damage_items||[];customer.dataset.label='Cliente';date.dataset.label='Data / mapa';driver.dataset.label='Motorista';progress.dataset.label='Andamento';
   customer.append(element('small','','PDV '+(row.customer_code||'—')),element('strong','',row.customer_name||'Cliente não informado'),element('span','',row.city||'Cidade não informada'));
   date.append(element('strong','',formatDate(row.occurrence_date)),element('small','','Mapa '+(row.map_number||'—')));driver.append(element('span','',row.delivery_name||'Não informado'));
   progress.append(element('strong','',`${products.length} produto${products.length===1?'':'s'}`));const tags=element('div','damage-list-states');
   for(const [key,,statuses]of stages){const count=products.filter(item=>statuses.includes(item.status)).length;if(count)tags.append(element('span','damage-list-state is-'+key,`${count} ${key==='review'?'em análise':key==='launch'?'para lançar':key==='deliver'?'para entregar':count===1?'finalizado':'finalizados'}`));}
   if(!products.length)tags.append(element('span','damage-list-state','Sem produtos'));progress.append(tags);
   const open=button('mini-btn damage-list-open','Abrir avaria');open.dataset.id=row.id;open.setAttribute('aria-label',`Abrir avaria do PDV ${row.customer_code||''} · ${row.customer_name||''}`);action.append(open);tr.append(customer,date,driver,progress,action);tbody.append(tr);
  }
 }
 function setup(body,cards,actions){
  body.classList.add('damage-detail-v2');
  const hero=body.querySelector(':scope > .damage-request-hero');hero?.querySelector('.damage-counts')?.remove();hero?.append(element('span','damage-v2-total',`${cards.length} produto${cards.length===1?'':'s'}`));
  const title=document.getElementById('modalTitle');if(title)title.textContent='Avaria de entrega';const subtitle=document.getElementById('modalSubtitle');if(subtitle)subtitle.textContent='';
  const panels={},nav=element('div','damage-v2-tabs');nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Informações da avaria');
  const definitions=[['products','Produtos'],['evidence','Fotos e localização'],['information','Dados e comprovantes'],['history','Histórico']];
  const tabs=definitions.map(([key,label])=>{const control=button('',label);control.id='damage-v2-tab-'+key;control.dataset.damageView=key;control.setAttribute('role','tab');control.setAttribute('aria-controls','damage-v2-'+key);nav.append(control);const panel=element('section',`damage-v2-panel damage-v2-${key}`);panel.id='damage-v2-'+key;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',control.id);panels[key]=panel;return control;});
  hero?.after(nav);body.append(...Object.values(panels));const {products,information,evidence,history}=panels;
  const intro=element('div','damage-v2-section-intro');intro.append(element('h3','','Produtos da ocorrência'),element('p','','Confira o motivo e use a ação indicada em cada produto.'));products.append(intro);
  const selection=body.querySelector('.delivery-selection-bar');if(selection){const hint=selection.querySelector('small');if(hint)hint.textContent='Selecione produtos da mesma etapa para agir em conjunto.';products.append(selection);selection.hidden=cards.length<2;}
  const context=body.querySelector(':scope > .damage-request-grid');if(context){const section=element('section','damage-v2-info-section');section.append(element('h3','','Dados do registro'),context);information.append(section);}
  const geo=body.querySelector(':scope > .damage-geo-details');if(geo)evidence.append(geo);
  const signature=body.querySelector(':scope > .signature-details');if(signature){signature.classList.add('damage-v2-info-section');information.append(signature);}
  const administration=element('details','damage-v2-administration');administration.append(element('summary','','Outras ações da ocorrência'),element('p','','Cancelamentos exigem justificativa e ficam registrados no histórico.'));
  for(const card of cards){
   products.append(card);card.hidden=false;card.classList.remove('damage-stage-hidden');card.classList.add('is-expanded');
   const head=card.querySelector('.damage-product-head'),panel=card.querySelector('.damage-product-details');if(!head||!panel)continue;
   head.querySelector('[data-damage-details-toggle]')?.remove();panel.hidden=false;panel.removeAttribute('aria-labelledby');panel.setAttribute('aria-label','Informações do produto');
   const identity=head.querySelector('.damage-product-name strong')?.textContent||head.querySelector('strong')?.textContent||'Produto';
   const status=panel.querySelector('.damage-detail-heading .status');if(status){status.textContent=labels[card.dataset.damageStatus]||status.textContent;status.classList.add('damage-v2-status');head.append(status);}panel.querySelector('.damage-detail-heading')?.remove();
   const facts=panel.querySelector('.damage-summary-grid');if(facts){for(const cell of [...facts.children])if(cell.querySelector('small')?.textContent==='QUANTIDADE')cell.remove();facts.classList.add('damage-v2-facts');}
   const lot=panel.querySelector('.damage-lot-row');if(lot){lot.classList.add('damage-v2-lot');const missing=lot.querySelector('.status.rejected');if(missing){missing.className='damage-v2-lot-note';missing.textContent='Sem correspondência na base NRI';}if(lot.querySelector('.damage-lot-info'))lot.remove();else facts?.firstElementChild?.append(lot);}
   const actionRow=panel.querySelector('.damage-product-actions'),actionButtons=[...panel.querySelectorAll('.damage-card-action')],footer=element('div','damage-v2-product-footer'),primary=element('div','damage-v2-primary-actions'),more=element('details','damage-v2-product-more');more.append(element('summary','','Mais ações'));
   for(const control of actionButtons){if(control.hasAttribute('data-delivery-cancel'))more.append(control);else{if(control.hasAttribute('data-delivery-delivered'))control.textContent='Confirmar entrega';if(control.hasAttribute('data-delivery-launch'))control.textContent='Registrar lançamento';primary.append(control);}}actionRow?.remove();
   const photos=panel.querySelector('.damage-evidence'),photoCount=photos?.querySelectorAll('.damage-photo-open').length||0;
   if(photoCount){const group=element('details','damage-v2-evidence-group');group.id='damage-evidence-'+card.dataset.item;group.append(element('summary','',`${identity} · ${photoCount} foto${photoCount===1?'':'s'}`));for(const child of [...photos.children])if(child.tagName!=='SUMMARY')group.append(child);evidence.append(group);
    footer.append(button('damage-v2-evidence-link',`Ver ${photoCount} foto${photoCount===1?'':'s'}`,()=>{select('evidence');group.open=true;group.scrollIntoView?.({block:'nearest',behavior:'smooth'});group.querySelector('summary')?.focus();}));
   }else footer.append(element('span','damage-v2-no-photos','Sem fotos anexadas'));
   photos?.remove();if(more.children.length>1)footer.append(more);if(primary.children.length)footer.append(primary);panel.append(footer);
   const audit=panel.querySelector('.damage-decision-history');if(audit){const group=element('details','damage-v2-history-group');group.append(element('summary','',identity));for(const child of [...audit.children])if(child.tagName!=='SUMMARY')group.append(child);audit.remove();history.append(group);}
   const check=head.querySelector('.damage-check');if(check)check.hidden=cards.length<2;
  }
  if(!evidence.querySelector('.damage-v2-evidence-group'))evidence.append(element('p','damage-v2-empty','Nenhuma foto anexada nesta ocorrência.'));
  if(!history.children.length)history.append(element('p','damage-v2-empty','As análises, lançamentos e entregas aparecerão aqui após o primeiro registro.'));
  const footerButtons=[...actions.querySelectorAll('.btn')],receipt=footerButtons.find(control=>control.classList.contains('damage-receipts-action'));
  if(receipt){const section=element('section','damage-v2-info-section damage-v2-receipt');section.append(element('h3','','Comprovantes emitidos'),element('p','','Consulte as emissões registradas para esta ocorrência.'),receipt);information.prepend(section);}
  for(const control of footerButtons.filter(control=>control.classList.contains('damage-action-global')&&control!==receipt))administration.append(control);if(administration.children.length>2)products.append(administration);
  let current='products';
  const refresh=()=>{const checked=[...products.querySelectorAll('.delivery-review-check:checked')];for(const control of footerButtons){if(actions.contains(control))control.hidden=current!=='products'||!checked.some(check=>control.classList.contains('damage-action-'+check.dataset.reviewKind));}actions.hidden=![...actions.querySelectorAll('.btn')].some(control=>!control.hidden);
   const label=products.querySelector('#avariaSelectionSummary');if(label)label.textContent=`${checked.length} selecionado${checked.length===1?'':'s'}`;const all=products.querySelector('#deliveryDamageSelectAll'),available=[...products.querySelectorAll('.delivery-review-check')];if(all){all.checked=available.length>0&&checked.length===available.length;all.indeterminate=checked.length>0&&checked.length<available.length;}};
  function select(key){current=key;for(const [name,panel]of Object.entries(panels))panel.hidden=name!==key;for(const tab of tabs){const active=tab.dataset.damageView===key;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;tab.classList.toggle('active',active);}refresh();}
  for(const tab of tabs){tab.addEventListener('click',()=>select(tab.dataset.damageView));tab.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const index=definitions.findIndex(([key])=>key===current),next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;select(definitions[next][0]);tabs[next].focus();});}
  products.addEventListener('change',event=>{const target=event.target;if(target.matches('.delivery-review-check')&&target.checked){for(const check of products.querySelectorAll('.delivery-review-check'))if(check.dataset.reviewKind!==target.dataset.reviewKind)check.checked=false;}if(target.id==='deliveryDamageSelectAll'&&target.checked){const first=[...products.querySelectorAll('.delivery-review-check')][0];for(const check of products.querySelectorAll('.delivery-review-check'))check.checked=check.dataset.reviewKind===first?.dataset.reviewKind;}refresh();});select('products');
 }
 window.DISB_DAMAGE_WORKSPACE={setup,filterRows,renderList};
})();
