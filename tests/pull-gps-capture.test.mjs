import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
const timeoutSource=app.slice(app.indexOf('function withDeadline('),app.indexOf('function browserHighAccuracyPosition('));
const captureSource=app.slice(app.indexOf('async function captureGps('),app.indexOf('function compressImage('));

function captureHarness(geo){
 const context={getCapacitorGeolocation:()=>geo,isNativeCapacitor:()=>true,locationGranted:p=>p?.location==='granted',preciseLocationGranted:()=>true,recentGpsSample:()=>null,rememberPullGpsSample:()=>{},gpsSample:p=>({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,capturedAt:new Date(p.timestamp).toISOString()}),gpsAccuracyError:()=>new Error('GPS_PRECISAO_INSUFICIENTE'),Promise,Date,setTimeout,clearTimeout};
 vm.createContext(context);vm.runInContext(timeoutSource+captureSource,context);return context.captureGps;
}

test('permission lookup and permission dialog share the capture deadline',async()=>{
 for(const phase of ['check','request']){
  let watches=0;const capture=captureHarness({checkPermissions:()=>phase==='check'?new Promise(()=>{}):Promise.resolve({location:'denied'}),requestPermissions:()=>new Promise(()=>{}),watchPosition:()=>{watches++;}});
  await assert.rejects(capture({maxWaitMs:20}),/GPS_TIMEOUT/);assert.equal(watches,0);
 }
});

test('abort during permission cannot start a late native watch',async()=>{
 let release,watches=0;const capture=captureHarness({checkPermissions:()=>new Promise(resolve=>release=resolve),watchPosition:()=>{watches++;}}),controller=new AbortController();
 const pending=capture({maxWaitMs:200,signal:controller.signal});controller.abort();await assert.rejects(pending,/GPS_CANCELLED/);release({location:'granted'});await new Promise(resolve=>setTimeout(resolve,0));assert.equal(watches,0);
});

test('cancellable stage capture does not start the uncancellable native single-position fallback',async()=>{
 let single=0;const capture=captureHarness({checkPermissions:async()=>({location:'granted'}),watchPosition:async()=> 'watch',clearWatch:async()=>{},getCurrentPosition:()=>{single++;return new Promise(()=>{});}}),controller=new AbortController();
 const pending=capture({maxWaitMs:180,signal:controller.signal});await new Promise(resolve=>setTimeout(resolve,90));controller.abort();await assert.rejects(pending,/GPS_CANCELLED/);assert.equal(single,0);
});

test('a native watch ID returned after cancellation is cleared and late positions are ignored',async()=>{
 let release,callback,cleared=[];const capture=captureHarness({checkPermissions:async()=>({location:'granted'}),watchPosition:(_options,cb)=>{callback=cb;return new Promise(resolve=>release=resolve);},clearWatch:({id})=>{cleared.push(id);return new Promise(()=>{});}}),controller=new AbortController();
 const pending=capture({maxWaitMs:200,signal:controller.signal});await new Promise(resolve=>setTimeout(resolve,0));controller.abort();await assert.rejects(pending,/GPS_CANCELLED/);release('late-watch');callback({coords:{latitude:-6,longitude:-35,accuracy:10},timestamp:Date.now()},null);await new Promise(resolve=>setTimeout(resolve,0));assert.deepEqual(cleared,['late-watch']);
});

test('captura GPS libera a etapa mesmo se clearWatch do Android nunca responder',async()=>{
  let clearCalled=false;
  const sample={coords:{latitude:-6.4,longitude:-35.4,accuracy:25},timestamp:Date.now()};
  const geo={
    checkPermissions:async()=>({location:'granted'}),
    watchPosition:async(_options,callback)=>{
      setTimeout(()=>callback(sample,null),0);
      return 'watch-1';
    },
    clearWatch:()=>{clearCalled=true;return new Promise(()=>{});}
  };
  const context={
    getCapacitorGeolocation:()=>geo,isNativeCapacitor:()=>true,
    locationGranted:()=>true,preciseLocationGranted:()=>true,
    recentGpsSample:()=>null,rememberPullGpsSample:()=>{},
    gpsSample:p=>({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,capturedAt:new Date(p.timestamp).toISOString()}),
    gpsAccuracyError:()=>new Error('GPS_PRECISAO_INSUFICIENTE'),
    Promise,Date,setTimeout,clearTimeout
  };
  vm.createContext(context);
  vm.runInContext(timeoutSource+captureSource,context);
  const gps=await Promise.race([
    context.captureGps({maxAccuracy:200,maxWaitMs:100}),
    new Promise((_,reject)=>setTimeout(()=>reject(new Error('A captura permaneceu travada')),250))
  ]);
  assert.equal(gps.accuracy,25);
  assert.equal(clearCalled,true);
});

test('captura GPS encerra a espera quando o monitor nativo não responde',async()=>{
  const geo={checkPermissions:async()=>({location:'granted'}),watchPosition:()=>new Promise(()=>{}),clearWatch:async()=>{}};
  const context={
    getCapacitorGeolocation:()=>geo,isNativeCapacitor:()=>true,
    locationGranted:()=>true,preciseLocationGranted:()=>true,
    recentGpsSample:()=>null,rememberPullGpsSample:()=>{},
    gpsSample:()=>null,gpsAccuracyError:()=>new Error('GPS_PRECISAO_INSUFICIENTE'),
    Promise,Date,setTimeout,clearTimeout
  };
  vm.createContext(context);
  vm.runInContext(timeoutSource+captureSource,context);
  await assert.rejects(context.captureGps({maxAccuracy:200,maxWaitMs:20}),/GPS_PRECISAO_INSUFICIENTE/);
});

test('captura GPS usa posição única quando o monitor nativo não entrega pontos',async()=>{
  const point={coords:{latitude:-6.4,longitude:-35.4,accuracy:30},timestamp:Date.now()};
  const geo={
    checkPermissions:async()=>({location:'granted'}),
    watchPosition:()=>new Promise(()=>{}),
    getCurrentPosition:async()=>point,
    clearWatch:async()=>{}
  };
  const context={
    getCapacitorGeolocation:()=>geo,isNativeCapacitor:()=>true,
    locationGranted:()=>true,preciseLocationGranted:()=>true,
    recentGpsSample:()=>null,rememberPullGpsSample:()=>{},
    gpsSample:p=>({latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,capturedAt:new Date(p.timestamp).toISOString()}),
    gpsAccuracyError:()=>new Error('GPS_PRECISAO_INSUFICIENTE'),
    Promise,Date,setTimeout,clearTimeout
  };
  vm.createContext(context);
  vm.runInContext(timeoutSource+captureSource,context);
  const gps=await context.captureGps({maxAccuracy:200,maxWaitMs:200});
  assert.equal(gps.accuracy,30);
});
