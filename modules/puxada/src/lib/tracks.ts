import { api } from './api';
import type { Location } from './core';
type SavedPoint = Location & { id: string; userId: string; tripId: string };
let connection: Promise<IDBDatabase> | undefined;
let owner: string | null = null, generation = 0;
const running = new Set<string>();
function db() { if(connection)return connection;let settled=false;const pending=new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open('disbgestao-puxada-tracks-v1', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('points', { keyPath: 'id' });
  request.onsuccess = () => {const database=request.result;if(settled){database.close();return;}settled=true;
    const reset=()=>{if(connection===pending)connection=undefined;};database.onversionchange=()=>{reset();database.close();};database.onclose=reset;resolve(database);};
  request.onerror = () => {settled=true;reject(request.error);};
  request.onblocked=()=>{settled=true;reject(new Error('Feche as outras abas para atualizar o armazenamento.'));};
});connection=pending;void pending.catch(()=>{if(connection===pending)connection=undefined;});return pending; }
async function transaction<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await db(); return new Promise<T>((resolve, reject) => {
    const tx = database.transaction('points', mode), req = fn(tx.objectStore('points')); let value: T;
    req.onsuccess = () => { value = req.result; }; tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
export const trackQueue = {
  configure(userId: string | null) { if (owner !== userId) { owner = userId; generation++; } },
  async add(userId: string, tripId: string, location: Location) {
    if (owner !== userId) return;
    await transaction('readwrite', store => store.put({ ...location, id: crypto.randomUUID(), userId, tripId }));
    void this.sync(userId).catch(()=>{}); // A background storage failure must not reject an already saved point.
  },
  async sync(userId: string) {
    if (!navigator.onLine || userId !== owner || running.has(userId)) return;
    const epoch = generation; running.add(userId);
    try {
      const all = (await transaction<SavedPoint[]>('readonly', store => store.getAll())).filter(p => p.userId === userId);
      for (const tripId of new Set(all.map(p => p.tripId))) {
        const points = all.filter(p => p.tripId === tripId);
        for (let i = 0; i < points.length; i += 250) {
          if (owner !== userId || epoch !== generation) return;
          const batch = points.slice(i, i + 250);
          try {
            const receipt=await api.post<{saved?:number}>(`/trips/${tripId}/tracks`, { points: batch.map(({ tripId: _, ...p }) => p) });
            if(receipt?.saved!==batch.length)throw new Error('O servidor não confirmou todos os pontos.');
            for (const p of batch) await transaction('readwrite', store => store.delete(p.id));
          } catch { break; } // One route cannot block a different trip, media or a stage.
        }
      }
    } finally { running.delete(userId); }
  },
};
