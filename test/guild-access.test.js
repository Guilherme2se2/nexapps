'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuildAccess } = require('../bot/guild-access');

test('permite apenas proprietário da instância e dono verificado do servidor configurado', async () => {
  const guildId = '222222222222222222';
  const instance = { ownerDiscordId: '111111111111111111', settings: { guildId } };
  let owner = '333333333333333333';
  const discord = { apiRequest: async () => ({ id: guildId, owner_id: owner }) };
  const access = createGuildAccess(instance, discord, 'test');
  const interaction = (id, guild = guildId) => ({ guild_id: guild, member: { user: { id } } });
  assert.equal(access.canManage(interaction(owner)), false);
  await access.refresh();
  assert.equal(access.canManage(interaction(owner)), true);
  assert.equal(access.canManage(interaction(instance.ownerDiscordId)), true);
  assert.equal(access.canManage(interaction('444444444444444444')), false);
  assert.equal(access.canManage(interaction(owner, '555555555555555555')), false);
  owner = '666666666666666666';
  await access.refresh();
  assert.equal(access.canManage(interaction('333333333333333333')), false);
  assert.equal(access.canManage(interaction(owner)), true);
});
