import type {ReactNode} from 'react';
import type {Summary} from './models';
import type {Tone} from '../shared/ui';
import {areaKey} from './roles';
import {ProcessIcon,processIcon,type ProcessIconName} from './process-icons';

export type SummaryLayout='cards'|'list';
export type FormResultItem={id:string;name:string;area?:string;type?:string;summary:Summary;percentLabel:string;tone:Tone};
const knownAreas=[['armazem','Armazém','warehouse'],['entrega','Entrega','delivery'],['frota','Frota','truck'],['seguranca','Segurança','shield']] as const;
export function groupResultsByArea(items:FormResultItem[]){
  const areas=new Map<string,{key:string;name:string;icon:ProcessIconName;order:number;items:FormResultItem[]}>();
  for(const item of items){const raw=item.area?.trim()||'Sem área',key=areaKey(raw),known=knownAreas.find(([id])=>key===id||id==='seguranca'&&key==='seguranca do trabalho'),id=known?.[0]||key;
    if(!areas.has(id))areas.set(id,{key:id,name:known?.[1]||raw,icon:known?.[2]||'clipboard',order:known?knownAreas.indexOf(known):knownAreas.length,items:[]});
    areas.get(id)!.items.push(item);
  }
  return [...areas.values()].sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name,'pt-BR')).map(area=>({...area,items:[...area.items].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))}));
}

export function FormReportSummary({items,layout,onLayoutChange,table,empty}:{items:FormResultItem[];layout:SummaryLayout;onLayoutChange(layout:SummaryLayout):void;table:ReactNode;empty:ReactNode}){
  return <section className="card fm-process-results"><div className="fm-card-title fm-process-toolbar"><div><h2>Resultados por formulário</h2><p>{items.length} formulários no filtro</p></div><div className="fm-process-view" role="group" aria-label="Visualização dos resultados"><button type="button" aria-pressed={layout==='cards'} onClick={()=>onLayoutChange('cards')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3h5v5H3zM12 3h5v5h-5zM3 12h5v5H3zM12 12h5v5h-5z"/></svg>Ícones</button><button type="button" aria-pressed={layout==='list'} onClick={()=>onLayoutChange('list')}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 4h11M6 10h11M6 16h11M2 4h1M2 10h1M2 16h1"/></svg>Lista</button></div></div>
   {!items.length?empty:layout==='list'?table:<div className="fm-process-areas">{groupResultsByArea(items).map((area,areaIndex)=><section className="fm-process-area" key={area.key} aria-labelledby={'fm-result-area-'+areaIndex}><header className="fm-process-area-head"><div><span className="fm-process-area-icon"><ProcessIcon name={area.icon}/></span><h3 id={'fm-result-area-'+areaIndex}>{area.name}</h3></div><small>{area.items.length} formulário{area.items.length===1?'':'s'}</small></header><div className="fm-process-grid">{area.items.map(item=>{const stats=item.summary,scored=stats.percent!==null;return <article className={'fm-process-card '+item.tone} key={item.id}><button type="button" className="fm-process-open" data-fm-action="report-form" data-id={item.id} aria-label={'Abrir resultados de '+item.name} aria-describedby={'fm-result-description-'+item.id} title={item.name}><span className="fm-process-icon"><ProcessIcon name={processIcon(item.name)}/></span><strong className="fm-process-name">{item.name.replace(/^DTO\s*[-–:]\s*/i,'')}</strong><span className="fm-process-counts" id={'fm-result-description-'+item.id}><span>{stats.completed} finalizada{stats.completed===1?'':'s'}</span><span>{stats.drafts} em andamento</span></span><span className="fm-process-score">{scored?item.percentLabel:'—'}</span><span className="fm-process-score-label">{scored?'Conformidade':'Sem itens pontuados'}</span><span className="fm-process-meter" role={scored?'progressbar':undefined} aria-label={scored?'Conformidade de '+item.name:undefined} aria-valuemin={scored?0:undefined} aria-valuemax={scored?100:undefined} aria-valuenow={scored?stats.percent!:undefined}><i style={{width:Math.max(0,Math.min(100,stats.percent??0))+'%'}}/></span><span className="fm-process-cta">Ver aplicações <span aria-hidden="true">→</span></span></button><div className="fm-process-card-actions"><button type="button" data-fm-action="export-form" data-id={item.id} aria-label={'Exportar Excel de '+item.name}>Baixar Excel</button></div></article>;})}</div></section>)}</div>}
  </section>;
}
