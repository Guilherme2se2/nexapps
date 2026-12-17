'use strict';

const AREAS = {
  products: ['setproduto', 'produto', 'pm', 'estoque', 'stock'],
  panels: ['criarpainel', 'setpainel'],
  tickets: ['tickets', 'createticket', 'ticketlist', 'ticketconfig', 'ticketsettings', 'tt', 'tp'],
  sales: ['vendas', 'pedidos', 'pagamentos', 'orders', 'payments', 'coupons', 'cupom', 'couponnew', 'couponsave', 'coupontoggle'],
  logs: ['logs', 'logconfig', 'logchannel', 'logsave']
};
function areaFor(interaction) {
  const id = String(interaction.data?.custom_id || '');
  const parts = id.split(':');
  const action = parts[1] === 'hub' || parts[1] === 'local' ? parts[2] : parts[1];
  return Object.keys(AREAS).find(area => AREAS[area].includes(action));
}
function delegatedAreas(interaction, instance) {
  if (!interaction.guild_id || String(interaction.guild_id) !== String(instance.settings?.guildId || '')) return [];
  const roles = new Set((interaction.member?.roles || []).map(String));
  const configured = instance.settings?.managementRoles || {};
  return Object.keys(AREAS).filter(area => (configured[area] || []).some(role => roles.has(String(role))));
}
function canDelegate(interaction, instance) {
  const area = areaFor(interaction);
  return Boolean(area && delegatedAreas(interaction, instance).includes(area));
}
module.exports = { AREAS, areaFor, delegatedAreas, canDelegate };
