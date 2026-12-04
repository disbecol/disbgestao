import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const returns = require('../src/devolucoes/returns.js');

const report = (operation_date, customer_code, map_number, invoice_number, volume_hl, reason, amount_cents) => ({
  operation_date,
  customer_code,
  customer_name: `Cliente ${customer_code}`,
  map_number,
  invoice_number,
  amount_cents,
  volume_hl,
  reason,
  seller: 'Vendedor A',
});

test('RLP aggregates period totals and counts each reason once per customer, map and date', () => {
  const result = returns.rlpAnalysis({
    reports: [
      report('2026-12-01', '101', '1', 'A', 2, 'PDV fechado', 1000),
      report('2026-12-01', '101', '1', 'B', 3, 'PDV fechado', 2000),
      report('2026-12-08', '101', '2', 'C', 7, 'Sem dinheiro', 5000),
      report('2026-12-01', '202', '8', 'D', 5, 'PDV fechado', 3000),
    ],
    cases: [{
      operation_date: '2026-12-01',
      customer_code: '101',
      map_number: '1',
      driver_treatment: 'Tratativa auditada',
    }],
    routes: [
      { operation_date: '2026-12-01', planned_outlets: 10, planned_hl: 500 },
      { operation_date: '2026-12-08', planned_outlets: 10, planned_hl: 500 },
    ],
  }, '2026-12-01', '2026-12-31', 2);

  assert.deepEqual(result.summary, {
    total_hl: 1000,
    returned_hl: 17,
    hl_rate: 0.017,
    hl_goal: 0.0177,
    total_outlets: 20,
    returned_outlets: 3,
    outlet_rate: 0.15,
    outlet_goal: 0.0181,
    missing_dates: [],
  });
  assert.deepEqual(result.reasons, [
    { label: 'PDV fechado (horário comercial)', count: 2 },
    { label: 'Sem dinheiro / cheque', count: 1 },
  ]);
  assert.equal(result.audited.length, 1);
  assert.equal(result.audited[0].volume_hl, 5);
  assert.equal(result.audited[0].driver_treatment, 'Tratativa auditada');
  assert.equal(result.recurring.length, 1);
  assert.equal(result.recurring[0].customer_code, '101');
  assert.deepEqual(result.recurring[0].events.map(event => event.operation_date), ['2026-12-01', '2026-12-08']);
  assert.equal(result.recurring[0].events[0].amount_cents, 3000);
});

test('RLP selects an exact recurrence count and leaves rates unavailable when route totals are missing', () => {
  const snapshot = {
    reports: [
      report('2026-12-01', '101', '1', 'A', 2, 'PDV fechado', 1000),
      report('2026-12-08', '101', '2', 'B', 3, 'PDV fechado', 1000),
      report('2026-12-01', '202', '8', 'C', 5, 'PDV fechado', 1000),
    ],
    cases: [],
    routes: [],
  };

  assert.equal(returns.rlpAnalysis(snapshot, '2026-12-01', '2026-12-31', 2).recurring[0].customer_code, '101');
  assert.deepEqual(returns.rlpAnalysis(snapshot, '2026-12-01', '2026-12-31', 1).recurring.map(row => row.customer_code), ['202']);
  const { summary } = returns.rlpAnalysis(snapshot, '2026-12-01', '2026-12-31', 2);
  assert.equal(summary.total_hl, null);
  assert.equal(summary.hl_rate, null);
  assert.equal(summary.total_outlets, null);
  assert.equal(summary.outlet_rate, null);
  assert.throws(() => returns.rlpAnalysis(snapshot, '2026-12-01', '2026-12-31', 0), /inteiro positivo/);
});
