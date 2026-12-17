'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLocalPanel } = require('../bot/local-panel');

test('painel local restringe alterações e cria cupons da instância', async () => {
  const instance = { id: 'bot1', ownerDiscordId: '123', coupons: [] };
  const state = { orders: [] };
  const store = { getState: () => state, save() {} };
  const panel = createLocalPanel({ instance, store, token: '', callback: (...args) => args,
    reply: (...args) => args, v2: x => x, container: (...x) => x, text: x => x,
    row: (...x) => x, button: (...x) => x });
  const interaction = { user: { id: '123' }, data: { components: [
    { components: [{ custom_id: 'code', value: 'TESTE' }, { custom_id: 'type', value: 'percent' }, { custom_id: 'value', value: '10' }] }
  ] } };
  await panel.handle({ ...interaction, user: { id: '999' } }, 'nexpay:local:couponsave');
  assert.equal(instance.coupons.length, 0);
  await panel.handle(interaction, 'nexpay:local:couponsave');
  assert.equal(instance.coupons[0].code, 'TESTE');
  assert.equal(instance.coupons[0].value, 10);
  await panel.handle(interaction, 'nexpay:local:couponsave');
  assert.equal(instance.coupons.length, 1);
});

test('configuração de logs apresenta três seletores de canais', async () => {
  const instance = { ownerDiscordId: '123', settings: { ticketLogChannelId: '22222222222222222' } };
  const panel = createLocalPanel({ instance, store: { getState: () => ({}) }, token: '',
    callback: (i, token, type, data) => data, reply() {}, v2: x => x, container: (...x) => x,
    text: x => x, row: (...components) => ({ type: 1, components }), button() {} });
  const data = await panel.handle({ user: { id: '123' }, guild_id: '11111111111111111' }, 'nexpay:local:logconfig');
  assert.deepEqual(data.components.map(r => r.components[0].type), [8, 8, 8]);
  assert.equal(data.components[0].components[0].default_values[0].id, '22222222222222222');
});

test('dono do servidor consulta apenas pedidos do servidor sem acessar Pix', async () => {
  const guildId = '222222222222222222';
  const instance = { id: 'bot', ownerDiscordId: '111111111111111111', settings: { guildId } };
  const state = { orders: [
    { id: 'local', botInstanceId: 'bot', ownerDiscordId: instance.ownerDiscordId, discordSaleGuildId: guildId, status: 'approved', amount: 10 },
    { id: 'outro', botInstanceId: 'bot', ownerDiscordId: instance.ownerDiscordId, discordSaleGuildId: '333333333333333333' }
  ] };
  const panel = createLocalPanel({ instance, store: { getState: () => state }, token: '',
    canManage: i => i.guild_id === guildId, callback: (i, token, type, data) => data,
    reply: (i, data) => data, v2: x => x, container: (...x) => x, text: x => x,
    row: (...x) => x, button: (...x) => x });
  const interaction = { guild_id: guildId, user: { id: '444444444444444444' } };
  const result = await panel.handle(interaction, 'nexpay:local:orders');
  assert.ok(JSON.stringify(result).includes('local'));
  assert.ok(!JSON.stringify(result).includes('outro'));
  const denied = await panel.handle(interaction, 'nexpay:local:pix');
  assert.equal(denied.error, undefined);
  assert.match(denied.content, /exclusivo/);
});
