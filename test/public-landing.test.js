'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { landingData } = require('../src/public-landing');
const storm = require('../src/storm-wallet');

test('indicadores públicos contam somente vendas aprovadas de bots e não expõem clientes', () => {
  const result = landingData({
    orders: [
      { status: 'approved', botInstanceId: 'b', botProductId: 'p', amount: 19.9, deliveryStatus: 'delivered', customerName: 'Privado' },
      { status: 'pending', botInstanceId: 'b', botProductId: 'p', amount: 100 },
      { status: 'approved', botPlan: true, amount: 9.99 }
    ],
    botInstances: [
      { status: 'online', settings: { guildId: '1', token: 'secret' } },
      { status: 'online', settings: { guildId: '1' } },
      { status: 'offline', settings: { guildId: '2' } }
    ],
    products: [{ id: 'plan', name: 'Plano', kind: 'bot-plan', active: true, price: 9.99, durationDays: 30, secret: 'hidden' }]
  });
  assert.deepEqual(result.stats, { servers: 1, sales: 1, volume: 19.9, delivered: 1 });
  assert.deepEqual(result.plans[0], { id: 'plan', name: 'Plano', price: 9.99, durationDays: 30, basePlanId: 'plan' });
});

test('renovação anual mantém a instância e aplica 365 dias', () => {
  const at = '2026-12-16T12:00:00.000Z';
  const bot = { id: 'bot', ownerDiscordId: 'owner', planId: 'monthly', expiresAt: at, settings: { guildId: 'guild' } };
  const order = { id: 'order', walletPaymentId: 'pay', productId: 'annual', productName: 'Anual',
    renewBotInstanceId: 'bot', ownerDiscordId: 'owner', botPlan: true, amount: 119.88, status: 'pending' };
  const state = { products: [{ id: 'annual', durationDays: 365 }], botInstances: [bot], orders: [order], transactions: [], customers: [] };
  storm.applyPaymentEvent(state, { event: 'payment.completed', data: { id: 'pay', externalId: 'order', amount: 119.88, completedAt: at } });
  assert.equal(state.botInstances.length, 1);
  assert.equal(bot.planId, 'annual');
  assert.equal(Date.parse(bot.expiresAt), Date.parse(at) + 365 * 86400000);
  assert.equal(bot.settings.guildId, 'guild');
});
