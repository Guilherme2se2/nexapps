'use strict';

const crypto = require('crypto');
const CART_TTL = 5 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

function recoveryMessage(record, daily = false) {
  const controls = [{ type: 2, style: 5, label: 'Retomar compra', url: `https://discord.com/channels/${record.guildId}${record.sourceChannelId ? '/' + record.sourceChannelId : ''}` }];
  controls.push({ type: 2, style: 4, label: 'Parar lembretes', custom_id: `nexpay:recovery:stop:${record.id}` });
  return { embeds: [{ title: daily ? '🛒 Lembrete da sua compra' : '⏳ Carrinho encerrado', color: 0x20d990,
    description: `📦 **${String(record.productName).slice(0, 100)}**\n\n${daily ? 'Seu produto ainda está disponível para compra.' : 'Seu carrinho foi fechado após 5 minutos. Você pode iniciar uma nova compra.'}` }],
    components: [{ type: 1, components: controls }], allowed_mentions: { parse: [] } };
}

async function processCartRecovery({ state, save, discord, getBotToken, now = Date.now() }) {
  state.cartRecoveries ||= [];
  const tokenFor = bot => {
    try { return getBotToken(bot.id, bot.ownerDiscordId); }
    catch (error) { console.warn(`[carrinhos:${bot.id}] ${error.message}`); return null; }
  };
  for (const bot of state.botInstances || []) {
    const token = tokenFor(bot);
    if (!token || bot.subscriptionStatus !== 'active' || Date.parse(bot.expiresAt) <= now) continue;
    for (const [key, cart] of Object.entries(bot.salesCarts || {})) {
      if (!cart?.channelId || !cart.buyerId || !cart.guildId || cart.orderId || cart.checkoutStartedAt || cart.closing) continue;
      const created = Date.parse(cart.createdAt || cart.updatedAt || '');
      if (!Number.isFinite(created) || now - created < CART_TTL) continue;
      cart.closing = true;
      try {
        try { await discord.apiRequest(token, 'DELETE', '/channels/' + cart.channelId); }
        catch (error) { if (error.status !== 404) throw error; }
        delete bot.salesCarts[key];
        bot.abandonedCartCount = (Number(bot.abandonedCartCount) || 0) + 1;
        const product = (bot.products || []).find(p => p.id === cart.productId);
        const previous = state.cartRecoveries.filter(r => r.botId === bot.id && r.buyerId === cart.buyerId);
        if (product && /^\d{17,20}$/.test(cart.buyerId) && !previous.some(r => r.status === 'stopped' ||
          (r.productId === cart.productId && ['offered', 'active'].includes(r.status)))) {
          const record = { id: crypto.randomBytes(8).toString('hex'), botId: bot.id, buyerId: cart.buyerId, productId: cart.productId,
            productName: product.name, guildId: cart.guildId, sourceChannelId: cart.sourceChannelId || '', createdAt: new Date(now).toISOString(), status: 'active' };
          state.cartRecoveries.push(record);
        }
        save();
      } catch { cart.closing = false; }
    }
  }
  for (const record of state.cartRecoveries) {
    if (!['offered', 'active'].includes(record.status)) continue;
    const purchased = (state.orders || []).some(o => o.botInstanceId === record.botId &&
      o.customerDiscordId === record.buyerId && o.status === 'approved' && Date.parse(o.paidAt || o.createdAt) >= Date.parse(record.createdAt));
    if (purchased) { record.status = 'completed'; save(); continue; }
    const bot = (state.botInstances || []).find(b => b.id === record.botId);
    if (!bot || bot.subscriptionStatus !== 'active' || Date.parse(bot.expiresAt) <= now || !(bot.products || []).some(p => p.id === record.productId && p.active !== false)) continue;
    if (record.status === 'offered' && record.offerSentAt) continue;
    if (record.status === 'active' && Date.parse(record.nextSendAt || '') > now) continue;
    if (Date.parse(record.retryAt || '') > now) continue;
    const token = tokenFor(bot);
    if (!token) continue;
    try {
      await discord.sendDirectMessage(token, record.buyerId, recoveryMessage(record, Boolean(record.offerSentAt)));
      if (!record.offerSentAt) record.offerSentAt = new Date(now).toISOString();
      record.nextSendAt = new Date(now + DAY).toISOString();
      delete record.retryAt;
    } catch {
      record.retryAt = new Date(now + DAY).toISOString();
    }
    save();
  }
}

module.exports = { CART_TTL, DAY, recoveryMessage, processCartRecovery };
