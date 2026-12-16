'use strict';

const crypto = require('crypto');
const discord = require('./discord');
const { decryptSensitive } = require('./secret-box');

function log(bot, action, detail) {
  if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
  bot.activityLogs.unshift({ id: `blog_${crypto.randomBytes(5).toString('hex')}`, action, detail, at: new Date().toISOString() });
  bot.activityLogs = bot.activityLogs.slice(0, 500);
}

/** Idempotent delivery after a verified payment; stock reservations are consumed at most once. */
async function deliverBotOrder(state, order, save) {
  if (!order || order.status !== 'approved' || !order.botInstanceId || !order.botProductId) return { skipped: true };
  if (order.deliveryStatus === 'delivered' || order.deliveryStatus === 'manual') return { skipped: true };
  if (order.deliveryStatus === 'sending' && Date.now() - Date.parse(order.deliveryStartedAt || 0) < 60000) return { skipped: true };
  if (order.deliveryStatus === 'failed' && Date.parse(order.deliveryRetryAt || 0) > Date.now()) return { skipped: true };
  const bot = (state.botInstances || []).find((item) => item.id === order.botInstanceId && item.ownerDiscordId === order.ownerDiscordId);
  const product = bot && (bot.products || []).find((item) => item.id === order.botProductId);
  if (!bot || !product) return { skipped: true };
  if (product.deliveryType !== 'automatic') {
    order.deliveryStatus = 'manual';
    log(bot, 'Entrega manual necessária', `${product.name} · ${order.id}`);
    save();
    return { manual: true };
  }
  if (!/^\d{17,20}$/.test(String(order.customerDiscordId || ''))) {
    order.deliveryStatus = 'manual';
    log(bot, 'Entrega manual necessária', `${product.name} · comprador sem Discord vinculado`);
    save();
    return { manual: true };
  }
  const encrypted = bot.settings?.discordBotTokenEncrypted;
  if (!encrypted) {
    order.deliveryStatus = 'manual';
    log(bot, 'Entrega manual necessária', `${product.name} · bot Discord sem token configurado`);
    save();
    return { manual: true };
  }
  const stockIds = order.stockItemIds?.length ? order.stockItemIds : [order.stockItemId];
  const stocks = product.stockMode === 'finite' ? (product.stockItems || []).filter((item) => stockIds.includes(item.id) && item.reservedOrderId === order.id && ['sold', 'reserved'].includes(item.status)) : [];
  if (product.stockMode === 'finite' && stocks.length !== stockIds.length) {
    order.deliveryStatus = 'failed';
    order.deliveryError = 'O item reservado não foi encontrado no estoque.';
    log(bot, 'Falha na entrega', `${product.name} · ${order.id}`);
    save();
    return { error: order.deliveryError };
  }
  order.deliveryStatus = 'sending';
  order.deliveryStartedAt = new Date().toISOString();
  save();
  try {
    const token = decryptSensitive(encrypted);
    if (product.deliveryRoleId) await discord.addGuildRole(token, bot.settings.guildId, order.customerDiscordId, product.deliveryRoleId);
    const variables = {
      cliente: order.customerName || 'Cliente', produto: product.name,
      valor: `R$ ${Number(order.amount || 0).toFixed(2)}`, pedido: order.id,
      servidor: bot.settings.guildId || '', estoque: stocks.map((item) => item.value).join('\n')
    };
    let message = String(product.deliveryMessage || 'Sua compra de {produto} foi confirmada.');
    const includesStock = message.includes('{estoque}');
    message = message.replace(/\{(cliente|produto|valor|pedido|servidor|estoque)\}/g, (_, key) => variables[key]);
    if (stocks.length && !includesStock) message += `\n\n${variables.estoque}`;
    const characters = Array.from(message);
    const parts = [];
    for (let offset = 0; offset < characters.length; offset += 1500) parts.push(characters.slice(offset, offset + 1500).join(''));
    for (let index = Number(order.deliveryPartIndex) || 0; index < parts.length; index++) {
      await discord.sendDirectMessage(token, order.customerDiscordId, {
        allowed_mentions: { parse: [] },
        embeds: [{ title: '✅ Pagamento confirmado', color: 0x20d990,
          description: '📦 **' + String(product.name).slice(0, 100) + '**\n\n🎁 ' + parts[index],
          footer: { text: ('Nex Pay • Pedido ' + order.id + (parts.length > 1 ? ' · ' + (index + 1) + '/' + parts.length : '')).slice(0, 2048) }
        }]
      });
      order.deliveryPartIndex = index + 1;
      save();
    }
    order.deliveryStatus = 'delivered';
    order.deliveredAt = new Date().toISOString();
    delete order.deliveryError; delete order.deliveryRetryAt;
    for (const item of stocks) { item.status = 'delivered'; item.deliveredAt = order.deliveredAt; }
    log(bot, 'Produto entregue por mensagem privada', `${product.name} · ${order.id}`);
    save();
    return { delivered: true };
  } catch (error) {
    order.deliveryAttemptCount = (Number(order.deliveryAttemptCount) || 0) + 1;
    order.deliveryStatus = order.deliveryAttemptCount >= 8 ? 'manual' : 'failed';
    order.deliveryError = String(error.message || 'Falha na API do Discord.').slice(0, 300);
    if (order.deliveryStatus === 'failed') order.deliveryRetryAt = new Date(Date.now() + Math.min(3600000, 30000 * (2 ** order.deliveryAttemptCount))).toISOString();
    log(bot, order.deliveryStatus === 'manual' ? 'Entrega transferida para manual' : 'Falha na entrega', `${product.name} · ${order.id} · ${order.deliveryError}`);
    save();
    return { error: order.deliveryError };
  }
}

module.exports = { deliverBotOrder };
