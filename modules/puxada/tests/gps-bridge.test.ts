import {afterEach,expect,it,vi} from 'vitest';
import {captureLocation} from '../src/lib/gps';

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
const point=()=>({latitude:-6,longitude:-35,accuracy:10,capturedAt:new Date().toISOString(),source:'GPS' as const});
function bridge(capture:unknown){vi.stubGlobal('window',{parent:{DISB_PULL_APP:{captureLocation:capture}}});}

it('bridge nativo congelado tem prazo independente e recebe cancelamento ao terminar',async()=>{
  vi.useFakeTimers();let received:AbortSignal|undefined;
  bridge(({signal}:{signal:AbortSignal})=>{received=signal;return new Promise(()=>{});});
  const pending=captureLocation({timeoutMs:60000});
  await vi.advanceTimersByTimeAsync(10000);
  expect(await pending).toEqual({location:null,locationStatus:'TimedOut'});
  expect(received?.aborted).toBe(true);
});

it('cancelar a tela interrompe o bridge mesmo quando o adapter ignora o sinal',async()=>{
  bridge(()=>new Promise(()=>{}));const controller=new AbortController();
  const pending=captureLocation({signal:controller.signal});controller.abort();
  expect(await pending).toEqual({location:null,locationStatus:'Unavailable'});
});

it('sinal já cancelado não abre o sensor do aparelho',async()=>{
  const capture=vi.fn();bridge(capture);const controller=new AbortController();controller.abort();
  expect(await captureLocation({signal:controller.signal})).toEqual({location:null,locationStatus:'Unavailable'});
  expect(capture).not.toHaveBeenCalled();
});

it('falha síncrona ou rejeição do host vira metadado sem impedir o registro',async()=>{
  bridge(()=>{throw new Error('sensor indisponível');});
  expect(await captureLocation()).toEqual({location:null,locationStatus:'Unavailable'});
  bridge(()=>Promise.reject(new Error('plugin indisponível')));
  expect(await captureLocation()).toEqual({location:null,locationStatus:'Unavailable'});
});

it.each([
  {latitude:999},
  {longitude:Number.NaN},
  {accuracy:-1},
  {capturedAt:new Date(Date.now()-60000).toISOString()},
  {capturedAt:'data inválida'},
])('bridge não transforma posição inválida ou antiga em GPS capturado (%j)',async invalid=>{
  bridge(async()=>({location:{...point(),...invalid},locationStatus:'Captured'}));
  expect(await captureLocation()).toEqual({location:null,locationStatus:'Unavailable'});
});

it('posição do host válida conclui cedo e limpa o prazo',async()=>{
  vi.useFakeTimers();const location=point();bridge(async()=>({location,locationStatus:'Captured'}));
  expect(await captureLocation()).toEqual({location,locationStatus:'Captured'});
  expect(vi.getTimerCount()).toBe(0);
});

it('resposta atrasada do host não muda um registro já concluído sem posição',async()=>{
  vi.useFakeTimers();let respond!:(value:unknown)=>void;
  bridge(()=>new Promise(resolve=>{respond=resolve;}));
  const pending=captureLocation({timeoutMs:50});await vi.advanceTimersByTimeAsync(50);
  respond({location:point(),locationStatus:'Captured'});
  expect(await pending).toEqual({location:null,locationStatus:'TimedOut'});
});

it('erro de timeout do navegador preserva o motivo técnico correto',async()=>{
  const clear=vi.fn();vi.stubGlobal('navigator',{geolocation:{watchPosition:(_success:unknown,error:PositionErrorCallback)=>{error({code:3} as GeolocationPositionError);return 17;},clearWatch:clear}});
  expect(await captureLocation()).toEqual({location:null,locationStatus:'TimedOut'});
  expect(clear).toHaveBeenCalledWith(17);
});
