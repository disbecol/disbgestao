import test from 'node:test';
import assert from 'node:assert/strict';
import PDFLib from '../vendor/pdf-lib.min.js';
import {formsThemeHarness} from './helpers/forms-theme-harness.mjs';
import {escalaFixture} from '../modules/gestao/tests/escala-fixture.ts';
import {ALGORITHM,generateMonth,officialHolidays} from '../modules/gestao/src/escala/engine.ts';

test('transferidores têm seção própria, arraste individual persistido e não alteram a escala pronta',async()=>{
 const state=individualState();state.plan={...generateMonth(state,'2026-11-01','transfer-ui').plan,id:'saved',revision:77};const original=structuredClone(state.plan);
 state.intermittent={people:[{id:'pablo',name:'PABLO',role:'DRIVER',kind:'TRANSFER',starts_on:'2026-11-01'},{id:'afonso',name:'AFONSO',role:'DRIVER',kind:'TRANSFER',starts_on:'2026-11-01'}],assignments:[]};
 const h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-23');const role=h.get('[data-date="2026-11-23"] [data-role="TRANSFER_DRIVER"]');assert.equal(role.hasAttribute('open'),false);role.open=true;role.dispatchEvent(new h.window.Event('toggle'));await h.settle();
 assert.deepEqual([...role.querySelectorAll('.available li strong')].map(e=>e.textContent),['AFONSO','PABLO']);assert.equal(role.querySelector('.escala-role-count').textContent,'2');
 const button=role.querySelector('[data-assignment-person="pablo"] button'),zone=role.querySelector('[data-rest-drop-mode="REST"]'),transfer={setData(){},effectAllowed:'',dropEffect:''};
 const start=new h.window.Event('dragstart',{bubbles:true,cancelable:true});Object.defineProperty(start,'dataTransfer',{value:transfer});button.dispatchEvent(start);const drop=new h.window.Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(drop,'dataTransfer',{value:transfer});zone.dispatchEvent(drop);await h.settle();await h.settle();
 assert.equal(h.writes.filter(w=>w.name==='escala_intermitente_save').length,1);assert.equal(h.state.intermittent.assignments[0].person_id,'pablo');assert.equal(h.state.intermittent.assignments[0].mode,'REST');assert.deepEqual(h.state.plan,original);assert.equal(h.writes.filter(w=>w.args.p_action==='MONTH_SAVE').length,0);h.destroy();
});
function harness(options={}){
 const state=structuredClone(options.state||escalaFixture());let api;
 const h=formsThemeHarness({...options,factory:'createEscala',openView:view=>{void api?.enter(view);},async rpc(name,args,context){
  if(options.rpc){const result=await options.rpc(name,args,context,state);if(result!==undefined)return result;}
  if(name==='escala_state')return {data:{...structuredClone(state),plan:state.plan?.month===args.p_month?structuredClone(state.plan):null},error:null};
  if(name==='escala_intermitente_state')return {data:state.intermittent??null,error:null};
  if(name==='escala_intermitente_save'){const a={person_id:args.p_person,date:args.p_date,mode:args.p_mode,revision:args.p_revision+1};state.intermittent.assignments=state.intermittent.assignments.filter(x=>x.date!==a.date||x.person_id!==a.person_id).concat(a);return {data:a,error:null};}
  if(name==='escala_audit_page')return {data:[],error:null};
  if(name==='escala_command'){
   if(args.p_action==='MONTH_SAVE'){state.plan={...structuredClone(args.p_payload),id:state.plan?.id||'saved-month',revision:args.p_revision+1};return {data:structuredClone(state.plan),error:null};}
   if(args.p_action==='RULES_SAVE'){Object.assign(state.rules,args.p_payload,{revision:state.rules.revision+1});return {data:structuredClone(state.rules),error:null};}
   if(args.p_action==='TEAM_SAVE'){const team=state.teams.find(t=>t.id===args.p_id);Object.assign(team,args.p_payload,{revision:team.revision+1});return {data:structuredClone(team),error:null};}
   if(args.p_action==='APPROVE'){state.plan.status='APPROVED';state.plan.revision++;return{data:structuredClone(state.plan),error:null};}
  }
 }});api=h.api;return {...h,state};
}
const clickText=async(h,text)=>{const button=[...h.document.querySelectorAll('.escala-app button')].find(b=>b.textContent.trim()===text||b.getAttribute('aria-label')===text.replace(/[‹›]/g,'').trim());assert.ok(button,'Button '+text);button.click();await h.settle();};

test('atualizar feriados preserva o rascunho limpo e relatórios aguardam uma nova distribuição',async()=>{const state=individualState();state.plan={...generateMonth(state,'2026-11-01','cleared-holidays').plan,id:'stored-month',revision:3,algorithm_version:'escala-individual-5-staffing'};const h=harness({state,rpc:(name,args)=>name==='escala_command'&&args.p_action==='HOLIDAYS_SYNC'?{data:[],error:null}:undefined});await h.enter('escala-calendar');await clickText(h,'Limpar rascunho do mês');assert.equal(JSON.parse([...h.memory.values()][0]).cleared,true);await h.enter('escala-holidays');await clickText(h,'Atualizar calendário oficial');assert.equal(JSON.parse([...h.memory.values()][0]).cleared,true);assert.equal(h.writes.filter(w=>w.args.p_action==='MONTH_SAVE').length,0);await h.enter('escala-calendar');assert.ok(h.document.querySelector('.escala-cleared-draft'));await h.enter('escala-reports');assert.ok(h.document.querySelector('.escala-cleared-report'));assert.equal(h.document.querySelector('.escala-share-pdf'),null);h.destroy();});
async function showRoles(h){for(const el of h.document.querySelectorAll('.escala-role-details'))if(!el.open){el.open=true;el.dispatchEvent(new h.window.Event('toggle'));}await h.settle();}
test('Relatórios da Entrega oferece PDF mensal e semanal sem alterar a escala',async()=>{const state=individualState();state.plan=generateMonth(state,'2026-11-01','delivery-pdf').plan;const h=harness({state});await h.enter('escala-reports');assert.match(h.get('.escala-share-pdf').textContent,/PDF para compartilhar/);await h.change('[aria-label="Período do PDF"]','week');assert.equal(h.get('[aria-label="Semana do PDF"]').querySelectorAll('option').length,6);assert.equal(h.writes.length,0);h.destroy();});
function individualState(){const s=escalaFixture();s.individual_enabled=true;s.teams=s.teams.slice(0,2).map(t=>({...t,fixed_group:true}));s.memberships=s.memberships.slice(0,6).map(m=>({...m,origin:'MANUAL',draw_month:null}));s.staff=s.staff.filter(p=>!['team-8-person-2','team-9-person-2','team-10-person-2'].includes(p.id));return s;}

test('férias planejadas aparecem pelo nome também no domingo, sem arraste e sem somar folgas no mês',async()=>{
 const state=individualState(),person=state.staff[7];person.vacations=[{starts_on:'2026-11-01',ends_on:'2026-11-30',status:'DRAFT'}];state.plan=generateMonth(state,'2026-11-01','vacation-ui').plan;const h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-23');await showRoles(h);for(const date of ['2026-11-23','2026-11-29']){const row=h.get('[data-date="'+date+'"] .unavailable [data-assignment-person="'+person.id+'"]');assert.equal(row.querySelector('strong').textContent,person.name);assert.match(row.textContent,/Férias planejadas/);assert.equal(row.querySelector('button'),null);}await clickText(h,'Folgas no mês');const row=[...h.document.querySelectorAll('.escala-month-counts tbody tr')].find(r=>r.querySelector('strong')?.textContent===person.name);assert.ok(row);assert.ok([...row.querySelectorAll('td')].every(c=>c.textContent==='0'));assert.equal(h.writes.length,0);h.destroy();
});

test('o resumo abre direto com nomes sem cargos, motoristas primeiro e ajudantes depois em ordem alfabética',async()=>{
 const state=individualState();state.staff[0].name='ZULU';state.staff[3].name='ABEL';state.staff[1].name='AAA AJUDANTE';state.plan=generateMonth(state,'2026-11-01','names-only').plan;const h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-23');await showRoles(h);const card=h.get('[data-date="2026-11-29"]'),groups=[...card.querySelectorAll('.escala-role-details')];assert.deepEqual(groups.map(d=>d.dataset.role),['DRIVER','HELPER']);for(const [index,role]of ['Motorista','Ajudante'].entries()){assert.deepEqual([...groups[index].querySelectorAll('li strong')].map(n=>n.textContent),state.staff.filter(p=>p.job===role).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')).map(p=>p.name));}assert.equal(card.querySelector('li small'),null);assert.equal(h.document.querySelector('.escala-people-table'),null);assert.ok(!h.get('.escala-planner-toolbar').textContent.includes('Por colaborador'));assert.ok(!h.get('.escala-planner-toolbar').textContent.includes('Equipes fixas'));assert.equal(card.querySelectorAll('input[type="checkbox"]').length,0);assert.equal(h.writes.length,0);h.destroy();
});

test('o resumo diário mostra os sete dias na virada do mês e navega para a próxima semana inteira sem gravar',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','month-boundary').plan;const h=harness({state});await h.enter('escala-calendar');await clickText(h,'Resumo por dia');await h.change('[aria-label="Semana exibida"]','2026-11-30');await showRoles(h);const cards=[...h.document.querySelectorAll('.escala-daily-card')];assert.deepEqual(cards.map(c=>c.dataset.date),['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06']);assert.equal(cards[1].querySelectorAll('li').length,27);assert.match(cards[1].textContent,/Prévia · não salva/);for(const c of cards){assert.ok(c.querySelector('details summary'));assert.equal(c.querySelectorAll('.escala-role-details:not(.escala-fixed-drag)').length,2);assert.equal(c.querySelectorAll('input[type="checkbox"]').length,0);}
 await clickText(h,'Próxima semana ›');assert.equal(h.get('input[type="month"]').value,'2026-12');assert.equal(h.get('[aria-label="Semana exibida"]').value,'2026-12-07');assert.deepEqual([...h.document.querySelectorAll('.escala-daily-card')].map(c=>c.dataset.date),['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']);assert.equal(h.writes.length,0);h.destroy();
});
test('a contagem mensal tem somente os dias e o total, incluindo feriados no respectivo dia',async()=>{
 const state=individualState();state.holidays=officialHolidays(2026).map((h,i)=>({...h,id:'h'+i,revision:1}));state.rules.daily_staffing={mode:'REST',weekdays:{},dates:{'2026-11-16':{drivers:2,helpers:3},'2026-11-17':{drivers:2,helpers:4},'2026-11-18':{drivers:2,helpers:3},'2026-11-19':{drivers:2,helpers:3}}};state.plan=generateMonth(state,'2026-11-01','simple-totals').plan;const h=harness({state});await h.enter('escala-calendar');await clickText(h,'Folgas no mês');assert.deepEqual([...h.document.querySelectorAll('.escala-month-counts thead th')].map(t=>t.textContent),['Colaborador','Segundas','Terças','Quartas','Quintas','Sextas','Sábados','Domingos','Total']);for(const row of h.document.querySelectorAll('.escala-month-counts tbody tr')){const values=[...row.querySelectorAll('td')].map(c=>Number(c.textContent));assert.equal(values.length,8);assert.equal(values.slice(0,7).reduce((a,b)=>a+b,0),values[7]);assert.equal(row.querySelectorAll('small,button').length,0);}h.destroy();
});
test('duas equipes fixas, revezamento sem equipe e equilíbrio entre meses aparecem sem gerar novas equipes',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','individual-ui').plan;const h=harness({state});await h.enter('escala-teams');assert.equal(h.document.querySelectorAll('.escala-fixed-card').length,2);assert.equal(h.document.querySelectorAll('.escala-pool-names>span').length,21);assert.ok(!h.get('.escala-fixed-view').textContent.includes('Sortear colaboradores'));
 await h.enter('escala-calendar');await clickText(h,'Equilíbrio entre meses');assert.ok(h.document.querySelector('.escala-balance-view'));assert.equal(h.document.querySelectorAll('.escala-balance-view tbody tr').length,8);await clickText(h,'Ajudantes');assert.equal(h.document.querySelectorAll('.escala-balance-view tbody tr').length,13);await clickText(h,'Resumo por dia');await clickText(h,'Comparar meses');await h.change('[aria-label="Colaborador"]','team-3-person-0');await clickText(h,'Gerar prévia');assert.equal(h.document.querySelectorAll('.escala-compare-month')[1].querySelectorAll('.escala-compare-date:not(.outside-month)').length,31);assert.equal(h.writes.length,0);assert.equal(h.state.teams.length,2);h.destroy();
});

test('folga por feriado fica distinta nas quatro visões e a comparação não grava uma projeção futura',async()=>{
 const state=escalaFixture();state.holidays=officialHolidays(2026).map((h,i)=>({...h,id:'holiday-'+i,revision:1}));state.memberships.slice(0,6).forEach(m=>{m.origin='MANUAL';m.draw_month=null;});state.plan=generateMonth(state,'2026-11-01','holiday-colors').plan;const before=structuredClone(state);
 const h=harness({state,rpc:(name,args)=>name==='escala_state'&&args.p_month==='2026-12-01'?{data:{...structuredClone(state),plan:null,memberships:state.memberships.filter(m=>m.origin==='MANUAL')},error:null}:undefined});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-02');await showRoles(h);assert.equal(h.get('[data-date="2026-11-02"]').querySelectorAll('.holiday-rest li').length,30);assert.ok(h.document.querySelector('.escala-person-group.rest'));
 await clickText(h,'Resumo por dia');await h.change('[aria-label="Semana exibida"]','2026-11-02');await h.change('.escala-availability-head select','2026-11-02');await showRoles(h);assert.equal(h.document.querySelectorAll('.escala-person-group.holiday-rest li').length,30);assert.equal(h.document.querySelectorAll('.escala-person-group.rest').length,0);
 await clickText(h,'Calendário mensal');assert.equal(h.get('[data-escala-day="2026-11-02"]').querySelectorAll('.holiday-rest button').length,10);
 await clickText(h,'Folgas por equipe');assert.ok(h.document.querySelector('.escala-rest-dates .holiday-rest'));assert.ok(h.document.querySelector('.escala-rest-dates .rest'));
 await clickText(h,'Folgas no mês');assert.equal(h.document.querySelectorAll('.escala-month-counts tbody tr').length,30);assert.match(h.get('.escala-month-counts').textContent,/Segundas/);assert.deepEqual([...h.get('.escala-month-counts thead').querySelectorAll('th')].map(t=>t.textContent),['Colaborador','Segundas','Terças','Quartas','Quintas','Sextas','Sábados','Domingos','Total']);await h.change('.escala-count-filters select','ajudante');assert.equal(h.document.querySelectorAll('.escala-month-counts tbody tr').length,20);
 await clickText(h,'Resumo por dia');await clickText(h,'Comparar meses');assert.match(h.get('.escala-dialog').textContent,/Comparar meses por colaborador/);assert.equal(h.document.querySelectorAll('.escala-compare-month').length,2);assert.ok(h.document.querySelector('.escala-compare-month .holiday-rest'));await clickText(h,'Gerar prévia');const next=h.document.querySelectorAll('.escala-compare-month')[1];assert.match(next.textContent,/Prévia · não salva/);assert.equal(next.querySelectorAll('.escala-compare-date:not(.outside-month)').length,31);assert.ok(next.querySelector('.holiday-rest'));assert.equal(h.writes.length,0);assert.equal(h.memory.size,0);assert.deepEqual(h.state,before);h.destroy();
});
test('Escala uses the shared React entry and displays a real monthly calendar without writing on load',async()=>{
 const h=harness();assert.equal(typeof h.globalApi.createEscala,'function');await h.enter('escala-calendar');
 assert.ok(h.document.querySelector('.escala-calendar-actions'));assert.equal(h.document.querySelectorAll('[data-view="escala-trucks"]').length,0);assert.match(h.get('.escala-empty').textContent,/Este mês ainda não tem escala/);assert.equal(h.writes.length,0);assert.ok(h.reads.some(r=>r.name==='escala_state'));h.destroy();
});
test('o comparador preserva um rascunho antigo do segundo mês e confere semanas de segunda a domingo sem gravar',async()=>{
 const state=escalaFixture();state.memberships.slice(0,6).forEach(m=>{m.origin='MANUAL';m.draw_month=null;});state.plan=generateMonth(state,'2026-11-01','november').plan;
 const december={...generateMonth({...state,plan:null,rotation_history:state.plan.days},'2026-12-01','december').plan,id:'december',revision:2,algorithm_version:'escala-weekly-4-fair-rest'};
 for(const day of december.days)if(day.date>='2026-12-14'&&new Date(day.date+'T12:00:00Z').getUTCDay()===0)day.duties.forEach(d=>d.mode='ROUTE');
 const key='disb_escala_draft_v1_admin|Matriz Caicó_2026-12-01',memory=new Map([[key,JSON.stringify(december)]]),h=harness({state,memory,rpc:(name,args)=>name==='escala_state'&&args.p_month==='2026-12-01'?{data:{...structuredClone(state),plan:structuredClone(december)},error:null}:undefined});
 await h.enter('escala-calendar');const stored=memory.get(key);await clickText(h,'Comparar meses');await h.change('[aria-label="Colaborador"]','team-3-person-0');const next=h.document.querySelectorAll('.escala-compare-month')[1];assert.match(next.textContent,/Rascunho/);
 for(const row of next.querySelectorAll('.escala-compare-week')){assert.deepEqual([...row.querySelectorAll('.weekday')].map(c=>c.textContent),['Seg','Ter','Qua','Qui','Sex','Sáb','Dom']);assert.equal(row.querySelectorAll('.escala-compare-date').length,7);}
 for(const day of next.querySelectorAll('.escala-compare-date[data-weekday="0"]:not(.outside-month)'))assert.ok(day.classList.contains(day.dataset.date>='2026-12-14'?'available':'rest'));
 assert.match(next.querySelector('[data-week-start="2026-11-30"]').textContent,/2 folgas/);assert.match(next.querySelector('[data-week-start="2026-12-28"]').textContent,/Semana incompleta · 3/);assert.ok(next.querySelectorAll('.escala-compare-week.invalid').length>0);assert.equal(memory.get(key),stored);assert.equal(h.writes.length,0);h.destroy();
});
test('generation is a reviewable local draft and Save sends a revisioned idempotent RPC, then survives reopening',async()=>{
 const h=harness();await h.enter('escala-calendar');await clickText(h,'Sortear folgas');assert.equal(h.writes.length,0);assert.ok(h.memory.size);await clickText(h,'Salvar escala •');
 const save=h.writes.find(w=>w.args.p_action==='MONTH_SAVE');assert.equal(save.args.p_revision,0);assert.ok(save.args.p_request_id);assert.equal(save.args.p_payload.days.length,30);assert.equal(h.state.plan.revision,1);assert.equal(h.memory.size,0);
 h.api.stop();await h.enter('escala-calendar');assert.match(h.get('.escala-statusbar').textContent,/Revisão 1/);h.destroy();
});
test('opening teams, staff, vehicles, holidays, reports and history remains read only',async()=>{
 const h=harness();for(const view of ['escala-teams','escala-staff','escala-holidays','escala-reports','escala-history','escala-settings']){await h.enter(view);assert.ok(h.get('#view-'+view).textContent.includes('Escala'));}assert.equal(h.writes.length,0);h.destroy();
});
test('rascunho recuperado da versão anterior permite sortear novas folgas sem gravar automaticamente',async()=>{
 const state=escalaFixture();state.memberships.slice(0,6).forEach(m=>{m.origin='MANUAL';m.draw_month=null;});state.plan={...generateMonth(state,'2026-11-01','previous').plan,id:'saved-month',revision:3,algorithm_version:'escala-balanced-1'};
 const local=structuredClone(state.plan);local.days[4].manual=true;local.days[4].notes='Ajuste manual a preservar';
 const h=harness({state,memory:new Map([['disb_escala_draft_v1_admin|Matriz Caicó_2026-11-01',JSON.stringify(local)]])});await h.enter('escala-calendar');
 assert.match(h.get('.escala-statusbar').textContent,/alterações não salvas/);
 const redraw=[...h.document.querySelectorAll('button')].find(b=>b.textContent==='Sortear novas folgas');assert.equal(redraw.disabled,false);await clickText(h,'Sortear novas folgas');
 assert.equal(h.document.querySelector('.escala-error')?.textContent||'','');const next=JSON.parse([...h.memory.values()][0]);assert.equal(next.algorithm_version,ALGORITHM);assert.equal(next.days[4].notes,'Ajuste manual a preservar');
 for(const day of next.days)for(const team of state.teams.slice(0,2)){const weekend=[0,6].includes(new Date(day.date+'T12:00:00Z').getUTCDay());assert.equal(day.duties.find(d=>d.team_id===team.id).mode,weekend?'REST':'ROUTE');}
 assert.equal(h.writes.length,0);assert.equal(h.state.plan.algorithm_version,'escala-balanced-1');h.destroy();
});
test('o motivo do bloqueio de sorteio fica visível para consulta e escala protegida',async()=>{
 const state=escalaFixture();state.plan={...generateMonth(state,'2026-11-01','protected').plan,status:'APPROVED'};
 for(const permissions of [['ESCALA_VIEW'],['ESCALA_VIEW','ESCALA_MANAGE']]){const h=harness({state,permissions});await h.enter('escala-calendar');const step=h.document.querySelector('.escala-calendar-actions'),redraw=step.querySelector('button');assert.equal(redraw.disabled,true);assert.match(step.textContent,permissions.includes('ESCALA_MANAGE')?/administrador precisa desbloqueá-la/:/perfil não tem permissão/);assert.equal(h.writes.length,0);h.destroy();}
});
test('approved calendars prevent a redraw and read-only users cannot edit operational records',async()=>{
 const state=escalaFixture();state.plan=generateMonth(state,'2026-11-01','approved').plan;state.plan.status='APPROVED';
 const h=harness({state,permissions:['ESCALA_VIEW']});await h.enter('escala-calendar');const redraw=[...h.document.querySelectorAll('button')].find(b=>b.textContent.includes('Sortear novas folgas'));assert.equal(redraw.disabled,true);await h.enter('escala-staff');const create=[...h.document.querySelectorAll('button')].find(b=>b.textContent==='Cadastrar pessoa');assert.equal(create.disabled,true);h.destroy();
});
test('a save conflict preserves the local calendar for retry and does not pretend it was saved',async()=>{
 const h=harness({rpc:(name,args)=>name==='escala_command'&&args.p_action==='MONTH_SAVE'?{data:null,error:{message:'ESCALA_VERSION_CONFLICT'}}:undefined});await h.enter('escala-calendar');await clickText(h,'Sortear folgas');await clickText(h,'Salvar escala •');assert.ok(h.memory.size);assert.match(h.get('.escala-error').textContent,/Outra pessoa alterou/);assert.equal(h.state.plan,null);h.destroy();
});

test('editing a staff record sends the typed values through the existing unit-scoped RPC',async()=>{
 let saved;
 const h=harness({rpc:(name,args)=>{if(name==='escala_command'&&args.p_action==='STAFF_SAVE'){saved=args;return {data:{id:'new-staff',...args.p_payload,revision:1},error:null};}}});
 await h.enter('escala-staff');await h.click('#view-escala-staff tbody tr:first-child button');
 const labels=[...h.document.querySelectorAll('.escala-record-form label')],name=labels.find(l=>l.textContent.startsWith('Nome completo')).querySelector('input');assert.ok(name.hasAttribute('readonly')||name.hasAttribute('readOnly'));const notes=h.get('.escala-record-form textarea');notes.value='Observação operacional';notes.dispatchEvent(new h.window.Event('input',{bubbles:true}));await h.settle();
 h.get('.escala-record-form').dispatchEvent(new h.window.Event('submit',{bubbles:true,cancelable:true}));await h.settle();
 assert.equal(saved.p_payload.notes,'Observação operacional');assert.equal(saved.p_id,h.state.staff[0].id);assert.equal(saved.p_unit,'Matriz Caicó');assert.ok(saved.p_request_id);h.destroy();
});

test('funcionários aparecem sem importação manual e podem ser filtrados por nome e área',async()=>{
 const state=escalaFixture();state.staff[0].area='Entrega';state.staff[1].area='Armazém';
 const h=harness({state});await h.enter('escala-staff');assert.match(h.get('#view-escala-staff').textContent,/aparecem automaticamente/);
 assert.ok(![...h.document.querySelectorAll('#view-escala-staff button')].some(b=>b.textContent==='Vincular pessoas'));
 await h.input('#view-escala-staff input[type="search"]',state.staff[0].name);assert.equal(h.document.querySelectorAll('#view-escala-staff tbody tr').length,1);assert.match(h.get('#view-escala-staff tbody').textContent,new RegExp(state.staff[0].name));
 await h.input('#view-escala-staff input[type="search"]','');await h.change('#view-escala-staff .escala-form-grid select','Armazém');assert.equal(h.document.querySelectorAll('#view-escala-staff tbody tr').length,1);assert.match(h.get('#view-escala-staff tbody').textContent,/Armazém/);assert.equal(h.writes.length,0);h.destroy();
});

test('funcionários inativos ficam disponíveis no filtro próprio sem se misturar à equipe atual',async()=>{
 const state=escalaFixture();state.staff[0].status='INACTIVE';const h=harness({state});await h.enter('escala-staff');assert.equal(h.document.querySelectorAll('#view-escala-staff tbody tr').length,state.staff.length-1);
 await h.change('#view-escala-staff .escala-form-grid label:last-child select','INACTIVE');assert.equal(h.document.querySelectorAll('#view-escala-staff tbody tr').length,1);assert.match(h.get('#view-escala-staff tbody').textContent,/Inativo/);assert.equal(h.writes.length,0);h.destroy();
});

test('o resumo diário tem cores, pesquisa e navegação de meses sem gravar',async()=>{
 const state=escalaFixture();state.trucks=[];state.plan=generateMonth(state,'2026-11-01','people').plan;const h=harness({state});await h.enter('escala-calendar');await showRoles(h);assert.equal(h.document.querySelectorAll('.escala-daily-card').length,7);assert.ok(h.document.querySelector('.escala-person-group.available'));assert.ok(h.document.querySelector('.escala-person-group.rest'));assert.equal(h.document.querySelectorAll('.escala-side').length,0);await h.change('[aria-label="Semana exibida"]','2026-11-30');assert.equal(h.document.querySelectorAll('.escala-daily-card').length,7);await h.change('[aria-label="Semana exibida"]','2026-11-23');await showRoles(h);await h.input('.escala-availability-head input[type="search"]',state.staff[0].name);for(const card of h.document.querySelectorAll('.escala-daily-card'))assert.equal(card.querySelectorAll('li').length,1);await h.input('.escala-availability-head input[type="search"]','');await clickText(h,'Calendário mensal');assert.equal(h.document.querySelectorAll('[data-escala-day]').length,30);assert.ok(!h.document.querySelector('.escala-tabs').textContent.includes('Caminhões'));await clickText(h,'Próximo mês ›');assert.equal(h.get('input[type="month"]').value,'2026-12');await clickText(h,'‹ Mês anterior');assert.equal(h.get('input[type="month"]').value,'2026-11');assert.equal(h.writes.length,0);h.destroy();
});

test('mês mostra todos os dias, inclusive fevereiro bissexto, mantém a preferência e não grava',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','month-view').plan;const h=harness({state,rpc:(name,args)=>name==='escala_state'?{data:{...structuredClone(state),plan:generateMonth({...state,plan:null},args.p_month,'preview').plan},error:null}:undefined});await h.enter('escala-calendar');await clickText(h,'Mês');assert.equal(h.document.querySelectorAll('.escala-daily-card').length,30);assert.equal(h.document.querySelectorAll('.escala-month-day-blank').length,6);assert.equal(h.document.querySelector('[aria-label="Semana exibida"]'),null);assert.equal(h.document.querySelectorAll('.escala-role-details[open]').length,0);for(const [month,count,steps]of [['2026-12',31,1],['2027-02',28,2],['2028-02',29,12]]){for(let n=0;n<steps;n++)await clickText(h,'Próximo mês ›');assert.equal(h.document.querySelectorAll('.escala-daily-card').length,count);assert.equal([...h.document.querySelectorAll('.escala-daily-card')].at(-1).dataset.date,month+'-'+count);assert.equal(h.get('.escala-period-controls button[aria-pressed="true"]').textContent,'Mês');}await clickText(h,'Semana');assert.equal(h.document.querySelectorAll('.escala-daily-card').length,7);assert.ok(h.document.querySelector('[aria-label="Semana exibida"]'));assert.equal(h.writes.length,0);h.destroy();
});
function dragRest(h,source,target){const data={effectAllowed:'',dropEffect:'',setData(){}};for(const [name,node]of [['dragstart',source],['drop',target]]){const event=new h.window.Event(name,{bubbles:true,cancelable:true});event.dataTransfer=data;node.dispatchEvent(event);if(name==='dragstart')node.dispatchEvent(new h.window.Event('pointercancel',{bubbles:true}));}}
test('arrastar para folga acrescenta apenas a pessoa no destino, salva 3 de folga e 14 disponíveis e abre os avisos',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','board').plan;const before=structuredClone(state.plan),h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-23');await showRoles(h);
 const source=h.get('[data-date="2026-11-24"] [data-role="HELPER"] .rest li button'),one=source.closest('li').dataset.assignmentPerson,target=h.get('[data-date="2026-11-23"] [data-role="HELPER"] .rest li button');dragRest(h,source,target);await h.settle();assert.equal(h.writes.length,1);
 const args=h.writes[0].args,p=args.p_payload;assert.equal(args.p_action,'MONTH_SAVE');assert.equal(args.p_revision,0);assert.ok(args.p_request_id);assert.equal(p.manual,true);assert.match(p.reason,/arraste/);const monday=p.days.find(d=>d.date==='2026-11-23');assert.equal(monday.people.filter(p=>p.person.job==='Ajudante'&&p.mode==='REST').length,3);assert.equal(monday.people.filter(p=>p.person.job==='Ajudante'&&p.mode==='ROUTE').length,14);
 assert.deepEqual(p.days.filter(d=>d.date!=='2026-11-23'),before.days.filter(d=>d.date!=='2026-11-23'));assert.deepEqual(monday.people.filter(a=>a.person.id!==one),before.days.find(d=>d.date==='2026-11-23').people.filter(a=>a.person.id!==one));assert.equal(h.get('[data-date="2026-11-23"] [data-role="HELPER"] .escala-role-count').textContent,'14');assert.equal(h.document.querySelector('.escala-person-move'),null);assert.equal(h.get('.escala-review').hasAttribute('open'),true);assert.match(h.get('.escala-review').textContent,/Há 3 ajudantes/);assert.match(h.get('.escala-review').textContent,/folgas extras/);h.destroy();
});
test('domingo, feriado, outra função e escala aprovada continuam protegidos no arraste direto',async()=>{
 const state=individualState();state.holidays=officialHolidays(2026).map((h,i)=>({...h,id:'h'+i,revision:1}));state.rules.daily_staffing={mode:'REST',weekdays:{},dates:{'2026-11-16':{drivers:2,helpers:3},'2026-11-17':{drivers:2,helpers:4},'2026-11-18':{drivers:2,helpers:3},'2026-11-19':{drivers:2,helpers:3}}};state.plan=generateMonth(state,'2026-11-01','board-guards').plan;const h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-02');await showRoles(h);
 for(const target of ['[data-date="2026-11-08"] [data-role="HELPER"] .rest','[data-date="2026-11-02"] [data-role="HELPER"] .holiday-rest','[data-date="2026-11-04"] [data-role="DRIVER"] .rest']){const source=h.get('[data-date="2026-11-04"] [data-role="HELPER"] .rest li button');dragRest(h,source,h.get(target));await h.settle();assert.equal(h.writes.length,0);}assert.equal(h.document.querySelector('.escala-person-move'),null);h.destroy();
 const approved=structuredClone(state);approved.plan.status='APPROVED';const read=harness({state:approved});await read.enter('escala-calendar');await showRoles(read);assert.equal(read.document.querySelectorAll('.escala-rest-person').length,0);assert.equal(read.document.querySelectorAll('[data-rest-drop-mode]').length,0);assert.equal(read.writes.length,0);read.destroy();
});

test('as duas funções começam fechadas também na semana e podem abrir separadamente sem gravar',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','closed').plan;const h=harness({state});await h.enter('escala-calendar');assert.equal(h.document.querySelectorAll('.escala-role-details[open]').length,0);assert.equal(h.document.querySelectorAll('.escala-daily-card li').length,0);const driver=h.get('.escala-role-details[data-role="DRIVER"]');driver.open=true;driver.dispatchEvent(new h.window.Event('toggle'));await h.settle();assert.equal(driver.querySelectorAll('li').length,10);assert.equal(h.document.querySelectorAll('.escala-role-details[data-role="HELPER"][open]').length,0);assert.equal(h.writes.length,0);h.destroy();
});
test('no mesmo dia é possível dar folga e escalar, com aviso nominal ao deixar só uma folga semanal',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','working-board').plan;const h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-23');await showRoles(h);const monday='[data-date="2026-11-23"] [data-role="HELPER"]',one=h.get(monday+' .available li button').closest('li').dataset.assignmentPerson;
 dragRest(h,h.get(monday+' [data-assignment-person="'+one+'"] button'),h.get(monday+' .rest'));await h.settle();assert.equal(h.writes.length,1);assert.equal(h.get(monday+' .escala-role-count').textContent,'14');
 dragRest(h,h.get(monday+' .rest [data-assignment-person="'+one+'"] button'),h.get(monday+' .available'));await h.settle();assert.equal(h.writes.length,2);assert.equal(h.get(monday+' .escala-role-count').textContent,'15');
 const original=h.get(monday+' .rest li button'),name=original.querySelector('strong').textContent,id=original.closest('li').dataset.assignmentPerson;dragRest(h,original,h.get(monday+' .available'));await h.settle();assert.equal(h.writes.length,3);assert.equal(h.get(monday+' .escala-role-count').textContent,'16');assert.equal(h.get('.escala-review').hasAttribute('open'),true);assert.ok(h.get('.escala-review').textContent.includes(name+': tem apenas 1 folga'));assert.ok(h.messages.some(([message])=>message.includes(name+': tem apenas 1 folga')));assert.match(h.get('.escala-review').textContent,/23\/11\/2026 a 29\/11\/2026/);assert.equal(h.state.plan.days.find(d=>d.date==='2026-11-23').people.find(a=>a.person.id===id).mode,'ROUTE');assert.equal(h.document.querySelector('.escala-person-move'),null);h.destroy();
});

test('navegação de mês, semana, busca e dia ficam juntos na barra superior e filtram sem gravar',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','left-filters').plan;const h=harness({state});await h.enter('escala-calendar');const panel=h.get('.escala-filter-toolbar');for(const selector of ['input[type="month"]','[aria-label="Semana exibida"]','[aria-label="Período de visualização"]','.escala-availability-head input[type="search"]','.escala-availability-head select']){assert.equal(h.document.querySelectorAll(selector).length,1);assert.ok(panel.querySelector(selector));}assert.equal(h.get('.escala-heading').querySelector('input,select,button'),null);assert.equal(h.get('.escala-daily-view').querySelector('.escala-period-controls,.escala-availability-head'),null);await h.change('[aria-label="Semana exibida"]','2026-11-23');await h.change('.escala-filter-toolbar .escala-availability-head select','2026-11-24');assert.equal(h.document.querySelectorAll('.escala-daily-card').length,1);assert.equal(h.get('.escala-daily-card').dataset.date,'2026-11-24');await clickText(h,'Mês');assert.equal(h.document.querySelectorAll('.escala-daily-card').length,30);assert.equal(h.document.querySelector('[aria-label="Semana exibida"]'),null);assert.equal(h.writes.length,0);h.destroy();
});

test('os contadores por função mostram o QLP disponível do dia, descontam folgas e indisponíveis e seguem os filtros nas duas visões',async()=>{
 const state=individualState();state.holidays=officialHolidays(2026).map((h,i)=>({...h,id:'h'+i,revision:1}));state.rules.daily_staffing={mode:'REST',weekdays:{},dates:{'2026-11-16':{drivers:2,helpers:3},'2026-11-17':{drivers:2,helpers:4},'2026-11-18':{drivers:2,helpers:3},'2026-11-19':{drivers:2,helpers:3}}};state.plan=generateMonth(state,'2026-11-01','available-counts').plan;
 const wednesday=state.plan.days.find(d=>d.date==='2026-11-04');for(const role of ['Motorista','Ajudante'])wednesday.people.find(p=>p.person.job===role&&p.mode==='ROUTE').mode='UNAVAILABLE';wednesday.people.find(p=>p.person.job==='Ajudante'&&p.mode==='ROUTE').mode='RESERVE';
 const h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-02');assert.equal(h.document.querySelectorAll('.escala-role-details[open]').length,0);
 const check=(date,expected)=>{const card=h.get('[data-date="'+date+'"]'),counts=expected||['Motorista','Ajudante'].map(role=>state.plan.days.find(d=>d.date===date).people.filter(p=>p.person.job===role&&['ROUTE','RESERVE'].includes(p.mode)).length);assert.deepEqual([...card.querySelectorAll('.escala-role-count')].map(e=>Number(e.textContent)),counts);};
 for(const date of ['2026-11-02','2026-11-03','2026-11-04','2026-11-07','2026-11-08'])check(date);await showRoles(h);
 for(const group of h.document.querySelectorAll('.escala-role-details:not(.escala-fixed-drag)'))assert.equal(Number(group.querySelector('.escala-role-count').textContent),group.querySelectorAll('.available li').length);
 const name=h.get('[data-date="2026-11-04"] [data-role="DRIVER"] .available li strong').textContent;await h.input('.escala-availability-head input[type="search"]',name);check('2026-11-04',[1,0]);await h.input('.escala-availability-head input[type="search"]','');await clickText(h,'Mês');for(const date of ['2026-11-02','2026-11-03','2026-11-04','2026-11-07','2026-11-08'])check(date);assert.equal(h.writes.length,0);h.destroy();
});

test('o mês tem área para acrescentar a primeira folga e mantém só a pessoa alterada se o servidor recusar o salvamento',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','empty-drop').plan;const monday=state.plan.days.find(d=>d.date==='2026-11-23');for(const person of monday.people.filter(p=>p.person.job==='Ajudante'&&p.mode==='REST'))person.mode='ROUTE';const h=harness({state,rpc:(name,args)=>name==='escala_command'&&args.p_action==='MONTH_SAVE'?{data:null,error:{message:'ESCALA_VERSION_CONFLICT'}}:undefined});await h.enter('escala-calendar');await clickText(h,'Mês');await showRoles(h);const role='[data-date="2026-11-23"] [data-role="HELPER"]';assert.equal(h.get(role+' .rest h3 span').textContent,'0');assert.match(h.get(role+' .rest').textContent,/Solte aqui/);const source=h.get(role+' .available li button'),id=source.closest('li').dataset.assignmentPerson;dragRest(h,source,h.get(role+' .rest'));await h.settle();assert.match(h.get('.escala-error').textContent,/Outra pessoa alterou/);assert.equal(h.get(role+' .rest h3 span').textContent,'1');assert.equal(h.state.plan.days.find(d=>d.date==='2026-11-23').people.find(p=>p.person.id===id).mode,'ROUTE');const local=JSON.parse([...h.memory.values()][0]);assert.equal(local.days.find(d=>d.date==='2026-11-23').people.find(p=>p.person.id===id).mode,'REST');assert.equal(h.document.querySelector('.escala-person-move'),null);h.destroy();
});

test('configura motoristas e ajudantes DE FOLGA somente em dias úteis, com exceção por data',async()=>{
 const state=individualState(),h=harness({state});await h.enter('escala-settings');assert.equal(h.writes.length,0);assert.equal(h.document.querySelectorAll('.escala-staffing-settings tbody tr').length,5);await h.input('[aria-label="Motoristas de folga na Segunda-feira"]','2');await h.input('[aria-label="Ajudantes de folga na Segunda-feira"]','4');await h.input('.escala-staffing-add input','2026-12-26');const add=[...h.document.querySelectorAll('.escala-staffing-add button')][0];assert.equal(add.disabled,true);assert.match(h.get('.escala-staffing-settings').textContent,/Escolha uma data de segunda a sexta/);await h.input('.escala-staffing-add input','2026-12-24');await clickText(h,'Adicionar data');await h.input('[aria-label="Motoristas de folga em 2026-12-24"]','0');await h.input('[aria-label="Ajudantes de folga em 2026-12-24"]','3');h.get('.escala-staffing-settings form').dispatchEvent(new h.window.Event('submit',{bubbles:true,cancelable:true}));await h.settle();assert.equal(h.writes.length,1);assert.equal(h.writes[0].args.p_action,'RULES_SAVE');assert.deepEqual(JSON.parse(JSON.stringify(h.writes[0].args.p_payload.daily_staffing)),{mode:'REST',weekdays:{'1':{drivers:2,helpers:4}},dates:{'2026-12-24':{drivers:0,helpers:3}},closed_saturdays:[]});assert.equal(h.get('[aria-label="Motoristas de folga na Segunda-feira"]').value,'2');assert.equal(h.document.querySelector('[aria-label="Motoristas de folga na Sábado"]'),null);h.destroy();
});

test('metas antigas de disponíveis são exibidas como folgas para revisão sem gravar durante a consulta',async()=>{const state=individualState();state.rules.daily_staffing={weekdays:{'1':{drivers:8,helpers:13},'6':{drivers:4}},dates:{'2026-12-26':{helpers:7}}};const h=harness({state});await h.enter('escala-settings');assert.equal(h.get('[aria-label="Motoristas de folga na Segunda-feira"]').value,'2');assert.equal(h.get('[aria-label="Ajudantes de folga na Segunda-feira"]').value,'4');assert.equal(h.document.querySelectorAll('.escala-staffing-settings tbody tr').length,5);assert.equal(h.writes.length,0);h.destroy();});

test('salva e remove sábado sem operação preservando metas e o fechamento do mês seguinte',async()=>{
 const state=individualState(),goals={mode:'REST',weekdays:{'1':{drivers:2,helpers:4},'2':{drivers:0,helpers:0}},dates:{'2026-12-24':{drivers:0,helpers:3}},closed_saturdays:['2026-12-26']};state.plan=generateMonth(state,'2026-12-01','saved-before-closure').plan;state.rules.daily_staffing=structuredClone(goals);const h=harness({state}),save=async()=>{h.get('.escala-staffing-settings form').dispatchEvent(new h.window.Event('submit',{bubbles:true,cancelable:true}));await h.settle();};await h.enter('escala-settings');assert.equal(h.writes.length,0);
 const saturday=h.document.querySelectorAll('.escala-staffing-add input')[1];saturday.value='2026-11-27';saturday.dispatchEvent(new h.window.Event('input',{bubbles:true}));await h.settle();assert.equal([...h.document.querySelectorAll('.escala-staffing-add button')].find(b=>b.textContent==='Adicionar sábado').disabled,true);saturday.value='2026-11-28';saturday.dispatchEvent(new h.window.Event('input',{bubbles:true}));await h.settle();await clickText(h,'Adicionar sábado');await save();
 const added={...goals,closed_saturdays:['2026-11-28','2026-12-26']};assert.deepEqual(h.writes[0].args.p_payload.daily_staffing,added);assert.deepEqual(JSON.parse(JSON.stringify(h.state.rules.daily_staffing)),added);assert.ok(h.document.querySelector('[aria-label="Remover sábado sem operação de 2026-11-28"]'));assert.equal(h.get('[aria-label="Ajudantes de folga em 2026-12-24"]').value,'3');
 await clickText(h,'Remover sábado sem operação de 2026-11-28');await save();assert.deepEqual(h.writes[1].args.p_payload.daily_staffing,goals);assert.deepEqual(JSON.parse(JSON.stringify(h.state.rules.daily_staffing)),goals);assert.equal(h.document.querySelector('[aria-label="Remover sábado sem operação de 2026-11-28"]'),null);assert.ok(h.document.querySelector('[aria-label="Remover sábado sem operação de 2026-12-26"]'));
 await h.enter('escala-calendar');await clickText(h,'Próximo mês ›');await clickText(h,'Sortear folgas a partir de 14/12');await h.change('[aria-label="Semana exibida"]','2026-12-21');await showRoles(h);const closed=h.get('[data-date="2026-12-26"]');assert.deepEqual([...closed.querySelectorAll('.escala-role-count')].map(n=>Number(n.textContent)),[0,0]);assert.equal(closed.querySelectorAll('.rest li').length,27);assert.equal(closed.querySelectorAll('.available li').length,0);assert.equal(h.writes.length,2);assert.ok(h.writes.every(w=>w.args.p_action==='RULES_SAVE'));h.destroy();
});

test('novo sorteio mantém remanejamentos manuais sem oferecer desmarcar a preservação',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','manual-every-day').plan;state.plan.days.forEach(d=>d.manual=true);const before=state.plan.days.flatMap(d=>d.people.filter(p=>p.person.job==='Ajudante'&&p.mode==='REST').map(p=>d.date+'|'+p.person.id)),h=harness({state});await h.enter('escala-calendar');assert.equal(h.document.querySelector('.escala-redraw-choice input'),null);await clickText(h,'Sortear novas folgas');assert.match(h.get('.escala-notice').textContent,/remanejamentos manuais nos dias de operação foram mantidos/);await clickText(h,'Salvar escala •');const next=h.writes.find(w=>w.args.p_action==='MONTH_SAVE').args.p_payload.days.flatMap(d=>d.people.filter(p=>p.person.job==='Ajudante'&&p.mode==='REST').map(p=>d.date+'|'+p.person.id));assert.deepEqual(next,before);assert.equal(h.state.teams.length,2);h.destroy();
});

test('limpa apenas o rascunho editável do mês, recupera a limpeza e só permite salvar após novo sorteio',async()=>{
 const state=individualState();state.plan={...generateMonth(state,'2026-11-01','draft-to-clear').plan,id:'saved-month',revision:3};state.plan.days[1].locked=true;const before=structuredClone(state.plan),h=harness({state});await h.enter('escala-calendar');await clickText(h,'Limpar rascunho do mês');assert.equal(h.writes.length,0);assert.ok(h.document.querySelector('.escala-cleared-draft'));const local=JSON.parse([...h.memory.values()][0]);assert.equal(local.cleared,true);assert.equal(local.plan.id,'saved-month');assert.equal(local.plan.revision,3);assert.deepEqual(local.plan.days[1],before.days[1]);assert.ok(local.plan.days[2].people.every(p=>p.fixed_team_id||p.completed));assert.equal([...h.document.querySelectorAll('button')].find(b=>b.textContent==='Salvar escala •').disabled,true);assert.deepEqual(h.state.plan,before);const memory=h.memory;h.destroy();
 const recovered=harness({state,memory});await recovered.enter('escala-calendar');assert.ok(recovered.document.querySelector('.escala-cleared-draft'));assert.equal(recovered.writes.length,0);await clickText(recovered,'Sortear folgas');assert.equal(recovered.document.querySelector('.escala-cleared-draft'),null);const next=JSON.parse([...memory.values()][0]);assert.equal(next.cleared,undefined);assert.ok(next.days.every(d=>d.people.length===27));assert.deepEqual(next.days[1],before.days[1]);await clickText(recovered,'Salvar escala •');assert.equal(recovered.writes[0].args.p_revision,3);assert.equal(recovered.writes[0].args.p_payload.generated,true);recovered.destroy();
});

test('limpeza exige confirmação e não está disponível para consulta nem para escala aprovada',async()=>{const state=individualState();state.plan=generateMonth(state,'2026-11-01','protected').plan;let h=harness({state,confirm:()=>false});await h.enter('escala-calendar');await clickText(h,'Limpar rascunho do mês');assert.equal(h.document.querySelector('.escala-cleared-draft'),null);assert.equal(h.memory.size,0);h.destroy();h=harness({state,permissions:['ESCALA_VIEW']});await h.enter('escala-calendar');assert.ok(!h.get('.escala-planner-toolbar').textContent.includes('Limpar rascunho do mês'));h.destroy();state.plan.status='APPROVED';h=harness({state});await h.enter('escala-calendar');assert.ok(!h.get('.escala-planner-toolbar').textContent.includes('Limpar rascunho do mês'));h.destroy();});

for(const unit of ['Matriz Caicó','Filial Pau dos Ferros'])test('consulta o resumo e baixa o PDF do sorteio antes de salvar em '+unit,async()=>{
 const state=individualState(),h=harness({state,context:{unit},pdfLibrary:PDFLib});await h.enter('escala-calendar');
 await clickText(h,'Sortear folgas');const local=[...h.memory.values()][0];assert.ok(local);assert.equal(h.state.plan,null);
 await clickText(h,'Ver resumo e relatórios');assert.match(h.get('.escala-dialog').textContent,/Rascunho não salvo/);assert.ok(h.document.querySelector('.escala-dialog .escala-balance-view'));
 await h.change('.escala-dialog [aria-label="Período do PDF"]','monthly-grid');await clickText(h,'Baixar PDF para divulgação');for(let n=0;n<15&&!h.downloads.length;n++)await h.settle();assert.equal(h.downloads.length,1);const pdf=await PDFLib.PDFDocument.load(await h.downloads[0].blob.arrayBuffer());assert.equal(pdf.getPageCount(),1);
 assert.equal(h.writes.length,0);assert.equal([...h.memory.values()][0],local);await clickText(h,'Fechar janela');assert.equal(h.document.querySelector('.escala-dialog'),null);assert.match(h.get('.escala-calendar-actions').textContent,/Salvar escala •/);
 await h.enter('escala-reports');assert.match(h.get('.escala-share-pdf').textContent,/Rascunho não salvo/);assert.equal([...h.memory.values()][0],local);assert.equal(h.writes.length,0);h.destroy();
});
test('a prévia usa o rascunho em tela mesmo se o aparelho não puder guardá-lo',async()=>{
 const memory=new Map();memory.set=()=>{throw Error('Storage unavailable');};const h=harness({state:individualState(),memory});await h.enter('escala-calendar');await clickText(h,'Sortear folgas');assert.equal(h.memory.size,0);await clickText(h,'Ver resumo e relatórios');assert.ok(h.document.querySelector('.escala-dialog .escala-balance-view'));assert.equal(h.get('.escala-dialog .escala-share-pdf button').disabled,false);assert.equal(h.writes.length,0);h.destroy();
});

test('sorteio inviável por feriado mantém o rascunho e pede ajustes por data em vez de exceder metas',async()=>{const state=individualState();state.plan=generateMonth(state,'2026-11-01','before-holiday').plan;state.holidays.push({id:'closed-friday',date:'2026-11-20',name:'Feriado',kind:'NATIONAL',enabled:true,operates:false,previous_saturday:true,confirmed:true,revision:1});const before=structuredClone(state.plan),h=harness({state});await h.enter('escala-calendar');await clickText(h,'Sortear novas folgas');assert.match(h.get('.escala-dialog').textContent,/Ajustes para datas específicas/);assert.match(h.get('.escala-dialog').textContent,/16\/11\/2026/);assert.equal(h.memory.size,0);assert.equal(h.writes.length,0);assert.deepEqual(h.state.plan,before);const save=[...h.document.querySelectorAll('.escala-app button')].find(b=>b.textContent.trim()==='Salvar escala');assert.ok(save.disabled);assert.ok(h.document.querySelector('.escala-daily-view'));h.destroy();});

test('a proposta de Natal não grava na prévia; aplicar salva exceções, não a escala',async()=>{
 const state=individualState();
 const drivers=state.staff.filter(p=>p.job==='Motorista'),helpers=state.staff.filter(p=>p.job==='Ajudante');
 state.teams=[];state.memberships=[];state.staff=[...drivers,{...drivers[0],id:'motorista-extra'},...helpers.slice(0,14)];
 state.plan={...generateMonth(state,'2026-12-01','saved-december').plan,id:'saved-month',revision:3};
 const saved=structuredClone(state.plan);
 state.rules.daily_staffing={mode:'REST',weekdays:Object.fromEntries([1,2,3,4,5].map(d=>[String(d),{drivers:2,helpers:4}])),dates:{},closed_saturdays:['2027-01-02']};
 state.holidays=[...officialHolidays(2026),...officialHolidays(2027)].map((h,i)=>({...h,id:'h'+i,revision:1}));
 const h=harness({state});await h.enter('escala-calendar');
 await clickText(h,'Próximo mês');
 await clickText(h,'Sortear folgas a partir de 14/12');
 assert.match(h.get('.escala-dialog').textContent,/Diferença/);
 const differences=[...h.get('.escala-dialog').querySelectorAll('tbody tr')].map(row=>Number(row.lastElementChild.textContent));
 assert.ok(differences.some(n=>n>0));assert.ok(differences.some(n=>n<0));
 assert.equal(h.writes.length,0);
 await clickText(h,'Cancelar');assert.equal(h.writes.length,0);
 await clickText(h,'Sortear folgas a partir de 14/12');await clickText(h,'Aplicar ajuste e recalcular');
 assert.deepEqual(h.writes.map(w=>w.args.p_action),['RULES_SAVE']);
 assert.ok(Object.keys(h.state.rules.daily_staffing.dates).every(d=>d>='2026-12-21'&&d<='2026-12-24'),JSON.stringify(h.state.rules.daily_staffing.dates));
 assert.ok(h.memory.size);
 assert.deepEqual(h.state.plan,saved);
 await clickText(h,'Salvar escala •');
 assert.deepEqual(h.writes.map(w=>w.args.p_action),['RULES_SAVE','MONTH_SAVE']);
 assert.equal(h.state.plan.month,'2026-12-01');
 assert.deepEqual(h.writes[1].args.p_payload.days.slice(0,13),saved.days.slice(0,13));
 h.destroy();
});

for(const unit of ['Matriz Caicó','Filial Pau dos Ferros'])test('recupera dias salvos de 1 a 13 e abre a semana do primeiro sorteio em '+unit,async()=>{
 const state=individualState(),month='2026-12-01';
 state.plan={...generateMonth(state,month,'december-saved').plan,id:'saved-month',revision:3};
 const baseline=structuredClone(state.plan.days.slice(0,13)),stale=structuredClone(state.plan);
 stale.days[6].notes='Versão antiga deste aparelho';
 stale.days[6].people.find(p=>p.mode==='ROUTE').mode='REST';
 const key='disb_escala_draft_v1_admin|'+unit+'_'+month,memory=new Map([[key,JSON.stringify(stale)]]);
 const h=harness({state,memory,context:{unit}});
 try {
  await h.enter('escala-calendar');
  await clickText(h,'Próximo mês');
  assert.match(h.get('.escala-calendar-actions').textContent,/14 a 31\/12/);
  assert.deepEqual(JSON.parse(memory.get(key)).days.slice(0,13),baseline);
  await clickText(h,'Sortear folgas a partir de 14/12');
  assert.equal(h.get('[aria-label="Semana exibida"]').value,'2026-12-14');
  assert.deepEqual(JSON.parse(memory.get(key)).days.slice(0,13),baseline);
  assert.equal(h.writes.length,0);
  await clickText(h,'Salvar escala •');
  assert.deepEqual(JSON.parse(JSON.stringify(h.writes[0].args.p_payload.days.slice(0,13))),baseline);
 } finally {h.destroy();}
});

test('Relatórios e resumo antes de salvar oferecem apenas semanas do sorteio de dezembro',async()=>{
 const state=individualState();
 state.plan={...generateMonth(state,'2026-12-01','draft-for-reports').plan,id:'saved-month',revision:3};
 const h=harness({state});
 try{
  await h.enter('escala-calendar');await clickText(h,'Próximo mês');await clickText(h,'Ver resumo e relatórios');
  const assertReport=async()=>{
   assert.match(h.get('.escala-share-pdf').textContent,/Sorteio de 14 a 31\/12/);
   await h.change('[aria-label="Período do PDF"]','week');
   assert.deepEqual([...h.get('[aria-label="Semana do PDF"]').options].map(o=>o.value),['2026-12-14','2026-12-21','2026-12-28']);
   assert.match(h.get('.escala-balance-view thead').textContent,/Segundas de 14 a 31\/12/);
  };
  await assertReport();
  await clickText(h,'Fechar janela');await h.enter('escala-reports');await assertReport();
  assert.equal(h.writes.length,0);
 }finally{h.destroy();}
});

test('arrastar a equipe fixa inteira salva suas situações somente na data e mantém a revisão visível',async()=>{
 const state=individualState();state.plan=generateMonth(state,'2026-11-01','fixed-board').plan;
 const h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]','2026-11-23');await showRoles(h);
 const sat='[data-date="2026-11-28"]',source=h.get(sat+' .escala-fixed-drag button'),target=h.get(sat+' [data-rest-drop-role="TEAM"][data-rest-drop-mode="ROUTE"]');
 dragRest(h,source,target);await h.settle();assert.equal(h.writes.length,1);
 const month=h.writes[0].args.p_payload,date='2026-11-28',edited=month.days.find(d=>d.date===date);
 assert.equal(month.manual,true);assert.equal(edited.people.filter(p=>p.fixed_team_id&&p.manual&&p.mode==='ROUTE').length,3);
 assert.equal(month.days.filter(d=>d.date!==date).flatMap(d=>d.people).filter(p=>p.manual).length,0);
 assert.match(h.get('.escala-individual-actions').textContent,/Rascunho salvo · revisão 1/);
 assert.match(h.get('.escala-review').textContent,/apenas 1 folga/);
 h.destroy();
});
test('Filial pode gerar e salvar o sorteio de Natal com pendências sem alterar limites',async()=>{
 const state=individualState(),drivers=state.staff.filter(p=>p.job==='Motorista'),helpers=state.staff.filter(p=>p.job==='Ajudante');
 state.teams=[];state.memberships=[];state.staff=[...drivers,{...drivers[0],id:'motorista-extra'},...helpers.slice(0,14)];
 state.plan={...generateMonth(state,'2026-12-01','existing-december').plan,id:'saved-month',revision:16};
 const savedPrefix=structuredClone(state.plan.days.slice(0,13));
 state.rules.daily_staffing={mode:'REST',weekdays:Object.fromEntries([1,2,3,4,5].map(d=>[String(d),{drivers:2,helpers:4}])),dates:{},closed_saturdays:['2027-01-02']};
 state.holidays=[...officialHolidays(2026),...officialHolidays(2027)].map((h,i)=>({...h,id:'h'+i,revision:1}));
 const h=harness({state,unit:'Filial Pau dos Ferros'});
 await h.enter('escala-calendar');await clickText(h,'Próximo mês');await clickText(h,'Sortear folgas a partir de 14/12');
 await clickText(h,'Manter limites e gerar rascunho');
 assert.equal(h.get('.escala-review').hasAttribute('open'),true);
 assert.match(h.get('.escala-individual-actions').textContent,/alterações não salvas/);
 assert.equal(h.writes.length,0);
 await clickText(h,'Salvar escala •');
 assert.deepEqual(h.writes.map(w=>w.args.p_action),['MONTH_SAVE']);
 assert.deepEqual(h.state.rules.daily_staffing,state.rules.daily_staffing);
 assert.deepEqual(h.state.plan.days.slice(0,13),savedPrefix);
 assert.match(h.get('.escala-individual-actions').textContent,/Rascunho salvo · revisão 17/);
 h.destroy();
});

test('programa intermitentes dentro das abas regulares, mantendo amarelo e fora do sorteio',async()=>{
 const state=individualState(),date='2026-11-23';
 state.plan={...generateMonth(state,'2026-11-01','intermit-board').plan,id:'saved-month',revision:16};
 state.intermittent={people:[{id:'intermit-driver',name:'Motorista de teste',role:'DRIVER',starts_on:'2026-11-01'},{id:'intermit-helper',name:'Ajudante de teste',role:'HELPER',starts_on:'2026-11-01'}],assignments:[]};
 const h=harness({state});await h.enter('escala-calendar');await h.change('[aria-label="Semana exibida"]',date);await showRoles(h);
 const card='[data-date="'+date+'"] ',groups=[...h.get(card.trim()).querySelectorAll('.escala-role-details:not(.escala-fixed-drag)')];
 assert.deepEqual(groups.map(d=>d.dataset.role),['DRIVER','HELPER']);
 const src=h.get(card+'[data-role="DRIVER"] .unassigned button.escala-intermittent-person');
 dragRest(h,src,h.get(card+'[data-role="HELPER"] .rest'));await h.settle();assert.equal(h.writes.length,0);
 dragRest(h,src,h.get(card+'[data-role="DRIVER"] .available'));await h.settle();
 assert.match(h.get(card+'[data-role="DRIVER"] .available').textContent,/Motorista de teste/);
 assert.deepEqual(h.state.plan,state.plan);
 const intermitWrite=h.writes.find(w=>w.name==='escala_intermitente_save');assert.equal(intermitWrite?.args.p_mode,'ROUTE');
 assert.match(h.get(card+'[data-role="DRIVER"] .available button.escala-intermittent-person').textContent,/Motorista de teste/);
 await clickText(h,'Sortear novas folgas');await clickText(h,'Salvar escala •');
 const draw=h.writes.find(w=>w.args.p_action==='MONTH_SAVE');
 assert.equal(draw.args.p_payload.days.flatMap(d=>d.people).some(p=>p.person.id.startsWith('intermit-')),false);
 assert.equal(h.state.intermittent.assignments[0].mode,'ROUTE');
 h.destroy();
});
