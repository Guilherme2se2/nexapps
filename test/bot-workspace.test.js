'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { registerBotWorkspace, ticketInput, ticketPayload } = require('../src/bot-workspace');

test('painéis aceitam apenas tipos desta instância', () => {
  const bot = { ticketTypes: [{ id: 'a', title: 'Suporte' }] };
  const body = { title: 'Atendimento', description: 'Escolha uma opção', ticketTypeIds: ['a', 'a'] };
  assert.deepEqual(ticketInput(body, bot, 'panel').ticketTypeIds, ['a']);
  assert.ok(ticketInput({ ...body, ticketTypeIds: ['outro'] }, bot, 'panel').error);
  assert.ok(ticketInput({ ...body, image: 'http://example.com/a.png' }, bot, 'panel').error);
  const payload = ticketPayload(bot, 'panel', { ...body, id: 'p', ticketTypeIds: ['a'] });
  assert.equal(payload.components[0].components[0].custom_id, 'nexpay:tt:select:p');
});

test('configura tickets e execução somente na instância autorizada', async () => {
  const bot = { id: 'bot1', ownerDiscordId: 'owner', subscriptionStatus: 'active',
    expiresAt: new Date(Date.now() + 86400000).toISOString(), settings: {} };
  const app = express(); app.use(express.json());
  const access = [(req, res, next) => {
    if (req.params.id !== bot.id || req.headers['x-owner'] !== bot.ownerDiscordId) return res.sendStatus(404);
    req.ownedBot = bot; next();
  }];
  registerBotWorkspace(app, { access, store: { save() {} }, getBotToken: () => null,
    wrap: fn => (req, res, next) => Promise.resolve(fn(req, res)).catch(next) });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/my-bots/bot1/workspace';
  const call = (path, method, body, owner = 'owner') => fetch(base + path, { method,
    headers: { 'Content-Type': 'application/json', 'x-owner': owner }, body: JSON.stringify(body) });
  try {
    assert.equal((await call('/ticket-types', 'POST', { title: 'Suporte', description: 'Ajuda' }, 'other')).status, 404);
    const type = await (await call('/ticket-types', 'POST', { title: 'Suporte', description: 'Ajuda' })).json();
    assert.equal(bot.ticketTypes[0].id, type.item.id);
    assert.equal((await call('/ticket-panels', 'POST', { title: 'Painel', description: 'Ajuda', ticketTypeIds: [type.item.id] })).status, 201);
    assert.equal((await call('/ticket-types/' + type.item.id, 'DELETE')).status, 409);
    assert.equal((await call('/runtime', 'POST', { action: 'start' })).status, 409);
    assert.equal((await call('/runtime', 'POST', { action: 'stop' })).status, 200);
    assert.equal(bot.runtimeEnabled, false);
    assert.equal((await call('/settings', 'PUT', { ticketFeedbackEnabled: false })).status, 200);
    assert.equal(bot.settings.ticketFeedbackEnabled, false);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
