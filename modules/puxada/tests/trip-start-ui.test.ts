import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {parseHTML} from 'linkedom';
import {IDBFactory} from 'fake-indexeddb';
import {act,createElement,useState} from 'react';
import {createRoot,type Root} from 'react-dom/client';
const controls=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),dead:false,receipt:null as any}));
vi.mock('../src/lib/api',async importOriginal=>({...await importOriginal<typeof import('../src/lib/api')>(),api:{get:controls.get,post:controls.post}}));
vi.mock('../src/lib/gps',()=>({captureLocation:async()=>({location:null,locationStatus:'Unavailable'})}));
vi.mock('../src/lib/tracks',()=>({trackQueue:{add:vi.fn()}}));
vi.mock('../src/components/mediaQueue',()=>({mediaQueue:{list:async()=>[],subscribe:()=>()=>{}}}));
vi.mock('../src/components/RouteMap',()=>({RouteMap:()=>null}));
vi.mock('../src/components/Dashboard',()=>({Dashboard:()=>null}));
vi.mock('../src/components/GoalSettings',()=>({GoalSettings:()=>null}));
import {ApiError} from '../src/lib/api';
import {tripStore} from '../src/lib/offline';
import {Operations,TripDetail} from '../src/App';

let root:Root|null=null,container:HTMLElement,user:any,state:any,key:string;
const opened=vi.fn();
const catalog={units:[],users:[],vehicles:[],factories:[],settings:{operationMode:'VEHICLE'},questions:[]};
const database=new IDBFactory();
let ownerNumber=0;
beforeEach(async()=>{
  vi.clearAllMocks();controls.dead=false;controls.receipt=null;
  const {window}=parseHTML('<html><body><div id="test"></div></body></html>');
  vi.stubGlobal('window',window);vi.stubGlobal('document',window.document);vi.stubGlobal('navigator',{onLine:true});
  vi.stubGlobal('HTMLElement',window.HTMLElement);vi.stubGlobal('Node',window.Node);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('indexedDB',database);
  const storage=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(id:string)=>storage.get(id)||null,setItem:(id:string,value:string)=>storage.set(id,value),removeItem:(id:string)=>storage.delete(id)});
  Object.defineProperty(window.document,'visibilityState',{configurable:true,value:'visible'});
  container=window.document.getElementById('test') as unknown as HTMLElement;
  user={id:`start-plate-${++ownerNumber}`,username:'ABC1D23',name:'ABC1D23',role:'VEHICLE',unitIds:['unit'],active:true};
  const stages=[{key:'START_TRIP',label:'Saída para a fábrica',order:1,executor:1},{key:'FACTORY_ARRIVAL',label:'Chegada à fábrica',order:2,executor:1}];
  state={id:'new-trip',code:'PUX-NOVA',unitId:'unit',unitName:'Matriz',plate:'ABC1D23',destination:'Fábrica',carrier:'Disbecol',type:'PULL',status:'IN_PROGRESS',operationMode:'VEHICLE',operatorUserId:user.id,operatorName:user.name,driver1Id:'driver-1',driver1Name:'Motorista 1',driver2Id:'driver-2',driver2Name:'Motorista 2',solo:false,revision:1,workflowVersion:2,steps:stages,events:[{id:'start-event',stageKey:'START_TRIP',label:'Saída para a fábrica',order:1,userId:user.id,userName:user.name,occurredAt:new Date().toISOString(),location:null,locationStatus:'Unavailable'}],nextStep:{...stages[1],responsibleUserId:user.id},occurrences:[],checklists:[],attachments:[],invoices:[],routePoints:[],checklistRequired:false};
  key=`disb.puxada.start.${user.id}.plan`;
  controls.get.mockImplementation(async(path:string)=>{
    if(controls.dead)throw new ApiError('NETWORK','A conexão caiu.',undefined,0);
    if(path.startsWith('/trips?'))return [];
    if(path.startsWith('/plans?'))return [{id:'plan',plate:'ABC1D23',destination:'Fábrica',type:'PULL',status:'PLANNED',operationMode:'VEHICLE',operatorUserId:user.id,driver1Id:'driver-1'}];
    if(path.startsWith('/commands/'))throw new ApiError('NOT_FOUND','Ainda não iniciado.',undefined,404);
    throw new ApiError('NETWORK','A conexão caiu.',undefined,0);
  });
  controls.post.mockImplementation(async(path:string,body:any)=>{
    if(path==='/plans/plan/start'){
      controls.receipt={commandId:body.commandId,tripId:state.id,revision:1,duplicate:false,state};
      controls.dead=true;return controls.receipt;
    }
    throw new ApiError('NETWORK','A conexão caiu.',undefined,0);
  });
  await tripStore.configure(user.id);
});
afterEach(async()=>{if(root)await act(async()=>root?.unmount());root=null;await tripStore.configure(null);vi.restoreAllMocks();vi.unstubAllGlobals();});
function Host(){const [id,setId]=useState<string|null>(null);const onOpen=(next:string)=>{opened(next);setId(next);};return id?createElement(TripDetail,{id,user,catalog,onBack:()=>setId(null)}):createElement(Operations,{user,catalog,onOpen});}
async function mount(){root=createRoot(container);await act(async()=>root!.render(createElement(Host)));}
async function until(check:()=>boolean){for(let attempt=0;attempt<80;attempt++){if(check())return;await act(async()=>{await new Promise(resolve=>setTimeout(resolve,5));});}expect(check()).toBe(true);}
function button(text:string){const found=[...container.querySelectorAll('button')].find(node=>node.textContent?.includes(text));if(!found)throw new Error(`Botão ausente: ${text}`);return found;}
function click(node:Element){node.dispatchEvent(new window.Event('click',{bubbles:true}));}

it('queda após POST de início não impede abrir, registrar a próxima etapa ou reencontrar a viagem após reload',async()=>{
  const accept=tripStore.acceptStartReceipt.bind(tripStore);let allowCommit!:()=>void;
  const commitGate=new Promise<void>(resolve=>{allowCommit=resolve;});
  vi.spyOn(tripStore,'acceptStartReceipt').mockImplementation(async(receipt,id)=>{await commitGate;return accept(receipt,id);});
  await mount();await until(()=>container.textContent?.includes('Iniciar viagem')===true);
  await act(async()=>click(button('Iniciar viagem')));await until(()=>controls.receipt!==null);
  expect(localStorage.getItem(key)).not.toBeNull();expect(opened).not.toHaveBeenCalled();
  await act(async()=>allowCommit());await until(()=>opened.mock.calls.length===1);
  expect(localStorage.getItem(key)).toBeNull();expect(tripStore.getSnapshot(state.id)?.events[0].stageKey).toBe('START_TRIP');
  await until(()=>container.textContent?.includes('Registrar chegada à fábrica')===true);
  expect(controls.get.mock.calls.filter(([path])=>path===`/trips/${state.id}`).length).toBeGreaterThanOrEqual(1);
  await act(async()=>click(button('Registrar chegada à fábrica')));
  await until(()=>tripStore.pending(state.id).some(entry=>entry.command.stageKey==='FACTORY_ARRIVAL'));
  expect(container.textContent).not.toContain('Carregue a viagem com internet antes de continuar.');
  await act(async()=>{root!.unmount();root=null;});await tripStore.configure(null);await tripStore.configure(user.id);
  vi.stubGlobal('navigator',{onLine:false});
  // The HTTP/list cache never contained the new trip; only the committed start receipt did.
  localStorage.setItem(`disb.puxada.trips.${user.id}.mine.{}`, '[]');
  await mount();await until(()=>container.querySelector('.trip-card')!==null);
  expect(container.querySelector('.trip-card')?.textContent).toContain('PUX-NOVA');
  await act(async()=>click(container.querySelector('.trip-card')!));await until(()=>opened.mock.calls.length===2);
  expect(tripStore.getSnapshot(state.id)?.events.some(event=>event.stageKey==='FACTORY_ARRIVAL')).toBe(true);
});

it('erro no armazenamento após início confirmado mantém a chave de recuperação e impede falsa abertura',async()=>{
  vi.spyOn(tripStore,'acceptStartReceipt').mockRejectedValue(new Error('Sem espaço para salvar a viagem no aparelho.'));
  await mount();await until(()=>container.textContent?.includes('Iniciar viagem')===true);
  await act(async()=>click(button('Iniciar viagem')));await until(()=>container.textContent?.includes('Sem espaço para salvar')===true);
  expect(localStorage.getItem(key)).not.toBeNull();expect(opened).not.toHaveBeenCalled();expect(tripStore.getSnapshot(state.id)).toBeNull();
});

it('lista online vazia prevalece sobre snapshot antigo; a mesma viagem permanece acessível na falha offline',async()=>{
  const receipt={commandId:'saved-start',tripId:state.id,revision:1,duplicate:false,state};
  await tripStore.acceptStartReceipt(receipt,'saved-start');
  await mount();await until(()=>container.textContent?.includes('Tudo em dia por aqui')===true);
  expect(container.querySelector('.trip-card')).toBeNull();
  await act(async()=>{root!.unmount();root=null;});
  controls.dead=true;vi.stubGlobal('navigator',{onLine:false});
  await mount();await until(()=>container.querySelector('.trip-card')!==null);
  expect(container.querySelector('.trip-card')?.textContent).toContain('PUX-NOVA');
});
