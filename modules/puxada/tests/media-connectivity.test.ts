import {it,expect,vi,afterEach} from 'vitest';import 'fake-indexeddb/auto';
import {TripStore,MemoryPersistence} from '../src/lib/offline';import type {TripSnapshot} from '../src/lib/core';
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
it('foto e PDF persistem ao reabrir, repetem o mesmo clientId após resposta perdida e saem da fila só após confirmação',async()=>{
 const connection={onLine:false};vi.stubGlobal('navigator',connection);let {mediaQueue}=await import('../src/components/mediaQueue');const user=crypto.randomUUID();mediaQueue.configure(user);
 await mediaQueue.add(user,'trip',[new File([new Uint8Array([255,216,255,0])],'foto.jpg',{type:'image/jpeg'})]);await mediaQueue.add(user,'trip',[new File(['%PDF-1.4'],'nota.pdf',{type:'application/pdf'})],'invoice','123');
 const saved=await mediaQueue.list(user);expect(saved).toHaveLength(2);vi.resetModules();({mediaQueue}=await import('../src/components/mediaQueue'));mediaQueue.configure(user);
 const confirmed=new Set<string>(),attempted:any[]=[];const fetcher=vi.fn(async(url:string,options:any)=>{const form=options.body as FormData,id=String(form.get('clientId'));attempted.push({url,id,bytes:await (form.get('file') as Blob).text(),number:form.get('number')});if(!confirmed.has(id)){confirmed.add(id);throw new TypeError('Resposta perdida após gravação');}return Response.json({saved:true,id:crypto.randomUUID()});});vi.stubGlobal('fetch',fetcher);connection.onLine=true;
 await mediaQueue.sync(user);expect((await mediaQueue.list(user)).every(row=>row.status==='FAILED')).toBe(true);await mediaQueue.sync(user);expect(await mediaQueue.list(user)).toEqual([]);expect(confirmed.size).toBe(2);expect(attempted).toHaveLength(4);expect(new Set(attempted.map(row=>row.id))).toEqual(new Set(saved.map(row=>row.id)));expect(attempted.filter(row=>row.url.endsWith('/invoices')).every(row=>row.number==='123')).toBe(true);
});
it('envio lento de arquivo não segura a gravação de uma etapa na fila operacional',async()=>{
 const connection={onLine:false};vi.stubGlobal('navigator',connection);const {mediaQueue}=await import('../src/components/mediaQueue');const owner=crypto.randomUUID();mediaQueue.configure(owner);await mediaQueue.add(owner,'trip',[new File(['photo'],'foto.jpg')]);
 let release!:(value:Response)=>void,called=false;vi.stubGlobal('fetch',vi.fn(()=>{called=true;return new Promise<Response>(resolve=>release=resolve);}));connection.onLine=true;const upload=mediaQueue.sync(owner);
 for(let i=0;!called&&i<50;i++)await new Promise(resolve=>setTimeout(resolve,0));expect(called).toBe(true);
 const state={id:'trip',revision:1,status:'IN_PROGRESS',operatorUserId:owner,driver1Id:'driver',driver1Name:'Motorista',steps:[{key:'START_TRIP',order:10,executor:1},{key:'ARRIVE_FACTORY',order:20,executor:1}],events:[{stageKey:'START_TRIP',order:10}],occurrences:[],checklists:[],attachments:[],invoices:[],nextStep:{key:'ARRIVE_FACTORY',responsibleUserId:owner},checklistRequired:false} as unknown as TripSnapshot;
 const store=new TripStore(new MemoryPersistence(),{load:async()=>state,send:async()=>{throw Error('Not needed');}},()=>true);await store.configure(owner);await store.load('trip');const entry=await store.enqueue('trip',{kind:'RECORD_STEP',stageKey:'ARRIVE_FACTORY',location:null,locationStatus:'Unavailable'});expect(store.pending('trip')[0].commandId).toBe(entry.commandId);expect(store.getSnapshot('trip')!.pendingCompletion).toBe(true);
 release(Response.json({saved:true,id:crypto.randomUUID()}));await upload;expect(await mediaQueue.list(owner)).toEqual([]);
});
