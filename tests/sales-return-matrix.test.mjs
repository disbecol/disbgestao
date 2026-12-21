import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const matrix=createRequire(import.meta.url)('../src/devolucoes/sales-matrix.js');
const event=(id,date)=>({id,occurrence_date:date,created_at:`${date}T12:00:00Z`});

test('sequência reinicia após 45 dias e mantém duas devoluções no mesmo dia',()=>{
 const entries=[event('1','2026-11-17'),event('2','2026-11-17'),event('3','2026-12-14'),event('4','2026-12-15')];
 const current=matrix.sequence(entries,'2026-12-21');
 assert.deepEqual(current.current.map(e=>e.id),['1','2','3','4']);
 assert.equal(current.remaining,39);
 assert.equal(matrix.sequence(entries,'2026-12-21').current.length,4);
 assert.equal(matrix.sequence(entries,'2026-12-21').events.length,4);
 assert.equal(matrix.sequence(entries,'2027-01-29').current.length,0);
 const next=matrix.sequence([...entries,event('5','2027-01-29')],'2027-01-29');
 assert.deepEqual(next.current.map(e=>e.id),['5']);
 assert.equal(next.remaining,45);
});
