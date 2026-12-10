import {Fragment,useState} from 'react';
import type {EscalaState,PlanDay} from './model';
import {weekday} from './engine';
import {dailyPeople} from './person-policy';
import {DailyRole} from './daily-role';
import {availabilityKind,availabilityKinds,availabilityLabels} from './rest-status';
import {intermittentRows} from './intermittent';
import type {RestBoard} from './use-rest-board';
const names=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
export function DailyCard({date,day,data,search,preview=false,local=false,loading=false,outside=false,compact=false,board,onOpen}:{date:string;day?:PlanDay;data:EscalaState;search:string;preview?:boolean;local?:boolean;loading?:boolean;outside?:boolean;compact?:boolean;board?:RestBoard;onOpen():void}){
 const [open,setOpen]=useState(true);
 const assignments=(day?dailyPeople(day):[]).filter(d=>normalize(d.person.name+' '+d.person.job).includes(normalize(search))).sort((a,b)=>a.person.name.localeCompare(b.person.name,'pt-BR'));
 const intermittent=day?intermittentRows(data,date).filter(d=>normalize(d.person.name+' '+d.person.job).includes(normalize(search))):[];
 const fixed=day&&!outside&&board?.isEditableDay(date)?data.teams.filter(t=>t.active&&!t.deleted_at).flatMap(t=>{const rows=dailyPeople(day).filter(p=>p.fixed_team_id===t.id),handle=rows.find(p=>board.canDrag(date,p));return handle?[{team:t,handle}]:[];}):[];
 const label=names[weekday(date)]+', '+date.slice(8)+'/'+date.slice(5,7);
 return <article className={'escala-daily-card'+(weekday(date)===0?' sunday':'')+(board?.target===date?' rest-drop-target':'')} data-date={date} {...board?.dayProps(date)}><details className="escala-day-details" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary aria-label={(open?'Ocultar':'Abrir')+' '+label}><span className="escala-day-chevron" aria-hidden="true">›</span><h2>{label}</h2></summary><div className="escala-daily-content">
  {preview?<small className="escala-day-origin">Prévia · não salva</small>:local?<small className="escala-day-origin">Rascunho neste aparelho</small>:outside&&day?<small className="escala-day-origin">Escala do mês vizinho</small>:null}
  {day?<><button className="escala-view-day" onClick={onOpen}>{outside?'Abrir mês':'Ver dia'}</button>
   {compact?<div className="escala-day-totals">{availabilityKinds.map(kind=>{const count=assignments.filter(p=>availabilityKind(data,day,p.mode)===kind).length;return count?<span className={kind} key={kind}>{count} {kind==='available'?'escalados':kind==='rest'?'de folga':kind==='holiday-rest'?'feriado':'indisponíveis'}</span>:null;})}</div>:null}
   {fixed.length&&board?<details className="escala-fixed-drag escala-role-details" data-role="TEAM"><summary><strong>Equipes fixas</strong></summary><div className="escala-role-content">
    {fixed.map(({team,handle})=><div key={team.id}><strong>{team.name}</strong><button className="escala-rest-person" aria-label={'Arrastar equipe completa '+team.name} {...board.personProps(date,handle,team)}>⠿ Arrastar equipe</button></div>)}
    {(['ROUTE','REST'] as const).map(mode=><section key={mode} className={'escala-person-group escala-assignment-zone '+(mode==='REST'?'rest':'available')+(board.zone===date+'|TEAM|'+mode?' assignment-drop-target':'')} {...board.groupProps(date,mode,'TEAM')}><h3>{mode==='REST'?'Equipe de folga':'Equipe escalada'}</h3><p className="escala-drop-empty">Solte a equipe aqui</p></section>)}
   </div></details>:null}
   {(['DRIVER','HELPER'] as const).map(role=><Fragment key={role}><DailyRole role={role} assignments={assignments} data={data} day={day} board={board}/>{intermittent.some(p=>p.person.job.startsWith(role==='DRIVER'?'Motorista':'Ajudante'))?<DailyRole role={role} assignments={intermittent} data={data} day={day} board={board} intermittent/>:null}</Fragment>)}
  </>:<p className="escala-day-empty">{loading?'Carregando este dia…':'Sem escala registrada para esta data.'}</p>}
 </div></details></article>;
}
