import {describe,it,expect} from 'vitest';
import {groupResultsByArea,type FormResultItem} from '../src/forms/report-summary';
import {processIcon} from '../src/forms/process-icons';
const item=(id:string,name:string,area:string):FormResultItem=>({id,name,area,summary:{completed:2,drafts:1,ok:8,nok:2,na:4,percent:80},percentLabel:'80%',tone:'warn'});
describe('cartões de resultados dos formulários',()=>{
 it('agrupa áreas sem perder formulários, unifica as grafias de segurança e preserva os resultados',()=>{const rows=[item('s','EPI','Segurança do Trabalho'),item('a','FEFO','Armazém'),item('e','Entrega','Entrega'),item('f','Checklist','Frota'),item('s2','Relatos','Segurança'),item('x','Outro','Área especial')],before=structuredClone(rows),groups=groupResultsByArea(rows);expect(groups.map(g=>g.name)).toEqual(['Armazém','Entrega','Frota','Segurança','Área especial']);expect(groups.flatMap(g=>g.items)).toHaveLength(rows.length);expect(groups.find(g=>g.name==='Segurança')!.items).toHaveLength(2);expect(rows).toEqual(before);expect(groups[0].items[0].summary.percent).toBe(80);});
 it('distingue carregamento de baterias de carga de produtos e tem ícone para nomes novos',()=>{expect(processIcon('DTO - Carregamento de baterias')).toBe('battery');expect(processIcon('DTO - Carregamento')).toBe('truck');expect(processIcon('DTO - FEFO')).toBe('fefo');expect(processIcon('DTO - Montagem de Palete')).toBe('boxes');expect(processIcon('Diagnóstico ainda não catalogado')).toBe('clipboard');});
});
