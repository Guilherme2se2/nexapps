'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { CART_TTL, DAY, processCartRecovery } = require('../src/cart-recovery');

test('fecha carrinho vencido, envia lembrete diário e para após compra', async () => {
  const start = Date.now();
  const bot = { id: 'bot', ownerDiscordId: 'owner', subscriptionStatus: 'active', expiresAt: new Date(start + 10 * DAY).toISOString(),
    products: [{ id: 'p', name: 'Produto', active: true }], salesCarts: {
      cart: { channelId: 'channel', guildId: 'guild', buyerId: '123456789012345678', productId: 'p', createdAt: new Date(start).toISOString() },
      paid: { channelId: 'paid', guildId: 'guild', buyerId: '123456789012345678', productId: 'p', orderId: 'order', createdAt: new Date(start).toISOString() }
    } };
  const state = { botInstances: [bot], orders: [] };
  const calls = [];
  const discord = { async apiRequest(...args) { calls.push(args); }, async sendDirectMessage(...args) { calls.push(args); } };
  const run = now => processCartRecovery({ state, discord, save() {}, getBotToken: () => 'token', now });
  await run(start + CART_TTL - 1);
  assert.equal(calls.length, 0);
  await run(start + CART_TTL);
  assert.equal(bot.salesCarts.cart, undefined);
  assert.ok(bot.salesCarts.paid);
  assert.equal(calls.length, 2);
  const recovery = state.cartRecoveries[0];
  await run(start + CART_TTL + DAY - 1);
  assert.equal(calls.length, 2);
  await run(start + CART_TTL + DAY);
  assert.equal(calls.length, 3);
  state.orders.push({ botInstanceId: 'bot', customerDiscordId: recovery.buyerId, status: 'approved', paidAt: new Date(start + CART_TTL + DAY).toISOString() });
  await run(start + CART_TTL + 2 * DAY);
  assert.equal(recovery.status, 'completed');
  assert.equal(calls.length, 3);
});

test('respeita a interrupção dos lembretes', async () => {
  const state = { botInstances: [{ id: 'b', subscriptionStatus: 'active', expiresAt: new Date(Date.now() + DAY).toISOString(), products: [{ id: 'p' }] }],
    cartRecoveries: [{ id: 'r', botId: 'b', productId: 'p', buyerId: '123456789012345678', status: 'stopped' }] };
  await processCartRecovery({ state, save() {}, getBotToken: () => 'token', discord: { sendDirectMessage() { throw Error('não deveria enviar'); } } });
  assert.equal(state.cartRecoveries[0].status, 'stopped');
});

test('credencial inválida de uma instância não bloqueia outras', async () => {
  const now = Date.now();
  const makeBot = id => ({ id, ownerDiscordId: id, subscriptionStatus: 'active', expiresAt: new Date(now + DAY).toISOString(),
    products: [{ id: 'p', name: 'Produto' }], salesCarts: {
      cart: { channelId: id, guildId: '123456789012345678', buyerId: '123456789012345678', productId: 'p', createdAt: new Date(now - CART_TTL).toISOString() }
    } });
  const state = { botInstances: [makeBot('invalid'), makeBot('valid')], orders: [] };
  const calls = [];
  await processCartRecovery({ state, now, save() {}, getBotToken(id) { if (id === 'invalid') throw Error('Credencial inválida'); return 'token'; },
    discord: { async apiRequest(_token, _method, route) { calls.push(route); }, async sendDirectMessage() {} } });
  assert.ok(state.botInstances[0].salesCarts.cart);
  assert.equal(state.botInstances[1].salesCarts.cart, undefined);
  assert.deepEqual(calls, ['/channels/valid']);
});
