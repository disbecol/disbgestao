import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {parseHTML} from 'linkedom';
import {act,createElement} from 'react';
import {createRoot,type Root} from 'react-dom/client';

const controls=vi.hoisted(()=>({begin:vi.fn(),complete:vi.fn(),capture:vi.fn(),sync:vi.fn(),trip:null as any}));
vi.mock('../src/lib/useTrip',()=>({useTrip:()=>({state:controls.trip,pending:[],loading:false,error:null,refresh:vi.fn(),beginLocationCommand:controls.begin,completeLocationCommand:controls.complete,sync:controls.sync})}));
vi.mock('../src/lib/gps',()=>({captureLocation:controls.capture}));
vi.mock('../src/lib/offline',()=>({tripStore:{retry:vi.fn(),discard:vi.fn()}}));
vi.mock('../src/lib/tracks',()=>({trackQueue:{add:vi.fn()}}));
vi.mock('../src/components/mediaQueue',()=>({mediaQueue:{list:async()=>[],subscribe:()=>()=>{}}}));
vi.mock('../src/components/RouteMap',()=>({RouteMap:()=>null}));
vi.mock('../src/components/Dashboard',()=>({Dashboard:()=>null}));
vi.mock('../src/components/GoalSettings',()=>({GoalSettings:()=>null}));
import {TripDetail} from '../src/App';

let root:Root|null=null,container:HTMLElement;
const user={id:'plate-user',username:'ABC1D23',name:'ABC1D23',role:'VEHICLE' as const,unitIds:['unit'],active:true};
const catalog={units:[],users:[],vehicles:[],factories:[],settings:{},questions:[]};
const entry={commandId:'click-id'};
const unavailable={location:null,locationStatus:'Unavailable'};

beforeEach(()=>{
  vi.clearAllMocks();
  const {window}=parseHTML('<html><body><div id="test"></div></body></html>');
  vi.stubGlobal('window',window);vi.stubGlobal('document',window.document);vi.stubGlobal('navigator',{onLine:true});
  vi.stubGlobal('HTMLElement',window.HTMLElement);vi.stubGlobal('Node',window.Node);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  Object.defineProperty(window.document,'visibilityState',{configurable:true,value:'visible'});
  container=window.document.getElementById('test') as unknown as HTMLElement;
  controls.trip={id:'trip',code:'PUX-1',plate:'ABC1D23',unitName:'Matriz',destination:'Fábrica',type:'PULL',status:'IN_PROGRESS',operatorUserId:user.id,operatorName:user.name,driver1Id:'driver-1',driver1Name:'Motorista 1',driver2Id:'driver-2',driver2Name:'Motorista 2',events:[],steps:[{key:'FACTORY_ARRIVAL',label:'Chegada à fábrica',order:2,executor:1}],nextStep:{key:'FACTORY_ARRIVAL',label:'Chegada à fábrica',responsibleUserId:user.id},occurrences:[],checklists:[],attachments:[],invoices:[]};
  controls.begin.mockResolvedValue(entry);controls.complete.mockResolvedValue(undefined);
  controls.capture.mockImplementation(({signal}:{signal:AbortSignal})=>new Promise(resolve=>{
    if(signal.aborted)resolve(unavailable);else signal.addEventListener('abort',()=>resolve(unavailable),{once:true});
  }));
});
afterEach(async()=>{if(root)await act(async()=>root?.unmount());root=null;vi.useRealTimers();vi.unstubAllGlobals();});
async function mount(){root=createRoot(container);await act(async()=>root!.render(createElement(TripDetail,{id:'trip',user,catalog,onBack:()=>{}})));}
function button(text:string){const found=[...container.querySelectorAll('button')].find(node=>node.textContent?.includes(text));if(!found)throw new Error(`Botão ausente: ${text}`);return found;}
function click(node:Element){node.dispatchEvent(new window.Event('click',{bubbles:true}));}

it('persiste o clique antes de abrir GPS e ignora dois cliques no mesmo instante',async()=>{
  let persisted!:(value:typeof entry)=>void;controls.begin.mockImplementation(()=>new Promise(resolve=>{persisted=resolve;}));
  await mount();const register=button('Registrar chegada à fábrica');
  await act(async()=>{click(register);click(register);});
  expect(controls.begin).toHaveBeenCalledTimes(1);expect(controls.capture).not.toHaveBeenCalled();
  expect(controls.begin.mock.calls[0][0]).toMatchObject({kind:'RECORD_STEP',stageKey:'FACTORY_ARRIVAL',occurredAt:expect.any(String)});
  expect(container.textContent).toContain('Salvando registro no aparelho');
  await act(async()=>persisted(entry));
  expect(controls.capture).toHaveBeenCalledTimes(1);expect(container.textContent).toContain('Registro salvo · buscando localização');
  await act(async()=>click(button('Continuar sem GPS')));
  expect(controls.complete).toHaveBeenCalledWith('click-id',unavailable);
  expect(container.textContent).toContain('Registro salvo neste aparelho. A linha do tempo indica quando o servidor confirmar.');
});

it('fechar a viagem durante o GPS finaliza a intenção já salva sem perder ou repetir o clique',async()=>{
  await mount();await act(async()=>click(button('Registrar chegada à fábrica')));
  expect(controls.capture).toHaveBeenCalledTimes(1);const signal=controls.capture.mock.calls[0][0].signal as AbortSignal;
  await act(async()=>{root!.unmount();root=null;});
  expect(signal.aborted).toBe(true);expect(controls.begin).toHaveBeenCalledTimes(1);
  expect(controls.complete).toHaveBeenCalledExactlyOnceWith('click-id',unavailable);
});

it('falha ao salvar no aparelho interrompe o fluxo antes do GPS e não anuncia registro salvo',async()=>{
  controls.begin.mockRejectedValue(new Error('Sem espaço no aparelho.'));
  await mount();await act(async()=>click(button('Registrar chegada à fábrica')));
  expect(controls.capture).not.toHaveBeenCalled();expect(controls.complete).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Sem espaço no aparelho.');
  expect(container.textContent).not.toContain('Registro salvo neste aparelho.');
});

it('ocultar o aplicativo conclui o registro salvo sem continuar buscando GPS em segundo plano',async()=>{
  await mount();await act(async()=>click(button('Registrar chegada à fábrica')));
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
  await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')));
  expect(controls.complete).toHaveBeenCalledExactlyOnceWith('click-id',unavailable);
});

it('exceção imprevista do sensor também libera a intenção para envio sem GPS',async()=>{
  controls.capture.mockImplementation(()=>{throw new Error('Plugin nativo falhou.');});
  await mount();await act(async()=>click(button('Registrar chegada à fábrica')));
  expect(controls.complete).toHaveBeenCalledExactlyOnceWith('click-id',unavailable);
  expect(container.textContent).toContain('Registro salvo neste aparelho.');
});

it('hora registrada é a do clique, anterior à espera do sensor',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-08T10:00:00Z'));
  let respond!:(value:typeof unavailable)=>void;controls.capture.mockImplementation(()=>new Promise(resolve=>{respond=resolve;}));
  await mount();await act(async()=>click(button('Registrar chegada à fábrica')));
  const payload=controls.begin.mock.calls[0][0];expect(payload.occurredAt).toBe('2026-12-08T10:00:00.000Z');
  vi.setSystemTime(new Date('2026-12-08T10:00:10Z'));await act(async()=>respond(unavailable));
  expect(payload.occurredAt).toBe('2026-12-08T10:00:00.000Z');expect(controls.complete).toHaveBeenCalledExactlyOnceWith('click-id',unavailable);
});
