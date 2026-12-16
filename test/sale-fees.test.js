'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PLATFORM_FEE_RATE, saleFees, reconcileSaleFees } = require('../src/sale-fees');

test('calcula 5% sobre a venda e separa a taxa do processador', () => {
  assert.deepEqual(saleFees(100, 98), { platformFee: 5, providerFee: 2, fee: 7, net: 93 });
  assert.deepEqual(saleFees(9.99), { platformFee: 0.5, providerFee: 0, fee: 0.5, net: 9.49 });
});

test('reconcilia somente vendas novas sem cobrar duas vezes', () => {
  const order = { amount: 100, platformFeeRate: PLATFORM_FEE_RATE, ...saleFees(100) };
  assert.equal(reconcileSaleFees(order, { netAmount: 98 }), true);
  assert.equal(order.net, 93);
  assert.equal(reconcileSaleFees(order, { netAmount: 98 }), false);
  assert.equal(reconcileSaleFees({ amount: 100 }, { netAmount: 98 }), false);
});
