'use strict';

// One-time administrative grant. No payment or bot token is fabricated.
const GRANT_KEY = 'enterprise-grant-202612-01';
const OWNER_ID = '722950845733404723';
const INSTANCE_ID = 'bot_c05c9a52deb53f8b';

function applyBotGrant(state, now = Date.now()) {
  state.appliedMigrations ||= {};
  if (state.appliedMigrations[GRANT_KEY]) return false;
  state.botInstances ||= [];
  const existing = state.botInstances.find((bot) => bot.id === INSTANCE_ID);
  if (existing && existing.ownerDiscordId !== OWNER_ID) throw new Error('Conflito de ID na concessão.');
  if (!existing) {
    state.botInstances.unshift({
      id: INSTANCE_ID, ownerDiscordId: OWNER_ID,
      planId: 'nexpay-bot-enterprise', planName: 'Enterprise',
      status: 'offline', subscriptionStatus: 'active',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 30 * 86400000).toISOString(),
      grantType: 'admin', products: [], settings: {}
    });
  }
  state.appliedMigrations[GRANT_KEY] = new Date(now).toISOString();
  return true;
}

module.exports = { applyBotGrant };
