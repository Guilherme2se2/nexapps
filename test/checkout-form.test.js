'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('formulário do plano monta os campos e solicita a geração do Pix', async () => {
  const nodes = new Map();
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.value = ''; this.classList = { add() {}, remove() {} }; }
    setAttribute(key, value) { this[key] = value; if (key === 'id') nodes.set(value, this); }
    addEventListener(key, fn) { this.events[key] = fn; }
    appendChild(child) { assert.ok(child instanceof Element); this.children.push(child); return child; }
    querySelector(tag) {
      for (const child of this.children) {
        if (child.tag === tag) return child;
        const nested = child.querySelector(tag);
        if (nested) return nested;
      }
      return null;
    }
    focus() {}
  }
  const panel = new Element('div');
  const document = { createElement: tag => new Element(tag), createTextNode: () => new Element('#text'),
    getElementById: id => id === 'ckPanel' ? panel : nodes.get(id) || null };
  const requests = [];
  const fetch = (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    return Promise.resolve({ ok: false, status: 400, json: async () => ({ error: 'Teste' }) });
  };
  const source = fs.readFileSync('public/assets/checkout.js', 'utf8').replace(/init\(\);\s*\}\)\(\);\s*$/, 'globalThis.checkoutTest = { renderForm, state }; })();');
  const context = { document, window: {}, fetch, Intl };
  vm.runInNewContext(source, context);
  context.checkoutTest.state.product = { id: 'nexpay-bot-iniciante', kind: 'bot-plan' };
  context.checkoutTest.state.amount = 9.99;
  context.checkoutTest.renderForm();
  nodes.get('ckName').value = 'Cliente Teste';
  nodes.get('ckEmail').value = 'teste@example.com';
  nodes.get('ckDocument').value = '39053344705';
  const form = panel.children[0];
  assert.equal(form.tag, 'form');
  form.events.submit({ preventDefault() {} });
  assert.equal(requests[0].url, '/api/checkout');
  assert.equal(requests[0].body.productId, 'nexpay-bot-iniciante');
  await new Promise(resolve => setImmediate(resolve));
});
