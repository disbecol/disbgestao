import type {Location,LocationStatus} from './core';
export interface LocationResult {location:Location|null;locationStatus:LocationStatus}
function validLocation(value:unknown):value is Location {
  if(!value||typeof value!=='object')return false;
  const location=value as Location,stamp=Date.parse(location.capturedAt),age=Date.now()-stamp;
  return Number.isFinite(location.latitude)&&Math.abs(location.latitude)<=90&&Number.isFinite(location.longitude)&&Math.abs(location.longitude)<=180
    &&(location.accuracy==null||Number.isFinite(location.accuracy)&&location.accuracy>=0)&&Number.isFinite(age)&&age>=-5000&&age<=30000;
}
/** A positioning failure is metadata, never a reason to prevent a trip command. */
export function captureLocation({timeoutMs=10000,signal}:{timeoutMs?:number;signal?:AbortSignal}={}):Promise<LocationResult>{
  const deadlineMs=Number.isFinite(timeoutMs)?Math.min(10000,Math.max(0,timeoutMs)):10000;
  return new Promise(resolve=>{
    let settled=false,watch:number|undefined;let timer:ReturnType<typeof setTimeout>|undefined;
    const bridgeAbort=new AbortController();
    const geo=typeof navigator==='undefined'?undefined:navigator.geolocation;
    const cleanup=()=>{if(timer!==undefined)clearTimeout(timer);signal?.removeEventListener('abort',cancel);bridgeAbort.abort();if(watch!==undefined){try{geo?.clearWatch(watch);}catch{ /* native cleanup must not retain the UI */ }}};
    const finish=(location:Location|null,locationStatus:LocationStatus)=>{if(settled)return;settled=true;cleanup();resolve({location,locationStatus});};
    const cancel=()=>finish(null,'Unavailable');
    if(signal?.aborted){finish(null,'Unavailable');return;}
    signal?.addEventListener('abort',cancel,{once:true});
    timer=setTimeout(()=>finish(null,'TimedOut'),deadlineMs);
    try{
      const bridge=typeof window==='undefined'?undefined:window.parent?.DISB_PULL_APP;
      if(bridge?.captureLocation){
        // The host/native adapter can ignore its own deadline or abort signal.
        // Keep the independent timer above even when delegating the sensor.
        void Promise.resolve(bridge.captureLocation({timeoutMs:deadlineMs,signal:bridgeAbort.signal})).then(result=>{
          if(settled)return;
          try{
            if(result?.locationStatus==='Captured'&&validLocation(result.location))finish({...result.location,source:'GPS'},'Captured');
            else finish(null,result?.locationStatus==='Denied'?'Denied':result?.locationStatus==='TimedOut'?'TimedOut':'Unavailable');
          }catch{finish(null,'Unavailable');}
        },()=>finish(null,'Unavailable'));
        return;
      }
      if(!geo){finish(null,'Unavailable');return;}
      watch=geo.watchPosition(position=>{
        if(settled)return;
        const {latitude,longitude,accuracy}=position.coords,stamp=position.timestamp;
        if(!Number.isFinite(stamp)||Math.abs(stamp)>8640000000000000)return;
        const location:Location={latitude,longitude,accuracy,capturedAt:new Date(stamp).toISOString(),source:'GPS'};
        if(validLocation(location))finish(location,'Captured');
      },error=>finish(null,error.code===1?'Denied':error.code===3?'TimedOut':'Unavailable'),{enableHighAccuracy:true,timeout:Math.max(1,deadlineMs),maximumAge:0});
      // Some adapters invoke the callback synchronously before returning the id.
      if(settled)cleanup();
    }catch{finish(null,'Unavailable');}
  });
}
