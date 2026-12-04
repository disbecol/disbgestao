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

test('RLP renders the report and loads each unit only when selected', async () => {
  const requestedUnits = [];
  const downloads = [];
  const adapter = {
    context: () => ({
      client: {
        rpc: async (_name, args) => {
          requestedUnits.push(args.p_unit);
          return { data: { reports: [], cases: [], routes: [] }, error: null };
        },
      },
      user: { id: 'user-1' },
      unit: 'Matriz Caicó',
      units: ['Matriz Caicó', 'Filial Pau dos Ferros'],
    }),
    hasPermission: () => true,
    toast: () => {},
    download: async (name, blob) => downloads.push({ name, content: await blob.text() }),
  };
  const module = returnsUi.create(adapter);
  try {
    await module.enter('returns-rlp');
    assert.deepEqual(requestedUnits, ['Matriz Caicó']);
    assert.match(document.getElementById('view-returns-rlp').innerHTML, /Resumo das devoluções/);
    assert.match(document.getElementById('view-returns-rlp').innerHTML, /Clientes reincidentes/);

    document.querySelector('[data-rt-action="rlp-unit"][data-unit="Filial Pau dos Ferros"]')
      .dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.deepEqual(requestedUnits, ['Matriz Caicó', 'Filial Pau dos Ferros']);
    assert.equal(
      document.querySelector('[data-rt-action="rlp-unit"][data-unit="Filial Pau dos Ferros"]').getAttribute('aria-selected'),
      'true',
    );

    document.querySelector('[data-rt-action="export"]')
      .dispatchEvent(new window.Event('click', { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(downloads[0].name, /^RLP-Filial Pau dos Ferros-/);
    assert.match(downloads[0].content, /Resumo/);
    assert.match(downloads[0].content, /Indicador/);
  } finally {
    module.stop();
    delete globalThis.window;
    delete globalThis.document;
    globalThis.FormData = originalFormData;
  }
});
