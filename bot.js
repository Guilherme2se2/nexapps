'use strict';

require('dotenv').config();
const store = require('./src/store');
const api = require('./src/api');
const discord = require('./src/discord');
const salesPanels = require('./src/discord-sales-panels');
const { createSalesInstance } = require('./bot/sales-instance');

const checkout = api.createApi().discordCheckout;
const runtimes = [];
const state = store.getState();
const token = String(process.env.DISCORD_TOKEN || '').trim();

if (token) {
  const guildId = String(process.env.GUILD_ID || '').trim();
  const ownerDiscordId = String(process.env.OWNER_DISCORD_ID || '').trim();
  if (!/^\d{17,20}$/.test(guildId) || !/^\d{17,20}$/.test(ownerDiscordId)) {
    console.error('Configure GUILD_ID e OWNER_DISCORD_ID no ambiente.');
    process.exit(1);
  }
  let instance = state.botInstances.find(item => item.id === 'standalone');
  if (!instance) {
    instance = { id: 'standalone', ownerDiscordId, settings: {}, products: [], status: 'offline' };
    state.botInstances.push(instance);
  }
  instance.subscriptionStatus = 'active';
  instance.expiresAt = '9999-12-31T23:59:59.999Z';
  instance.ownerDiscordId = ownerDiscordId;
  instance.settings ||= {};
  instance.settings.guildId = guildId;
  store.save();
  const client = createSalesInstance({ instance, token, discord, store, createCheckout: checkout });
  runtimes.push(client);
} else {
  for (const instance of state.botInstances || []) {
    if (instance.runtimeEnabled === false || instance.subscriptionStatus !== 'active' ||
        !(Date.parse(instance.expiresAt) > Date.now())) continue;
    try {
      const instanceToken = api.getBotToken(instance.id, instance.ownerDiscordId);
      if (!instanceToken) continue;
      runtimes.push(createSalesInstance({ instance, token: instanceToken, discord, store, createCheckout: checkout }));
    } catch (error) {
      console.error('[bot] ' + error.message);
    }
  }
}
if (!runtimes.length) {
  console.error('Configure DISCORD_TOKEN, GUILD_ID e OWNER_DISCORD_ID para iniciar o bot.');
  process.exit(1);
}
for (const client of runtimes) client.start();
// Reconcile pending payments without a public webhook.
let syncing = false;
async function reconcilePayments() {
  if (syncing) return;
  syncing = true;
  try {
    for (const order of state.orders || []) {
      if (order.botInstanceId && order.status === 'pending') await api.syncOrderStatus(order);
    }
  } catch (error) {
    console.error('[pagamentos] ' + error.message);
  } finally {
    syncing = false;
  }
}
void reconcilePayments();
setInterval(() => void reconcilePayments(), 30000).unref();
function shutdown() {
  for (const client of runtimes) client.stop();
  setTimeout(() => process.exit(0), 500);
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
