import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import conversion from '../src/shared/asset-conversion.js';

const beer = { sap_code: '27983', asset_code: '30491', description: 'CERVEJA 600ML' };

test('converte caixas e lastros do exemplo do conferente após a soma', () => {
  const result = conversion.normalize({ ...beer, pallet_gfa: 5, layer_gfa: 6, box_gfa: 7, units: 0, loose: 2 });
  assert.deepEqual([result.pallet_gfa, result.layer_gfa, result.box_gfa, result.units, result.loose], [6, 1, 0, 0, 2]);
});

test('converte unidades, caixas e lastros em cascata e preserva os restos', () => {
  const result = conversion.normalize({ ...beer, pallet_gfa: 0, layer_gfa: 5, box_gfa: 6, units: 25 });
  assert.deepEqual([result.pallet_gfa, result.layer_gfa, result.box_gfa, result.units], [1, 0, 0, 1]);
});

test('usa as proporções dos outros ativos presentes na planilha', () => {
  const cases = [
    ['786238', '30491', 'GFA VERDE 600ML', 24, 7, 6],
    ['28741', '296156', 'CERVEJA 300ML', 23, 10, 9],
    ['188006', '188005', 'CERVEJA 1 LITRO', 12, 10, 5],
    ['235894', '188005', 'GUARANA 1 LITRO', 12, 10, 5],
    ['29043', '188005', 'PEPSI 1 LITRO', 12, 10, 5],
  ];
  for (const [sap_code, asset_code, description, unitsPerBox, boxesPerLayer, layersPerPallet] of cases) {
    const result = conversion.normalize({ sap_code, asset_code, description, pallet_gfa: 0, layer_gfa: layersPerPallet - 1, box_gfa: boxesPerLayer - 1, units: unitsPerBox });
    assert.deepEqual([result.pallet_gfa, result.layer_gfa, result.box_gfa, result.units], [1, 0, 0, 0], description);
  }
});

test('não altera ativos fora das seis correspondências exatas', () => {
  const original = { sap_code: '', asset_code: '37108', description: 'CHAPATEX (UND)', pallet_gfa: 1, layer_gfa: 6, box_gfa: 7, units: 30, loose: 4 };
  assert.deepEqual(conversion.normalize(original), original);
  assert.deepEqual(conversion.normalize({ ...original, sap_code: '27983' }), { ...original, sap_code: '27983' });
});

test('PDF de contagem já finalizada recalcula lançamentos históricos sem alterar o banco', () => {
  const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));
  const captures = [];
  const context = {
    window: {
      DISB_ASSET_CONVERSION: conversion,
      DISB_REPORT_IMAGES: { asset: (_count, view, rows) => { captures.push({ view, rows }); return []; } },
    },
  };
  vm.runInNewContext(`const rotatingAssetProducts = [];
    ${section('function normalizeAssetLocation(', 'function assetLocationChoice(')}
    ${section('function rotatingAssetHistoryViewRows(', 'function rotatingAssetHistoryViewLabel(')}
    ${section('function assetReportImages(', 'const assetPdfBusy=')}
    this.buildReport = assetReportImages;`, context);
  const entries = [
    { product_id: 'historical-988', sap_code: '27983', asset_code: '30491', product_description: 'CERVEJA 600ML', location: 'PATIO', pallet_gfa: 5, layer_gfa: 6, box_gfa: 0, units: 0 },
    { product_id: 'historical-988', sap_code: '27983', asset_code: '30491', product_description: 'CERVEJA 600ML', location: 'PATIO', pallet_gfa: 0, layer_gfa: 0, box_gfa: 7, units: 0 },
  ];
  const original = structuredClone(entries);
  context.buildReport({ status: 'COMPLETED', count_code: 'AG-antiga' }, entries);
  for (const view of ['PATIO', 'TOTAL']) {
    const row = captures.find(page => page.view === view).rows[0];
    assert.deepEqual([row.pallet_gfa, row.layer_gfa, row.box_gfa], [6, 1, 0]);
  }
  assert.deepEqual(entries, original);
});

test('transparente converte as 24 unidades confirmadas sem inventar proporção de lastro ou palete',()=>{const row={sap_code:null,asset_code:null,description:'GFA TRANSPARENTE 600ML',pallet_gfa:1,layer_gfa:9,box_gfa:8,units:50,loose:3};assert.deepEqual(conversion.normalize(row),{...row,box_gfa:10,units:2});assert.deepEqual(conversion.normalize({...row,description:undefined,product_description:'GFA TRANSPARENTE 600ML'}),{...row,description:undefined,product_description:'GFA TRANSPARENTE 600ML',box_gfa:10,units:2});});
