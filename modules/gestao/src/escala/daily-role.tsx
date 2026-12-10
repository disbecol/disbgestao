import {useState} from 'react';
import type {EscalaState,IntermittentMode,PersonDuty,PlanDay} from './model';
import {personRole} from './person-policy';
import {availabilityKind,availabilityKinds,availabilityLabels} from './rest-status';
import type {RestBoard} from './use-rest-board';

export function DailyRole({role,assignments,data,day,board,intermittent=false}:{role:'DRIVER'|'HELPER';assignments:PersonDuty[];data:EscalaState;day:PlanDay;board?:RestBoard;intermittent?:boolean}){
 const [expanded,setExpanded]=useState(false),title=(role==='DRIVER'?'Motoristas':'Ajudantes')+(intermittent?' intermitentes':''),slot=(intermittent?'INTERMITTENT_':'')+role,people=assignments.filter(p=>personRole(p.person.job)===role&&!!p.intermittent===intermittent),available=people.filter(p=>availabilityKind(data,day,p.mode)==='available').length;
 return <details className="escala-role-details" data-role={slot} open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
  <summary aria-label={(expanded?'Ocultar':'Abrir')+' '+title.toLowerCase()+' de '+day.date+' · '+available+' escalados'}><span className="escala-day-chevron" aria-hidden="true">›</span><strong>{title}</strong><span className="escala-role-count" title={available+' '+title.toLowerCase()+' escalados'}>{available}</span></summary>
  {expanded?<div className="escala-role-content">{availabilityKinds.map(kind=>{
   const group=people.filter(p=>availabilityKind(data,day,p.mode)===kind),mode:IntermittentMode|null=kind==='available'?'ROUTE':kind==='rest'?'REST':kind==='unavailable'&&intermittent?'UNASSIGNED':null,droppable=!!mode&&!!board?.isEditableDay(day.date),active=board?.zone===day.date+'|'+slot+'|'+mode;
   if(!group.length&&!droppable)return null;
   return <section className={'escala-person-group '+kind+(droppable?' escala-assignment-zone':'')+(active?' assignment-drop-target':'')} key={kind} {...(droppable?board!.groupProps(day.date,mode!,slot):{})}>
    <h3>{kind==='available'?'Escalados':kind==='rest'?'De folga':kind==='unavailable'&&intermittent?'Sem programação':availabilityLabels[kind]} <span>{group.length}</span></h3>
    {group.length?<ul>{group.map(p=>{const movable=board?.canDrag(day.date,p)||false;return <li key={p.person.id} data-role={slot} data-assignment-person={p.person.id}>{movable?<button className={'escala-rest-person'+(intermittent?' escala-intermittent-person':'')} aria-label={(p.intermittent?'Programar ':'Mover '+(p.mode==='REST'?'folga':'dia escalado')+' de ')+p.person.name} {...board!.personProps(day.date,p)}><span className="escala-person-grip" aria-hidden="true">⠿</span><strong>{p.person.name}</strong></button>:<strong>{p.person.name}</strong>}</li>;})}</ul>:<p className="escala-drop-empty">{mode==='REST'?'Solte aqui para dar folga':mode==='UNASSIGNED'?'Solte aqui para remover a programação':'Solte aqui para deixar escalado'}</p>}
   </section>;
  })}{!people.length?<p className="escala-day-empty">Nenhum {role==='DRIVER'?'motorista':'ajudante'} com os filtros escolhidos.</p>:null}</div>:null}
 </details>;
}
