(() => {
'use strict';
const item=(id,name,weight,format='pct',target=null,manual=false)=>({id,name,weight,format,target,manual});
const catalog={
 commercial:{title:'Gerente Comercial',permission:'SALES_FAROL_COMMERCIAL',groups:[
  ['Volume',[item('cerveja-tt','Cerveja TT',10,'num'),item('high-end','Cerveja High End',10,'num'),item('rgb','Cerveja RGB',5,'num'),item('zero','Cerveja Zero (meta PNR)',5,'num'),item('nab','NAB TT',5,'num')]],
  ['Faturamento',[item('market-total','Faturamento MKT PLACE TT',5,'brl'),item('market-sem-rdb','Faturamento MKT SEM RDB',5,'brl'),item('agua','Água',0,'brl'),item('cachaca','Cachaça',0,'brl'),item('destilados','Hard Liquor (destilados)',0,'brl'),item('vinho','Vinho',0,'brl'),item('outros','Outros (sem Red Bull)',0,'brl')]],
  ['Meios',[item('atendimento','Atendim. Produtivo',5),item('35-20','35 - 20',5,'pct',100),item('gv-nota-30','GV Nota 30',5,'pct',100),item('pdv-sem-falha','PDV sem falha',5),item('base-aderida','Base Aderida',5)]],
  ['NPS',[item('nps-disbecol','NPS Disbecol',5,'pct',72),item('nps-ambev','NPS Ambev',5,'pct',72),item('falta-teorica','Falta teórica ≤ Meta',5,'pct',null,true),item('otif','OTIF',5,'pct',65)]],
  ['SPO',[item('pilar-comercial','Pilar Comercial',5,'pct',65),item('pilar-servico','Pilar Nível de Serviço',5,'pct',65)]]
 ]},
 price:{title:'Gerente de Preço',permission:'SALES_FAROL_PRICE',groups:[
  ['SPO',[item('pilar-servico','Pilar Nível de Serviço',40,'pct',62)]],
  ['Meios',[item('base-ad-task','Base AD c/task',30,'pct',60)]],
  ['NPS',[item('nps-disbecol','NPS Disbecol',15,'pct',72),item('nps-ambev','NPS Ambev',15,'pct',72)]]
 ]}
};
const MANAGE='SALES_FAROL_MANAGE';
const fields=['target','actual','attainment','points'];
const labels={target:'Meta',actual:'Real',attainment:'Atingimento (%)',points:'Pontos atribuídos'};
const formats=Object.fromEntries(Object.entries({num:{minimumFractionDigits:1,maximumFractionDigits:2},pct:{maximumFractionDigits:2},brl:{style:'currency',currency:'BRL'}}).map(([k,v])=>[k,new Intl.NumberFormat('pt-BR',v)]));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,f='num')=>v==null?'—':formats[f].format(v)+(f==='pct'?'%':'');
const available=(v)=>typeof v==='number'&&Number.isFinite(v);
function calculate(def,row={}){
 const target=row.target??def.target,actual=row.actual??null;
 const expunged=row.expunged===true;
 const ratio=row.attainment??(!def.manual&&available(actual)&&target>0?100*actual/target:null);
 const automatic=!def.manual&&available(actual)&&target>0?(actual>=target?def.weight:0):null;
 const points=expunged||!def.weight?null:row.points??automatic;
 return {target,actual,ratio:expunged?null:ratio,points,expunged,note:row.note,
  status:expunged?'Expurgado':points!==null?(points>=def.weight?'Na meta':points===0?'Abaixo da meta':'Parcial'):available(actual)?'Informado':'Sem lançamento'};
}
function score(board,rows={}){
 const metrics=board.groups.flatMap(g=>g[1]).filter(d=>d.weight);
 const result=metrics.map(d=>calculate(d,rows[d.id]));
 const evaluated=result.filter(r=>r.points!==null).length;
 return {points:evaluated?result.reduce((a,r)=>a+(r.points??0),0):null,max:metrics.reduce((n,d)=>n+d.weight,0),
  total:metrics.length,evaluated,excluded:result.filter(r=>r.expunged).length};
}
function monthNow(){
 const p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit'}).formatToParts(new Date());
 return p.find(x=>x.type==='year').value+'-'+p.find(x=>x.type==='month').value;
}
const monthTitle=m=>new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'-01T12:00:00Z'));
function view(board,month,unit,state){
 const summaries=[['Mês',state.month],['Acumulado no ano',state.year]];
 const cells=(d,r)=>{const v=calculate(d,r);const cls=v.expunged?'excluded':v.status==='Na meta'?'good':v.status==='Abaixo da meta'?'bad':v.status==='Parcial'?'partial':'';
  const scoreText=d.weight?(v.expunged?'Expurgado':v.points===null?'—':v.points+' / '+d.weight):'Sem pontos';
  return '<td>'+fmt(v.expunged?null:v.target,d.format)+'</td><td>'+fmt(v.expunged?null:v.actual,d.format)+'</td><td>'+fmt(v.ratio,'pct')+'</td><td class="sf-'+cls+'">'+esc(scoreText)+(v.note?'<small>'+esc(v.note)+'</small>':'')+'</td>';};
 return '<div class="sf-stats">'+summaries.map(([title,rows],i)=>{const s=score(board,rows);return '<section class="sf-stat"><small>'+title+'</small><strong>'+esc(s.points??'—')+' <span>/ '+s.max+' pts</span></strong><p>'+esc(i?'Até '+monthTitle(month):monthTitle(month))+' · '+s.evaluated+'/'+s.total+' com pontuação'+(s.excluded?' · '+s.excluded+' expurgado(s)':'')+'</p></section>';}).join('')+'</div>'+
 '<p class="sf-context">Unidade: <strong>'+esc(unit)+'</strong>. Sem lançamento não vale zero. O acumulado é informado separadamente.</p>'+
 '<p class="sf-touch-hint">Deslize a tabela para ver o acumulado no ano.</p><div class="sf-table-scroll" tabindex="0" role="region" aria-label="Indicadores mensais e acumulados"><table class="sf-table"><thead><tr><th scope="col" rowspan="2">Indicador</th><th scope="col" rowspan="2">Peso</th><th scope="colgroup" colspan="4">Acompanhamento mensal</th><th scope="colgroup" colspan="4">Acumulado no ano</th></tr><tr>'+Array(2).fill('<th scope="col">Meta</th><th scope="col">Real</th><th scope="col">%</th><th scope="col">PTS</th>').join('')+'</tr></thead>'+
 board.groups.map(([g,defs])=>'<tbody><tr class="sf-group"><th scope="rowgroup" colspan="10">'+esc(g)+'</th></tr>'+defs.map(d=>'<tr><th scope="row">'+esc(d.name)+'</th><td>'+ (d.weight||'—')+'</td>'+cells(d,state.month?.[d.id])+cells(d,state.year?.[d.id])+'</tr>').join('')+'</tbody>').join('')+
 '</table></div>';
}
function create({context,hasPermission,notify}){
 let epoch=0, root=null, dirty=false, saving=false;
 const canLeave=()=>{if(saving){notify('Aguarde o salvamento do Farol.');return false;}return !dirty||globalThis.confirm('Descartar os lançamentos não salvos do Farol?');};
 function stop(){epoch++;if(root){root.replaceChildren();root.onchange=null;root.oninput=null;root.onsubmit=null;root.onclick=null;}root=null;dirty=false;saving=false;}
 async function enter(name){
  stop();
  const panel=name.replace('sales-farol-',''),board=catalog[panel];
  const c=context();const manage=hasPermission(MANAGE);
  root=document.querySelector('#view-'+name+' [data-sf-root]');
  if(!root||!board||!c.client||!c.user||!c.unit||(!manage&&!hasPermission(board.permission)))return;
  let month=monthNow(), side='month', selected=board.groups[0][1][0].id, snapshot=null, req=0;
  const outer=root,e=epoch,valid=()=>epoch===e&&context().unit===c.unit&&context().user?.id===c.user.id;
  outer.innerHTML='<div class="sf-toolbar"><label>Competência <input type="month" data-sf-month min="2020-01" max="2100-12" value="'+month+'"></label><button type="button" class="btn secondary" data-sf-refresh>Atualizar</button></div><div data-sf-status class="sf-context" role="status" aria-live="polite"></div><div data-sf-body></div><div data-sf-edit></div>';
  const $=s=>outer.querySelector(s),status=$('[data-sf-status]'),body=$('[data-sf-body]'), edit=$('[data-sf-edit]');
  const defs=board.groups.flatMap(g=>g[1]);
  const rpc=async(op,data)=>{const {data:res,error}=await c.client.rpc('sales_farol',{p_unit:c.unit,p_board:panel,p_period:month+'-01',p_op:op,p_payload:data});if(error)throw error;return res;};
  const form=()=>{
   if(!manage||!snapshot){edit.replaceChildren();return;}
   const open=edit.querySelector('details')?.open;
   const d=defs.find(x=>x.id===selected),r=snapshot[side]?.[selected]??{};
   const options=(values,value)=>values.map(([v,t])=>'<option value="'+v+'"'+(v===value?' selected':'')+'>'+esc(t)+'</option>').join('');
   edit.innerHTML='<details class="sf-edit"'+(open?' open':'')+'><summary>Lançar meta e resultado</summary><form data-sf-form><div class="sf-fields"><label>Período<select name="side">'+options([['month','Mês'],['year','Acumulado no ano']],side)+'</select></label><label>Indicador<select name="metric">'+options(defs.map(x=>[x.id,x.name]),selected)+'</select></label>'+
    fields.filter(k=>k!=='points'||d.weight).map(k=>'<label>'+labels[k]+'<input name="'+k+'" type="number" inputmode="decimal" step="any" value="'+esc(r[k]??'')+'"'+(k==='target'&&d.target!==null?' placeholder="'+d.target+'"':'')+(k==='points'?' min="0" max="'+d.weight+'"':'')+'></label>').join('')+
    '<label>Justificativa <input name="note" maxlength="240" value="'+esc(r.note??'')+'" placeholder="Obrigatória para pontos manuais ou expurgo"></label></div><label class="sf-check"><input name="expunged" type="checkbox"'+(r.expunged?' checked':'')+'> Expurgar neste período</label><p class="sf-context">'+(d.manual?'A planilha tem regra especial. Informe o atingimento e a pontuação conferidos.':'Deixe a pontuação em branco para calcular pela meta. Use a justificativa para exceções.')+'</p><button class="btn primary">Salvar lançamento</button></form></details>';
  };
  const render=()=>{body.innerHTML=view(board,month,c.unit,snapshot);form();};
  async function load(){
   const id=++req;snapshot=null;body.replaceChildren();edit.replaceChildren();status.textContent='Carregando Farol…';
   try{const data=await rpc('READ',{});if(!valid()||id!==req)return;snapshot=data;render();status.textContent='';}
   catch{if(valid()&&id===req)status.textContent='Não foi possível carregar o Farol nesta unidade. Use Atualizar para tentar novamente.';}
  }
  outer.onchange=ev=>{
   if(ev.target.matches('[data-sf-month]')){if(!canLeave()||!/^20\d\d-(?:0[1-9]|1[0-2])$|^2100-(?:0[1-9]|1[0-2])$/.test(ev.target.value)){ev.target.value=month;return;}month=ev.target.value;dirty=false;void load();return;}
   if(ev.target.matches('[name=side],[name=metric]')){const target=ev.target,previous=target.name==='side'?side:selected;if(!canLeave()){target.value=previous;return;}if(target.name==='side')side=target.value;else selected=target.value;dirty=false;form();}
  };
  outer.oninput=ev=>{if(ev.target.closest('[data-sf-form]')&&!ev.target.matches('select'))dirty=true;};
  outer.onclick=ev=>{if(ev.target.closest('[data-sf-refresh]')&&canLeave()){dirty=false;void load();}};
  outer.onsubmit=async ev=>{
   if(!ev.target.matches('[data-sf-form]')||!snapshot||saving)return;ev.preventDefault();
   const f=new FormData(ev.target), row={};
   for(const k of fields){const value=f.get(k);if(value!==null&&value!=='')row[k]=Number(value);}
   if(f.get('expunged')){row.expunged=true;for(const k of fields)delete row[k];}
   const note=String(f.get('note')??'').trim();if(note)row.note=note;
   if((row.expunged||row.points!==undefined)&&!note){status.textContent='Informe a justificativa para lançamento manual de pontos ou expurgo.';return;}
   if((row.points??0)>(defs.find(x=>x.id===selected)?.weight??0)){status.textContent='Os pontos não podem exceder o peso do indicador.';return;}
   const lock=state=>outer.querySelectorAll('input,select,button').forEach(el=>el.disabled=state);
   saving=true;lock(true);status.textContent='Salvando lançamento…';
   try{const result=await rpc('SAVE',{side,metric:selected,row,revision:snapshot.revision});if(!valid())return;snapshot=result;dirty=false;render();edit.querySelector('details').open=true;status.textContent='Lançamento salvo.';}
   catch(error){if(valid())status.textContent=/FAROL_CONFLICT/.test(error.message)?'Outro lançamento foi salvo nesta competência. Atualize para conferir a versão atual antes de tentar novamente.':'Não foi possível salvar. Confira os dados e tente novamente.';}
   finally{if(valid()){saving=false;lock(false);}}
  };
  await load();
 }
 return {enter,stop,canLeave};
}
globalThis.DISB_SALES_FAROL={catalog,calculate,score,view,create};
})();
