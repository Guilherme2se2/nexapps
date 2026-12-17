'use strict';

const crypto = require('node:crypto');
const discord = require('./discord');

const snowflake = value => /^\d{17,20}$/.test(String(value || ''));
const text = (value, max) => String(value || '').trim().slice(0, max);
const id = prefix => prefix + '_' + crypto.randomBytes(8).toString('hex');

function ticketPayload(bot, kind, target) {
  const embed = { title: '🎫 ' + target.title, description: target.description, color: 0x20d990 };
  if (kind === 'panel' && target.image) embed.image = { url: target.image };
  const types = kind === 'panel' ? (target.ticketTypeIds || []).map(key =>
    (bot.ticketTypes || []).find(t => t.id === key)).filter(Boolean).slice(0, 25) : [];
  const control = kind === 'panel' && types.length
    ? { type: 3, custom_id: 'nexpay:tt:select:' + target.id, placeholder: 'Escolha o tipo de ticket',
      options: types.map(t => ({ label: t.title, value: t.id, emoji: { name: '🎫' } })) }
    : { type: 2, style: 1, custom_id: (kind === 'panel' ? 'nexpay:tp:open:' : 'nexpay:tt:open:') + target.id, label: 'Abrir ticket', emoji: { name: '🎫' } };
  return { embeds: [embed], components: [{ type: 1, components: [control] }], allowed_mentions: { parse: [] } };
}

function ticketInput(body, bot, kind, current = {}) {
  const title = text(body.title ?? current.title, 100);
  const description = text(body.description ?? current.description, 1000);
  if (title.length < 2 || !description) return { error: 'Informe nome e descrição.' };
  if (kind === 'type') return { title, description };
  const image = text(body.image ?? current.image, 1000);
  if (image) {
    try { if (new URL(image).protocol !== 'https:') throw Error(); }
    catch { return { error: 'Informe uma URL HTTPS válida para a imagem.' }; }
  }
  const ids = [...new Set(Array.isArray(body.ticketTypeIds) ? body.ticketTypeIds.map(String) : current.ticketTypeIds || [])];
  if (!ids.length || ids.length > 25 || ids.some(key => !(bot.ticketTypes || []).some(t => t.id === key)))
    return { error: 'Selecione de 1 a 25 tipos de ticket desta instância.' };
  return { title, description, image, ticketTypeIds: ids };
}

function registerBotWorkspace(router, { access, store, getBotToken, wrap }) {
  const base = '/my-bots/:id/workspace';
  const save = () => store.save();
  const tokenFor = bot => {
    const token = getBotToken(bot.id, bot.ownerDiscordId);
    if (!token) throw Error('Configure o token do bot primeiro.');
    return token;
  };
  const record = (bot, action, detail) => {
    bot.activityLogs ||= [];
    bot.activityLogs.unshift({ id: id('blog'), action, detail, at: new Date().toISOString() });
    bot.activityLogs = bot.activityLogs.slice(0, 500);
    save();
  };
  router.get(base, ...access, (req, res) => {
    const bot = req.ownedBot, s = bot.settings || {};
    res.json({ settings: {
      guildId: s.guildId || '',
      ticketFeedbackEnabled: s.ticketFeedbackEnabled !== false, ticketFeedbackMessage: s.ticketFeedbackMessage || '',
      ticketLogChannelId: s.ticketLogChannelId || '', salesLogChannelId: s.salesLogChannelId || '',
      systemLogChannelId: s.systemLogChannelId || '', welcomeChannelId: s.welcomeChannelId || '', logGuildId: s.logGuildId || ''
      , managementRoles: s.managementRoles || {}, ticketAssigneeIds: s.ticketAssigneeIds || []
    }, runtime: { enabled: bot.runtimeEnabled !== false, status: bot.status }, ticketTypes: bot.ticketTypes || [], ticketPanels: bot.ticketPanels || [] });
  });
  router.post(base + '/runtime', ...access, (req, res) => {
    const bot = req.ownedBot, action = req.body?.action;
    if (!['start', 'stop', 'restart'].includes(action)) return res.status(400).json({ error: 'Ação inválida.' });
    if (action !== 'stop' && (bot.subscriptionStatus !== 'active' || Date.parse(bot.expiresAt) <= Date.now() || !bot.settings?.discordBotTokenEncrypted))
      return res.status(409).json({ error: 'Configure o token e mantenha a assinatura ativa.' });
    bot.runtimeEnabled = action !== 'stop';
    if (action === 'restart') bot.runtimeRevision = (Number(bot.runtimeRevision) || 0) + 1;
    record(bot, 'Execução do bot', action === 'stop' ? 'Desligar' : action === 'restart' ? 'Reiniciar' : 'Iniciar');
    res.json({ ok: true });
  });
  router.put(base + '/settings', ...access, wrap(async (req, res) => {
    const bot = req.ownedBot, body = req.body || {}, s = bot.settings || {};
    const changes = {};
    if ('managementRoles' in body || 'ticketAssigneeIds' in body) {
      const guildId = String(s.guildId || '');
      if (!snowflake(guildId)) return res.status(400).json({ error: 'Configure o servidor primeiro.' });
      const areas = ['products', 'panels', 'tickets', 'sales', 'logs'];
      const roles = body.managementRoles ?? s.managementRoles ?? {};
      const assignees = body.ticketAssigneeIds ?? s.ticketAssigneeIds ?? [];
      if (!roles || typeof roles !== 'object' || !Array.isArray(assignees) || assignees.length > 25 || assignees.some(id => !snowflake(id)) ||
        areas.some(area => !Array.isArray(roles[area] || []) || (roles[area] || []).length > 25 || (roles[area] || []).some(id => !snowflake(id))))
        return res.status(400).json({ error: 'Cargos ou atendentes inválidos.' });
      try {
        const token = tokenFor(bot);
        const available = await discord.apiRequest(token, 'GET', '/guilds/' + guildId + '/roles');
        if (areas.some(area => (roles[area] || []).some(id => id === guildId || !available.some(r => r.id === id))))
          return res.status(400).json({ error: 'Selecione cargos específicos deste servidor.' });
        if (assignees.length && !snowflake(s.supportRoleId)) return res.status(400).json({ error: 'Configure o cargo de suporte primeiro.' });
        for (const id of assignees) {
          const member = await discord.apiRequest(token, 'GET', '/guilds/' + guildId + '/members/' + id);
          if (!(member.roles || []).includes(s.supportRoleId)) return res.status(400).json({ error: 'Cada atendente precisa ter o cargo de suporte.' });
        }
      } catch (error) { return res.status(400).json({ error: error.message }); }
      changes.managementRoles = Object.fromEntries(areas.map(area => [area, [...new Set(roles[area] || [])]]));
      changes.ticketAssigneeIds = [...new Set(assignees)];
    }
    if ('ticketFeedbackEnabled' in body) {
      if (typeof body.ticketFeedbackEnabled !== 'boolean') return res.status(400).json({ error: 'Feedback inválido.' });
      changes.ticketFeedbackEnabled = body.ticketFeedbackEnabled;
    }
    if ('ticketFeedbackMessage' in body) changes.ticketFeedbackMessage = text(body.ticketFeedbackMessage, 500);
    const keys = ['ticketLogChannelId', 'salesLogChannelId', 'systemLogChannelId', 'welcomeChannelId'];
    for (const key of keys) if (key in body) {
      const value = text(body[key], 20);
      if (value && !snowflake(value)) return res.status(400).json({ error: 'Canal inválido.' });
      changes[key] = value;
    }
    const channels = keys.map(key => changes[key] ?? s[key] ?? '').filter(Boolean);
    if (keys.some(key => key in changes) && channels.length) {
      const guildId = String(s.guildId || '');
      if (!snowflake(guildId)) return res.status(400).json({ error: 'Configure o servidor Discord primeiro.' });
      try {
        const token = tokenFor(bot);
        for (const channelId of new Set(channels)) {
          const channel = await discord.apiRequest(token, 'GET', '/channels/' + channelId);
          if (String(channel.guild_id) !== guildId || ![0, 5].includes(channel.type)) throw Error('Selecione canais de texto do servidor configurado.');
        }
        changes.logGuildId = guildId;
      } catch (error) { return res.status(400).json({ error: error.message }); }
    }
    bot.settings = { ...s, ...changes };
    record(bot, 'Configurações de atendimento atualizadas', 'Logs e feedback');
    res.json({ ok: true });
  }));
  for (const kind of ['type', 'panel']) {
    const collection = kind === 'type' ? 'ticketTypes' : 'ticketPanels';
    const route = base + '/ticket-' + (kind === 'type' ? 'types' : 'panels');
    router.post(route, ...access, (req, res) => {
      const input = ticketInput(req.body || {}, req.ownedBot, kind);
      if (input.error) return res.status(400).json(input);
      const item = { ...input, id: id(kind === 'type' ? 'tt' : 'tp'), createdAt: new Date().toISOString() };
      (req.ownedBot[collection] ||= []).push(item);
      record(req.ownedBot, 'Ticket atualizado', item.title);
      res.status(201).json({ item });
    });
    router.put(route + '/:itemId', ...access, wrap(async (req, res) => {
      const bot = req.ownedBot, item = (bot[collection] || []).find(t => t.id === req.params.itemId);
      if (!item) return res.status(404).json({ error: 'Registro não encontrado.' });
      const input = ticketInput(req.body || {}, bot, kind, item);
      if (input.error) return res.status(400).json(input);
      Object.assign(item, input); record(bot, 'Ticket atualizado', item.title);
      let warning;
      const targets = kind === 'type'
        ? [{ kind, item }, ...(bot.ticketPanels || []).filter(p => (p.ticketTypeIds || []).includes(item.id)).map(p => ({ kind: 'panel', item: p }))]
        : [{ kind, item }];
      for (const target of targets) {
        const publications = [...(target.item.publications || [])];
        if (target.item.messageId && target.item.channelId && !publications.some(p => p.messageId === target.item.messageId))
          publications.push({ messageId: target.item.messageId, channelId: target.item.channelId });
        for (const pub of publications) {
          try { await discord.apiRequest(tokenFor(bot), 'PATCH', '/channels/' + pub.channelId + '/messages/' + pub.messageId, ticketPayload(bot, target.kind, target.item)); }
          catch { warning = 'Salvo no site. Não foi possível atualizar uma publicação no Discord.'; }
        }
      }
      res.json({ item, warning });
    }));
    router.delete(route + '/:itemId', ...access, (req, res) => {
      const bot = req.ownedBot, item = (bot[collection] || []).find(t => t.id === req.params.itemId);
      if (!item) return res.status(404).json({ error: 'Registro não encontrado.' });
      if (kind === 'type' && (bot.ticketPanels || []).some(p => (p.ticketTypeIds || []).includes(item.id)))
        return res.status(409).json({ error: 'Remova o tipo dos painéis antes de excluir.' });
      bot[collection] = bot[collection].filter(t => t.id !== item.id);
      record(bot, 'Ticket excluído', item.title);
      res.json({ ok: true });
    });
    router.post(route + '/:itemId/publish', ...access, wrap(async (req, res) => {
      const bot = req.ownedBot, item = (bot[collection] || []).find(t => t.id === req.params.itemId);
      const guildId = String(bot.settings?.guildId || ''), channelId = String(req.body?.channelId || '');
      if (!item) return res.status(404).json({ error: 'Registro não encontrado.' });
      if (bot.subscriptionStatus !== 'active' || Date.parse(bot.expiresAt) <= Date.now())
        return res.status(409).json({ error: 'Assinatura inativa.' });
      if (!snowflake(guildId) || !snowflake(channelId)) return res.status(400).json({ error: 'Configure o servidor e selecione um canal.' });
      if (kind === 'panel' && !(item.ticketTypeIds || []).length) return res.status(400).json({ error: 'Selecione os tipos de ticket.' });
      try {
        const token = tokenFor(bot);
        const channel = await discord.apiRequest(token, 'GET', '/channels/' + channelId);
        if (String(channel.guild_id) !== guildId || ![0, 5].includes(channel.type)) throw Error('Canal fora do servidor configurado.');
        const message = await discord.apiRequest(token, 'POST', '/channels/' + channelId + '/messages', ticketPayload(bot, kind, item));
        item.guildId = guildId;
        if (kind === 'panel') { item.channelId = channelId; item.messageId = message.id; }
        (item.publications ||= []).push({ channelId, messageId: message.id, guildId });
        record(bot, 'Ticket publicado', item.title);
        res.json({ ok: true, messageId: message.id });
      } catch (error) { res.status(400).json({ error: error.message }); }
    }));
  }
}

module.exports = { registerBotWorkspace, ticketPayload, ticketInput };
