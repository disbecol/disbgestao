import {areaKey} from './roles';

const paths = {
  clipboard: ['M9 4h6v3H9z','M9 5H6v16h12V5h-3','m9 12 1 1 2-2','M14 12h2','m9 17 1 1 2-2','M14 17h2'],
  fefo: ['M9 4h6v3H9z','M9 5H6v16h6M15 5h3v5','M9 11h4M9 15h2','M21 16a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z','M16 13v3l2 1'],
  truck: ['M2 7h12v10H2z','M14 10h4l4 4v3h-8','M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z','M18 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z','M17 10v4h5'],
  forklift: ['M3 17V9h7v8','M4 9V5h5v4','M10 12h4v5','M15 3v16h7','M19 3v12h3','M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z','M12 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  boxes: ['M8 3h8v7H8z','M12 3v3','M3 13h8v8H3z','M7 13v3','M13 13h8v8h-8z','M17 13v3'],
  supply: ['M3 13h8v8H3z','M7 13v3','M13 13h8v8h-8z','M17 13v3','M8 3h8v7H8z','m10 6 1 1 3-3'],
  bottles: ['M5 3h2v4l2 4v9H3v-9l2-4V3Z','M13 3h2v4l2 4v9h-6v-9l2-4V3Z','M21 3v4l2 4v9h-4v-9l2-4V3Z','M3 14h6M11 14h6M19 14h4'],
  hands: ['m12 3 6 3v7l-6 3-6-3V6l6-3Z','m6 6 6 3 6-3','M12 9v7','M2 12v6l4 4h12l4-4v-6','m2 16 4 3h4m12-3-4 3h-4'],
  recycle: ['m9 4 3-2 4 6','m13 8 3 1 1-3','m19 11 3 5-4 6h-6','m14 19-3 3 3 1','M9 22H3l-2-6 4-7','m3 10 3-2 2 3'],
  warning: ['m12 3 10 18H2L12 3Z','M12 9v5','M12 17h.01'],
  delivery: ['M4 3v13l13 4','M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z','M17 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z','m8 5 8-2 3 10-8 2-3-10Z','m12 4 1 4'],
  chart: ['M4 3v18h17','m7 15 4-5 4 3 6-8','M17 5h4v4'],
  release: ['M3 11h4v10H3z','M7 12h3l3-9c2 0 3 1 2 5l-1 3h5c2 0 3 1 2 4l-2 6H7'],
  route: ['M6 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z','M18 23a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z','M6 7v5h12v5','m14 9 4 3-4 3'],
  return: ['M3 7h12v10H3z','M15 10h4l3 4v3h-7','M7 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z','M18 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z','m7 4-3 3 3 3','M4 7h7'],
  helmet: ['M4 14v-2a8 8 0 0 1 16 0v2','M3 14h18v4H3z','M10 4v7M14 4v7','M6 18v3h12v-3'],
  battery: ['M9 2h6v3H9z','M5 5h14v17H5z','m13 8-5 7h4l-1 5 5-8h-4l1-4Z'],
  road: ['m7 2-5 20M17 2l5 20','M12 3v3M12 10v4M12 18v3','M4 17h16'],
  ladder: ['M7 2v20M17 2v20','M7 5h10M7 10h10M7 15h10M7 20h10'],
  gas: ['M9 2h6v3H9z','M12 5v3','M8 8h8l2 3v11H6V11l2-3Z','m12 11-2 4h3l-1 4'],
  lock: ['M6 11h12v11H6z','M8 11V7a4 4 0 0 1 8 0v4','M12 15v3'],
  satellite: ['m9 8 7 7-4 4-7-7 4-4Z','m2 4 4-4 4 4-4 4-4-4Z','m15 18 4-4 5 5-4 4-5-5Z','M16 3a5 5 0 0 1 5 5','M16 7a1 1 0 0 1 1 1'],
  warehouse: ['m2 9 10-6 10 6','M4 8v13h16V8','M8 21v-9h8v9','M8 15h8M8 18h8'],
  shield: ['m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6l9-4Z','m8 12 3 3 5-6'],
} as const;
export type ProcessIconName=keyof typeof paths;

export function processIcon(name:string):ProcessIconName {
  const key=areaKey(name);
  if(/bateria/.test(key))return 'battery';
  if(/telemetria/.test(key))return 'satellite';
  if(/glp|abastecimento/.test(key))return 'gas';
  if(/altura/.test(key))return 'ladder';
  if(/loto|bloqueio/.test(key))return 'lock';
  if(/epi|protecao individual/.test(key))return 'helmet';
  if(/trafego/.test(key))return 'road';
  if(/checklist/.test(key))return 'clipboard';
  if(/fefo|validade/.test(key))return 'fefo';
  if(/montagem.*palet|paletizacao/.test(key))return 'boxes';
  if(/ressuprimento/.test(key))return 'supply';
  if(/refugo|vasilhame/.test(key))return 'bottles';
  if(/repack/.test(key))return 'hands';
  if(/descarte|reciclagem/.test(key))return 'recycle';
  if(/inventario/.test(key))return 'clipboard';
  if(/retorno/.test(key))return 'return';
  if(/roteiriz/.test(key))return 'route';
  if(/liberacao/.test(key))return 'release';
  if(/critica.*pedido/.test(key))return 'chart';
  if(/recebimento|empilh|motoriz|carga e descarga/.test(key))return 'forklift';
  if(/carregamento|puxada/.test(key))return 'truck';
  if(/entrega/.test(key))return 'delivery';
  if(/pnc|relato|incidente/.test(key))return 'warning';
  return 'clipboard';
}
export function ProcessIcon({name}:{name:ProcessIconName}) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name].map((d,i)=><path key={i} d={d}/>)}</svg>;
}
