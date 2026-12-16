'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyBotGrant } = require('../src/bot-grant-migration');

test('concede uma única instância sem recriá-la após exclusão', () => {
  const state = {};
  assert.equal(applyBotGrant(state, 1000), true);
  assert.equal(state.botInstances.length, 1);
  assert.equal(state.botInstances[0].ownerDiscordId, '722950845733404723');
  assert.equal(applyBotGrant(state, 2000), false);
  state.botInstances = [];
  assert.equal(applyBotGrant(state, 3000), false);
  assert.equal(state.botInstances.length, 0);
});
