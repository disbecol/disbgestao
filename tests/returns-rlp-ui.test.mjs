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
  [Symbol.iterator]() { return this.entries[Symbol.iterator](); }
};
window.DISB_RETURNS = require('../src/devolucoes/returns.js');
require('../src/devolucoes/returns-ui.js');

test('RLP mantém filtros e exportação sem o painel de reincidências', async () => {
  const requests = [], downloads = [];
  const module = window.DISB_RETURNS_UI.create({
    context: () => ({
      client: { rpc: async (_name, args) => {
        requests.push(args);
        return { data: { reports: [], cases: [], routes: [] }, error: null };
      } },
      user: { id: 'user-1' },
      unit: 'Matriz Caicó',
      units: ['Matriz Caicó', 'Filial Pau dos Ferros'],
    }),
    hasPermission: () => true,
    toast: () => {},
    download: async (name, blob) => downloads.push({ name, content: await blob.text() }),
  });
  try {
    await module.enter('returns-rlp');
    assert.equal(requests.length, 1);
    assert.match(document.getElementById('view-returns-rlp').textContent, /Resumo das devoluções/);
    assert.equal(document.querySelector('[data-rt-rlp-recurrence]'), null);
    assert.doesNotMatch(document.getElementById('view-returns-rlp').textContent, /Clientes reincidentes/);
    document.querySelector('[data-rt-action="rlp-unit"][data-unit="Filial Pau dos Ferros"]')
      .dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(requests.length, 2);
    assert.equal(requests.at(-1).p_unit, 'Filial Pau dos Ferros');
    const form = document.querySelector('[data-rt-filter-form]');
    form.querySelector('[name="from"]').value = '2026-03-01';
    form.querySelector('[name="to"]').value = '2026-03-31';
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(requests.at(-1), { p_unit: 'Filial Pau dos Ferros', p_from: '2026-03-01', p_to: '2026-03-31' });
    document.querySelector('[data-rt-action="export"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(downloads[0].name, /^RLP-Filial Pau dos Ferros-/);
    assert.match(downloads[0].content, /Resumo/);
    assert.match(downloads[0].content, /2026-03-01/);
    assert.doesNotMatch(downloads[0].content, /Reincidências/);
  } finally {
    module.stop();
    delete globalThis.window;
    delete globalThis.document;
    globalThis.FormData = originalFormData;
  }
});
