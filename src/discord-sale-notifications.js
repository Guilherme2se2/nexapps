'use strict';

const discord = require('./discord');
const { sendDiscordLog } = require('./discord-logs');
const active = new Set();
function hasSaleLog(bot, order) {
  return Boolean(bot?.settings?.salesLogChannelId && bot.settings.logConfiguredAt &&
    Date.parse(order.paidAt || '') >= Date.parse(bot.settings.logConfiguredAt));
}
async function notifyApprovedSale(state, order, getToken, save) {
  if (order.status !== 'approved' || order.discordSaleNotifiedAt || active.has(order.id)) return;
  const bot = (state.botInstances || []).find(b => b.id === order.botInstanceId && b.ownerDiscordId === order.ownerDiscordId);
  if (!bot) return;
  const configured = hasSaleLog(bot, order);
  if (!configured && !/^\d{17,20}$/.test(String(order.discordSaleChannelId || ''))) return;
  active.add(order.id);
  try {
    const token = getToken(bot.id, bot.ownerDiscordId);
    if (!token) return;
    if (configured) {
      const sent = await sendDiscordLog(token, bot, 'sales', bot.settings.logGuildId, '✅ Pagamento aprovado', [
        { name: 'Produto', value: order.productName }, { name: 'Pedido', value: order.id },
        { name: 'Comprador', value: order.customerDiscordId ? '<@' + order.customerDiscordId + '>' : order.customerName },
        { name: 'Total', value: Number(order.amount || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) }
      ]);
      if (!sent) return;
      order.discordSaleNotifiedAt = new Date().toISOString(); save(); return;
    }
    await discord.apiRequest(token, 'POST', '/channels/' + order.discordSaleChannelId + '/messages', {
      embeds: [{ title: '✅ Pagamento aprovado', color: 0x20d990,
        description: '**' + String(order.productName || 'Produto').slice(0, 100) + '**\nComprador: ' +
          String(order.customerName || 'Cliente').slice(0, 100) + '\nTotal: ' +
          Number(order.amount || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
        footer: { text: 'Nex Pay • Pedido ' + order.id } }], allowed_mentions: { parse: [] }
    });
    order.discordSaleNotifiedAt = new Date().toISOString();
    save();
  } finally { active.delete(order.id); }
}
module.exports = { notifyApprovedSale, hasSaleLog };
