'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const storm = require('../src/storm-wallet');

test('pagamento libera instância independente e renovação preserva configurações', () => {
  const state = { transactions: [], customers: [], products: [{ id: 'plan', durationDays: 30 }], botInstances: [], orders: [] };
  const order = { id: 'first', walletPaymentId: 'pay1', productId: 'plan', productName: 'Plano', ownerDiscordId: 'owner',
    botPlan: true, amount: 9.99, status: 'pending' };
  state.orders.push(order);
  const at = '2026-12-16T12:00:00.000Z';
  storm.applyPaymentEvent(state, { event: 'payment.completed', data: { id: 'pay1', externalId: 'first', amount: 9.99, completedAt: at } });
  assert.equal(state.botInstances.length, 1);
  const bot = state.botInstances[0];
  assert.equal(order.botInstanceId, bot.id);
  assert.equal(bot.ownerDiscordId, 'owner');
  bot.settings.displayName = 'Minha loja';
  const renewal = { id: 'second', walletPaymentId: 'pay2', productId: 'plan', ownerDiscordId: 'owner',
    renewBotInstanceId: bot.id, botPlan: true, amount: 9.99, status: 'pending' };
  state.orders.push(renewal);
  const oldExpiry = Date.parse(bot.expiresAt);
  storm.applyPaymentEvent(state, { event: 'payment.completed', data: { id: 'pay2', externalId: 'second', amount: 9.99, completedAt: at } });
  assert.equal(state.botInstances.length, 1);
  assert.equal(renewal.botInstanceId, bot.id);
  assert.equal(bot.settings.displayName, 'Minha loja');
  assert.equal(Date.parse(bot.expiresAt), oldExpiry + 30 * 86400000);
});

test('ignora pagamento divergente e não rebaixa aprovação', () => {
  const order = { id: 'o', walletPaymentId: 'p', amount: 9.99, status: 'pending' };
  const state = { orders: [order], transactions: [], customers: [], products: [] };
  assert.equal(storm.applyPaymentEvent(state, { event: 'payment.completed', data: { id: 'other', externalId: 'o', amount: 9.99 } }).ignored, true);
  assert.equal(storm.applyPaymentEvent(state, { event: 'payment.completed', data: { id: 'p', amount: 1 } }).ignored, true);
  assert.equal(order.status, 'pending');
  storm.applyStatus(state, order, 'approved');
  storm.applyStatus(state, order, 'refused');
  assert.equal(order.status, 'approved');
});
