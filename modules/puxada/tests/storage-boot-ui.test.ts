import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {parseHTML} from 'linkedom';
import {act,createElement} from 'react';
import {createRoot,type Root} from 'react-dom/client';
const controls=vi.hoisted(()=>({configure:vi.fn(),get:vi.fn()}));
vi.mock('../src/lib/api',async importOriginal=>({...await importOriginal<typeof import('../src/lib/api')>(),api:{get:controls.get}}));
vi.mock('../src/lib/offline',()=>({tripStore:{configure:controls.configure,subscribe:()=>()=>{},listSnapshots:()=>[],sync:async()=>{}}}));
vi.mock('../src/lib/tracks',()=>({trackQueue:{configure:()=>{},sync:async()=>{}}}));
vi.mock('../src/components/mediaQueue',()=>({mediaQueue:{configure:()=>{},sync:async()=>{}}}));
vi.mock('../src/components/RouteMap',()=>({RouteMap:()=>null}));
vi.mock('../src/components/Dashboard',()=>({Dashboard:()=>null}));
vi.mock('../src/components/GoalSettings',()=>({GoalSettings:()=>null}));
import App from '../src/App';

let root:Root|null=null,container:HTMLElement;
beforeEach(()=>{
  vi.clearAllMocks();
  const {window}=parseHTML('<html><body><div id="test"></div></body></html>');
  vi.stubGlobal('window',window);vi.stubGlobal('document',window.document);vi.stubGlobal('navigator',{onLine:true});
  vi.stubGlobal('HTMLElement',window.HTMLElement);vi.stubGlobal('Node',window.Node);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('location',{hash:'',origin:'https://test.local'});
  const storage=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key)||null,setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)});
  container=window.document.getElementById('test') as unknown as HTMLElement;
  controls.get.mockImplementation(async(path:string)=>{
    if(path==='/auth/session')return {user:{id:'plate-owner',username:'ABC1D23',name:'ABC1D23',role:'VEHICLE',unitIds:['unit'],active:true}};
    if(path==='/catalog')return {units:[{id:'unit',name:'Matriz'}],users:[],vehicles:[],factories:[],settings:{operationMode:'VEHICLE'},questions:[]};
    return [];
  });
});
afterEach(async()=>{if(root)await act(async()=>root?.unmount());root=null;vi.unstubAllGlobals();});
async function until(check:()=>boolean){for(let attempt=0;attempt<50;attempt++){if(check())return;await act(async()=>{await new Promise(resolve=>setTimeout(resolve,5));});}expect(check()).toBe(true);}

it('falha de IndexedDB mostra erro acionável e retry inicializa novamente sem liberar gravação volátil',async()=>{
  let attempts=0;controls.configure.mockImplementation(async(owner:string|null)=>{if(owner&&attempts++===0)throw new Error('O armazenamento foi bloqueado pelo navegador.');});
  root=createRoot(container);await act(async()=>root!.render(createElement(App)));
  await until(()=>container.textContent?.includes('Não foi possível abrir o armazenamento do aparelho')===true);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('O armazenamento foi bloqueado');
  expect(container.textContent).not.toContain('Carregando sua operação');expect(container.querySelector('.app-shell')).toBeNull();
  expect(container.textContent).not.toContain('Registro salvo');
  const retry=[...container.querySelectorAll('button')].find(button=>button.textContent==='Tentar novamente')!;
  await act(async()=>retry.dispatchEvent(new window.Event('click',{bubbles:true})));
  await until(()=>container.querySelector('.app-shell')!==null);
  expect(controls.configure.mock.calls.filter(([owner])=>owner==='plate-owner')).toHaveLength(2);
  expect(container.textContent).toContain('Carreta ABC1D23');
  expect(JSON.parse(localStorage.getItem('disb.puxada.catalog.plate-owner')!).units[0].name).toBe('Matriz');
});
