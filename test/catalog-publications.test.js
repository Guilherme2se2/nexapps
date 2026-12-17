'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const discord = require('../src/discord');
const panels = require('../src/discord-sales-panels');

const guildId = '123456789012345678';
const channelId = '223456789012345678';
function fixture() {
  return { id: 'bot', subscriptionStatus: 'active', expiresAt: '2099-01-01T00:00:00Z',
    settings: { guildId }, products: [
      { id: 'one', name: 'Um', price: 10, stockMode: 'finite', stockItems: [{ status: 'available' }] },
      { id: 'two', name: 'Dois', price: 20, stockMode: 'infinite' }
    ], salesPanels: [{ id: 'panel', name: 'Loja', productIds: ['one', 'two'] }], salesPublications: [] };
}

test('select de painel mostra preço e estoque', () => {
  const payload = panels.render(fixture(), 'panel', 'panel');
  const options = payload.components[0].components[0].options;
  assert.match(options[0].description, /10,00/);
  assert.match(options[0].description, /1/);
  assert.match(options[1].description, /Ilimitado/);
});

test('reutiliza publicação no mesmo canal e remove registro após excluir no Discord', async () => {
  const original = discord.apiRequest, calls = [];
  discord.apiRequest = async (_token, method, route) => {
    calls.push(method + ' ' + route);
    if (route === '/channels/' + channelId) return { guild_id: guildId, type: 0 };
    if (method === 'POST') return { id: 'message' };
    return {};
  };
  try {
    const bot = fixture();
    const first = await panels.publish(bot, 'token', 'product', 'one', guildId, channelId);
    const second = await panels.publish(bot, 'token', 'product', 'one', guildId, channelId);
    assert.equal(first.id, second.id);
    assert.equal(bot.salesPublications.length, 1);
    assert.equal(calls.filter(c => c.startsWith('POST ')).length, 1);
    await panels.removePublication(bot, 'token', first);
    assert.equal(bot.salesPublications.length, 0);
  } finally { discord.apiRequest = original; }
});
