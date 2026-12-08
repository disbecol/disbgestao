import { api,ApiError } from '../lib/api';

export interface MediaItem {
  id: string; userId: string; tripId: string; name: string; blob: Blob;
  kind: 'attachment' | 'invoice'; number?: string; createdAt: string;
  status: 'PENDING' | 'SENDING' | 'FAILED'; error?: string;
}
let database: Promise<IDBDatabase> | undefined;
const listeners = new Set<() => void>();
const running = new Set<string>();
let activeOwner: string | null = null;
let generation = 0;
function db() {
  if(database)return database;let settled=false;const pending=new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('disbgestao-puxada-media-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('media', { keyPath: 'id' });
    request.onsuccess = () => {const connection=request.result;if(settled){connection.close();return;}settled=true;
      const reset=()=>{if(database===pending)database=undefined;};connection.onversionchange=()=>{reset();connection.close();};connection.onclose=reset;resolve(connection);};
    request.onerror = () => {settled=true;reject(request.error);};
    request.onblocked=()=>{settled=true;reject(new Error('Feche as outras abas para atualizar o armazenamento.'));};
  });
  database=pending;void pending.catch(()=>{if(database===pending)database=undefined;});return pending;
}
async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('media', mode);
    const request = action(tx.objectStore('media'));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    tx.oncomplete = () => resolve(result!);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Não foi possível salvar o arquivo neste aparelho.'));
  });
}
async function updateExisting(id:string,update:(item:MediaItem)=>MediaItem):Promise<boolean>{
  const database=await db();return new Promise((resolve,reject)=>{
    const tx=database.transaction('media','readwrite'),store=tx.objectStore('media'),request=store.get(id);let found=false;
    request.onsuccess=()=>{if(request.result){found=true;store.put(update(request.result));}};
    tx.oncomplete=()=>resolve(found);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error??new Error('Não foi possível atualizar o arquivo neste aparelho.'));
  });
}
const changed = () => listeners.forEach(listener => listener());
export const mediaQueue = {
  configure(userId: string | null) { if (activeOwner !== userId) { activeOwner = userId; generation++; } },
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  async list(userId: string, tripId?: string): Promise<MediaItem[]> {
    const items = await transact<MediaItem[]>('readonly', store => store.getAll());
    return items.filter(item => item.userId === userId && (!tripId || item.tripId === tripId));
  },
  async add(userId: string, tripId: string, files: File[], kind: MediaItem['kind'] = 'attachment', number?: string) {
    const items:MediaItem[]=files.map(file=>({ id: crypto.randomUUID(), userId, tripId, name: file.name, blob: file, kind, number, createdAt: new Date().toISOString(), status: 'PENDING' }));
    // Save a multiple-file selection atomically: a quota failure must not hide a partial selection.
    const database=await db();await new Promise<void>((resolve,reject)=>{
      const tx=database.transaction('media','readwrite'),store=tx.objectStore('media');let thrown:unknown;
      try{for(const item of items)store.put(item);}catch(error){thrown=error;tx.abort();}
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(thrown||tx.error);tx.onabort=()=>reject(thrown||tx.error||new Error('Não foi possível salvar os arquivos neste aparelho.'));
    });
    changed();
    void mediaQueue.sync(userId).catch(()=>{});
  },
  async remove(id: string) { await transact('readwrite', store => store.delete(id)); changed(); },
  async sync(userId: string) {
    if (!navigator.onLine || running.has(userId) || activeOwner !== userId) return;
    const epoch = generation;
    running.add(userId);
    try {
      for (const item of await mediaQueue.list(userId)) {
        if (activeOwner !== userId || epoch !== generation) break;
        try {
          const form = new FormData();
          form.append('file', item.blob, item.name);
          form.append('clientId', item.id);
          if (item.number) form.append('number', item.number);
          if(!await updateExisting(item.id,row=>({ ...row, status: 'SENDING', error: undefined })))continue;
          changed();
          if (activeOwner !== userId || epoch !== generation) break;
          const receipt=await api.request<{id?:unknown;saved?:unknown}>(`/trips/${item.tripId}/${item.kind === 'invoice' ? 'invoices' : 'attachments'}`, { method: 'POST', body: form, timeoutMs: 90000 });
          if(receipt?.saved!==true||typeof receipt.id!=='string'||! /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receipt.id))throw new ApiError('INVALID_RECEIPT','O servidor não confirmou o arquivo. Ele continua salvo neste aparelho.');
          await transact('readwrite', store => store.delete(item.id));
        } catch (error) {
          // Removing a file while an upload fails must not recreate it from this stale snapshot.
          await updateExisting(item.id,row=>({ ...row, status: 'FAILED', error: error instanceof Error ? error.message : 'Falha no envio. Tente novamente.' }));
        }
        changed();
      }
    } finally { running.delete(userId); }
  },
};
