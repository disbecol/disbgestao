import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { parseHTML } from 'linkedom';

const require = createRequire(import.meta.url);
const originalFormData = globalThis.FormData;
const { window } = parseHTML('<html><body><section id="view-returns-rlp" class="view active"></section></body></html>');
globalThis.window = window;
globalThis.document = window.document;
globalThis.FormData = class {
  constructor(form) {
    this.entries = [...form.querySelectorAll('[name]')]
      .filter(field => !field.disabled && !['submit', 'button'].includes(field.type))
      .map(field => [field.name, field.value]);
  }

  [Symbol.iterator]() {
    return this.entries[Symbol.iterator]();
  }
};
window.DISB_RETURNS = require('../src/devolucoes/returns.js');
require('../src/devolucoes/returns-ui.js');
const returnsUi = window.DISB_RETURNS_UI;

test('RLP keeps recurrence dates independent across filters, units and CSV export', async () => {
  const requests = [];
  const downloads = [];
  const notifications = [];
  let releaseOldRequest;
  const reports = ['2026-01-03', '2026-01-10'].map((operation_date, index) => ({
    operation_date, customer_code: '101', customer_name: 'Cliente Recorrente',
    map_number: String(index + 1), invoice_number: String(index + 1),
    amount_cents: 1000, volume_hl: 1, reason: 'PDV fechado',
  }));
  const adapter = {
    context: () => ({
      client: {
        rpc: async (_name, args) => {
          requests.push(args);
          if (args.p_from === '2026-02-01') {
            await new Promise(resolve => { releaseOldRequest = resolve; });
          }
          if (args.p_from === '2026-05-01') {
            return { data: null, error: new Error('Falha ao carregar reincidências') };
          }
          return { data: { reports: reports.filter(row => row.operation_date >= args.p_from && row.operation_date <= args.p_to), cases: [], routes: [] }, error: null };
        },
      },
      user: { id: 'user-1' },
      unit: 'Matriz Caicó',
      units: ['Matriz Caicó', 'Filial Pau dos Ferros'],
    }),
    hasPermission: () => true,
    toast: (message, type) => notifications.push({ message, type }),
    download: async (name, blob) => downloads.push({ name, content: await blob.text() }),
  };
  const module = returnsUi.create(adapter);
  try {
    await module.enter('returns-rlp');
    assert.deepEqual(requests.map(request => request.p_unit), ['Matriz Caicó', 'Matriz Caicó']);
    assert.match(document.getElementById('view-returns-rlp').innerHTML, /Resumo das devoluções/);
    assert.match(document.getElementById('view-returns-rlp').innerHTML, /Clientes reincidentes/);
    const filterBar = document.querySelector('[data-rt-filter-form] .rt-monitor-bar');
    assert.equal(document.querySelectorAll('#view-returns-rlp .rt-monitor-bar').length, 1);
    assert.equal(filterBar.querySelectorAll('[data-rt-action="rlp-unit"]').length, 2);
    assert.equal(filterBar.querySelector('[data-unit="Matriz Caicó"]').getAttribute('aria-pressed'), 'true');

    document.querySelector('[data-rt-action="rlp-unit"][data-unit="Filial Pau dos Ferros"]')
      .dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.deepEqual(requests.map(request => request.p_unit), ['Matriz Caicó', 'Matriz Caicó', 'Filial Pau dos Ferros', 'Filial Pau dos Ferros']);
    assert.equal(
      document.querySelector('[data-rt-action="rlp-unit"][data-unit="Filial Pau dos Ferros"]').getAttribute('aria-pressed'),
      'true',
    );

    let form = document.querySelector('[data-rt-filter-form]');
    form.querySelector('[name="from"]').value = '2026-03-01';
    form.querySelector('[name="to"]').value = '2026-03-31';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(requests.at(-1), { p_unit: 'Filial Pau dos Ferros', p_from: '2026-03-01', p_to: '2026-03-31' });

    form = document.querySelector('[data-rt-rlp-count-form]');
    form.querySelector('[name="from"]').value = '2026-01-01';
    form.querySelector('[name="to"]').value = '2026-01-31';
    form.querySelector('[name="count"]').value = '2';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(requests.at(-1), { p_unit: 'Filial Pau dos Ferros', p_from: '2026-01-01', p_to: '2026-01-31' });
    assert.match(document.querySelector('[data-rt-rlp-recurrence]').textContent, /Cliente Recorrente/);
    assert.equal(document.querySelector('[data-rt-filter-form] [name="from"]').value, '2026-03-01');

    form = document.querySelector('[data-rt-filter-form]');
    form.querySelector('[name="from"]').value = '2026-04-01';
    form.querySelector('[name="to"]').value = '2026-04-30';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(document.querySelector('[data-rt-rlp-recurrence]').textContent, /Cliente Recorrente/);
    assert.equal(document.querySelector('[data-rt-rlp-count-form] [name="from"]').value, '2026-01-01');

    document.querySelector('[data-rt-action="export"]')
      .dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(downloads[0].name, /^RLP-Filial Pau dos Ferros-/);
    assert.match(downloads[0].content, /Resumo/);
    assert.match(downloads[0].content, /Indicador/);
    assert.match(downloads[0].content, /Reincidências/);
    assert.match(downloads[0].content, /2026-01-01/);
    assert.match(downloads[0].content, /2026-04-01/);

    form = document.querySelector('[data-rt-rlp-count-form]');
    form.querySelector('[name="from"]').value = '2026-02-01';
    form.querySelector('[name="to"]').value = '2026-02-28';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    form = document.querySelector('[data-rt-rlp-count-form]');
    form.querySelector('[name="from"]').value = '2026-01-01';
    form.querySelector('[name="to"]').value = '2026-01-31';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    releaseOldRequest();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(document.querySelector('[data-rt-rlp-recurrence]').textContent, /Cliente Recorrente/);
    assert.match(document.querySelector('[data-rt-rlp-recurrence]').textContent, /01\/01\/2026 a 31\/01\/2026/);

    form = document.querySelector('[data-rt-rlp-count-form]');
    form.querySelector('[name="from"]').value = '2026-05-01';
    form.querySelector('[name="to"]').value = '2026-05-31';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(document.querySelector('[data-rt-rlp-recurrence] [role="alert"]').textContent, /Falha ao carregar reincidências/);
    document.querySelector('[data-rt-action="export"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(downloads.length, 1);
    assert.equal(notifications.at(-1).type, 'error');
  } finally {
    module.stop();
    delete globalThis.window;
    delete globalThis.document;
    globalThis.FormData = originalFormData;
  }
});
