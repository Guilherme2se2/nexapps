'use strict';

function landingData(state) {
  const orders = (state.orders || []).filter(o => o.status === 'approved' && o.botProductId && o.botInstanceId);
  const guilds = new Set((state.botInstances || []).filter(b => b.status === 'online' && b.settings?.guildId).map(b => b.settings.guildId));
  const plans = (state.products || []).filter(p => p.kind === 'bot-plan' && p.active).map(p => ({
    id: p.id, name: p.name, price: p.price, durationDays: p.durationDays || 30, basePlanId: p.basePlanId || p.id
  }));
  return {
    stats: { servers: guilds.size, sales: orders.length, volume: Math.round(orders.reduce((sum, o) => sum + (Number(o.amount) || 0), 0) * 100) / 100,
      delivered: orders.filter(o => o.deliveryStatus === 'delivered').length },
    plans
  };
}

module.exports = { landingData };
