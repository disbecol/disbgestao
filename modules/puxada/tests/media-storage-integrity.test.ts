import {afterEach,expect,it,vi} from 'vitest';
import 'fake-indexeddb/auto';
import {forceCloseDatabase} from 'fake-indexeddb';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
async function until(predicate:()=>boolean){for(let n=0;n<100&&!predicate();n++)await new Promise(resolve=>setTimeout(resolve,0));expect(predicate()).toBe(true);}

it('seleção de vários anexos aborta por inteiro se faltar espaço no segundo arquivo',async()=>{
 vi.resetModules();vi.stubGlobal('navigator',{onLine:false});const {mediaQueue}=await import('../src/components/mediaQueue'),owner=crypto.randomUUID();mediaQueue.configure(owner);await mediaQueue.list(owner);
 const put=IDBObjectStore.prototype.put;let writes=0;vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:Parameters<IDBObjectStore['put']>){if(this.name==='media'&&++writes===2)throw new DOMException('full','QuotaExceededError');return put.apply(this,args);});
 await expect(mediaQueue.add(owner,'trip',[new File(['first'],'first.jpg'),new File(['second'],'second.jpg')])).rejects.toMatchObject({name:'QuotaExceededError'});expect(await mediaQueue.list(owner)).toEqual([]);
 vi.restoreAllMocks();await mediaQueue.add(owner,'trip',[new File(['retry'],'retry.jpg')]);expect(await mediaQueue.list(owner)).toHaveLength(1);
});
it('remover arquivo enquanto o envio está pendente não o recria após queda da conexão',async()=>{
 vi.resetModules();const connection={onLine:false};vi.stubGlobal('navigator',connection);const {mediaQueue}=await import('../src/components/mediaQueue'),owner=crypto.randomUUID();mediaQueue.configure(owner);await mediaQueue.add(owner,'trip',[new File(['photo'],'photo.jpg')]);const [item]=await mediaQueue.list(owner);
 let reject!:(error:Error)=>void;const fetcher=vi.fn(()=>new Promise<Response>((_resolve,fail)=>reject=fail));vi.stubGlobal('fetch',fetcher);connection.onLine=true;const sync=mediaQueue.sync(owner);await until(()=>fetcher.mock.calls.length===1);await mediaQueue.remove(item.id);reject(new Error('signal lost'));await sync;expect(await mediaQueue.list(owner)).toEqual([]);
});
it('arquivo persiste depois de 401 e sincroniza após restaurar a sessão',async()=>{
 vi.resetModules();const connection={onLine:false};vi.stubGlobal('navigator',connection);const {mediaQueue}=await import('../src/components/mediaQueue'),owner=crypto.randomUUID();mediaQueue.configure(owner);await mediaQueue.add(owner,'trip',[new File(['photo'],'photo.jpg')]);const [saved]=await mediaQueue.list(owner);
 const fetcher=vi.fn(async()=>Response.json({code:'UNAUTHORIZED',detail:'session expired'},{status:401}));vi.stubGlobal('fetch',fetcher);connection.onLine=true;await mediaQueue.sync(owner);expect((await mediaQueue.list(owner))[0]).toMatchObject({id:saved.id,status:'FAILED'});fetcher.mockImplementation(async()=>Response.json({saved:true,id:crypto.randomUUID()}));await mediaQueue.sync(owner);expect(await mediaQueue.list(owner)).toEqual([]);expect((fetcher.mock.calls as unknown as [string,RequestInit][]).map(([,options])=>(options.body as FormData).get('clientId'))).toEqual([saved.id,saved.id]);
});
it('mídia reabre IndexedDB após falha inicial e fechamento inesperado, mantendo o arquivo',async()=>{
 vi.resetModules();vi.stubGlobal('navigator',{onLine:false});const {mediaQueue}=await import('../src/components/mediaQueue'),owner=crypto.randomUUID();mediaQueue.configure(owner);const open=indexedDB.open.bind(indexedDB);let opened:IDBDatabase|undefined;
 const spy=vi.spyOn(indexedDB,'open').mockImplementationOnce(()=>{throw new DOMException('temporarily unavailable','SecurityError');});await expect(mediaQueue.list(owner)).rejects.toMatchObject({name:'SecurityError'});
 spy.mockImplementation((...args:Parameters<IDBFactory['open']>)=>{const request=open(...args);request.addEventListener('success',()=>opened=request.result);return request;});await mediaQueue.add(owner,'trip',[new File(['photo'],'photo.jpg')]);expect(opened).toBeTruthy();forceCloseDatabase(opened! as any);await new Promise(resolve=>setTimeout(resolve,0));expect(await mediaQueue.list(owner)).toHaveLength(1);
});
it('trilha reabre IndexedDB após falha inicial e fechamento inesperado e conserva ponto para sincronizar',async()=>{
 vi.resetModules();const connection={onLine:false};vi.stubGlobal('navigator',connection);const {trackQueue}=await import('../src/lib/tracks'),owner=crypto.randomUUID();trackQueue.configure(owner);const open=indexedDB.open.bind(indexedDB);let opened:IDBDatabase|undefined;
 const spy=vi.spyOn(indexedDB,'open').mockImplementationOnce(()=>{throw new DOMException('temporarily unavailable','SecurityError');}),point={latitude:-6,longitude:-37,capturedAt:'2026-12-08T10:00:00Z',source:'GPS' as const};await expect(trackQueue.add(owner,'trip',point)).rejects.toMatchObject({name:'SecurityError'});
 spy.mockImplementation((...args:Parameters<IDBFactory['open']>)=>{const request=open(...args);request.addEventListener('success',()=>opened=request.result);return request;});await trackQueue.add(owner,'trip',point);forceCloseDatabase(opened! as any);await new Promise(resolve=>setTimeout(resolve,0));const fetcher=vi.fn(async()=>Response.json({saved:1}));vi.stubGlobal('fetch',fetcher);connection.onLine=true;await trackQueue.sync(owner);await trackQueue.sync(owner);expect(fetcher).toHaveBeenCalledTimes(1);
});
it.each([null,{saved:true},{saved:true,id:''},{saved:false,id:crypto.randomUUID()}])('2xx sem recibo válido mantém o anexo para retry: %j',async(receipt)=>{
 vi.resetModules();const connection={onLine:false};vi.stubGlobal('navigator',connection);const {mediaQueue}=await import('../src/components/mediaQueue'),owner=crypto.randomUUID();mediaQueue.configure(owner);await mediaQueue.add(owner,'trip',[new File(['photo'],'photo.jpg')]);const [saved]=await mediaQueue.list(owner);
 const fetcher=vi.fn(async()=>Response.json(receipt));vi.stubGlobal('fetch',fetcher);connection.onLine=true;await mediaQueue.sync(owner);expect((await mediaQueue.list(owner))[0]).toMatchObject({id:saved.id,status:'FAILED'});fetcher.mockImplementation(async()=>Response.json({saved:true,id:crypto.randomUUID()}));await mediaQueue.sync(owner);expect(await mediaQueue.list(owner)).toEqual([]);
});
it('2xx sem confirmação integral conserva os IDs da trilha e só limpa após recibo válido',async()=>{
 vi.resetModules();const connection={onLine:false};vi.stubGlobal('navigator',connection);const {trackQueue}=await import('../src/lib/tracks'),owner=crypto.randomUUID();trackQueue.configure(owner);await trackQueue.add(owner,'trip',{latitude:-6,longitude:-37,capturedAt:'2026-12-08T10:00:00Z',source:'GPS'});
 const calls:any[]=[];let valid=false;vi.stubGlobal('fetch',vi.fn(async(_path,options)=>{calls.push(JSON.parse(options.body));return Response.json(valid?{saved:1}:{saved:0});}));connection.onLine=true;await trackQueue.sync(owner);valid=true;await trackQueue.sync(owner);await trackQueue.sync(owner);expect(calls).toHaveLength(2);expect(calls[0].points[0].id).toBe(calls[1].points[0].id);
});
