'use strict';
const discord = require('./discord');

async function sendDiscordLog(token, bot, kind, guildId, title, fields = []) {
  const settings = bot.settings || {};
  const channelId = String(kind === 'tickets' ? settings.ticketLogChannelId || '' :
    kind === 'sales' ? settings.salesLogChannelId || '' : settings.systemLogChannelId || '');
  const expectedGuild = String(settings.logGuildId || settings.guildId || guildId || '');
  if (!token || !/^\d{17,20}$/.test(channelId) || !/^\d{17,20}$/.test(expectedGuild) ||
      (guildId && String(guildId) !== expectedGuild)) return false;
  try {
    const channel = await discord.apiRequest(token, 'GET', '/channels/' + channelId);
    if (String(channel.guild_id) !== expectedGuild || ![0, 5].includes(channel.type)) return false;
    await discord.apiRequest(token, 'POST', '/channels/' + channelId + '/messages', {
      allowed_mentions: { parse: [] },
      embeds: [{ title: String(title).slice(0, 256), color: kind === 'tickets' ? 0x5865f2 : 0x20d990,
        fields: fields.filter(f => f && f.value != null).slice(0, 25).map(f => ({
          name: String(f.name || 'Detalhe').slice(0, 256), value: String(f.value).slice(0, 1024) || '—', inline: Boolean(f.inline)
        })), footer: { text: 'Nex Pay • Logs' }, timestamp: new Date().toISOString() }]
    });
    return true;
  } catch (error) {
    console.warn(`[discord-log:${bot.id}:${kind}] ${error.message}`);
    return false;
  }
}
module.exports = { sendDiscordLog };
