'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const discord = require('../src/discord');
const { sendDiscordLog } = require('../src/discord-logs');

test('logs usam embed no canal configurado e rejeitam outro servidor', async t => {
  const calls = [];
  t.mock.method(discord, 'apiRequest', async (token, method, route, body) => {
    calls.push({ method, route, body });
    return { guild_id: '11111111111111111', type: 0 };
  });
  const bot = { id: 'bot', settings: { logGuildId: '11111111111111111', ticketLogChannelId: '22222222222222222' } };
  assert.equal(await sendDiscordLog('token', bot, 'tickets', '11111111111111111', 'Ticket aberto', [{ name: 'Cliente', value: '123' }]), true);
  assert.equal(calls[1].body.embeds[0].title, 'Ticket aberto');
  assert.equal(calls[1].route, '/channels/22222222222222222/messages');
  assert.equal(await sendDiscordLog('token', bot, 'tickets', '33333333333333333', 'Teste'), false);
  assert.equal(calls.length, 2);
});
