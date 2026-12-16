'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { encryptSensitive, decryptSensitive } = require('../src/secret-box');
const { deliverBotOrder } = require('../src/bot-delivery');

test('secret box round-trips the Discord bot token', () => {
  const previous = process.env.SITE_ENCRYPTION_KEY;
  process.env.SITE_ENCRYPTION_KEY = 'test-encryption-key-with-more-than-32-characters';
  try {
    const encrypted = encryptSensitive('bot-token-test');
    assert.notEqual(encrypted, 'bot-token-test');
    assert.equal(decryptSensitive(encrypted), 'bot-token-test');
  } finally {
    if (previous === undefined) delete process.env.SITE_ENCRYPTION_KEY;
    else process.env.SITE_ENCRYPTION_KEY = previous;
  }
});

test('verified bot order delivers its reserved stock item once by Discord DM', async () => {
  const previousKey = process.env.SITE_ENCRYPTION_KEY;
  const previousFetch = global.fetch;
  process.env.SITE_ENCRYPTION_KEY = 'test-encryption-key-with-more-than-32-characters';
  const encrypted = encryptSensitive('bot-token-test');
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url: String(url), options });
    if (String(url).endsWith('/users/@me/channels')) return { ok: true, status: 200, json: async () => ({ id: '123456789012345678' }) };
    return { ok: true, status: 200, json: async () => ({ id: 'message-id' }) };
  };
  try {
    const stock = { id: 'stock_1', value: 'LICENSE-ABC', status: 'sold', reservedOrderId: 'order_1' };
    const bot = { id: 'bot_1', ownerDiscordId: 'owner_1', settings: { discordBotTokenEncrypted: encrypted }, products: [{ id: 'product_1', name: 'Licença', deliveryType: 'automatic', stockMode: 'finite', stockItems: [stock] }], activityLogs: [] };
    const order = { id: 'order_1', status: 'approved', botInstanceId: 'bot_1', botProductId: 'product_1', ownerDiscordId: 'owner_1', customerDiscordId: '123456789012345679', customerName: 'Comprador', amount: 12.5, stockItemId: 'stock_1' };
    const state = { botInstances: [bot] };
    const save = () => {};
    const result = await deliverBotOrder(state, order, save);
    assert.deepEqual(result, { delivered: true });
    assert.equal(order.deliveryStatus, 'delivered');
    assert.equal(stock.status, 'delivered');
    assert.equal(requests.length, 2);
    assert.match(JSON.parse(requests[1].options.body).embeds[0].description, /LICENSE-ABC/);
    assert.deepEqual(await deliverBotOrder(state, order, save), { skipped: true });
    assert.equal(requests.length, 2);
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.SITE_ENCRYPTION_KEY;
    else process.env.SITE_ENCRYPTION_KEY = previousKey;
  }
});
