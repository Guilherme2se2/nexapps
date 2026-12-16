'use strict';

function createGuildAccess(instance, discord, token) {
  let cached = null;
  let pending = null;
  async function refresh() {
    const guildId = String(instance.settings?.guildId || '');
    if (!/^\d{17,20}$/.test(guildId)) return;
    if (pending) return pending;
    pending = discord.apiRequest(token, 'GET', '/guilds/' + guildId).then(guild => {
      if (String(guild.id) !== guildId || !/^\d{17,20}$/.test(String(guild.owner_id || ''))) throw new Error('Servidor inválido.');
      cached = { guildId, ownerId: String(guild.owner_id), expires: Date.now() + 60000 };
    }).catch(() => { cached = null; }).finally(() => { pending = null; });
    return pending;
  }
  function canManage(i) {
    const user = String(i.member?.user?.id || i.user?.id || '');
    const guild = String(i.guild_id || '');
    if (!user || !guild || guild !== String(instance.settings?.guildId || '')) return false;
    if (user === String(instance.ownerDiscordId)) return true;
    if (!cached || cached.guildId !== guild || cached.expires <= Date.now()) {
      void refresh();
      return false;
    }
    if (cached.expires - Date.now() < 30000) void refresh();
    return user === cached.ownerId;
  }
  return { refresh, canManage };
}
module.exports = { createGuildAccess };
