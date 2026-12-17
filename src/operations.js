'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { encryptSensitive } = require('./secret-box');

function backupState(state, directory, now = new Date()) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const day = now.toISOString().slice(0, 10);
  const destination = path.join(directory, 'store-' + day + '.enc');
  if (fs.existsSync(destination)) return false;
  const encrypted = encryptSensitive(JSON.stringify(state));
  const temporary = destination + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  fs.writeFileSync(temporary, encrypted, { mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, destination);
  const files = fs.readdirSync(directory).filter(name => /^store-\d{4}-\d{2}-\d{2}\.enc$/.test(name)).sort();
  // Retain older backups. Removal is an explicit operator action.
  return { destination, count: files.length };
}

function ticketMetrics(tickets) {
  const staff = new Map();
  let duration = 0, closedWithTime = 0, ratings = 0, ratingSum = 0;
  for (const ticket of tickets) {
    if (ticket.status !== 'closed') continue;
    const start = Date.parse(ticket.createdAt), end = Date.parse(ticket.closedAt);
    const elapsed = Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : null;
    if (elapsed !== null) { duration += elapsed; closedWithTime++; }
    const rating = Number(ticket.rating);
    if (rating >= 1 && rating <= 5) { ratings++; ratingSum += rating; }
    if (ticket.assignedUserId) {
      const entry = staff.get(ticket.assignedUserId) || { userId: ticket.assignedUserId, closed: 0, duration: 0, timed: 0, ratingSum: 0, ratings: 0 };
      entry.closed++;
      if (elapsed !== null) { entry.duration += elapsed; entry.timed++; }
      if (rating >= 1 && rating <= 5) { entry.ratingSum += rating; entry.ratings++; }
      staff.set(ticket.assignedUserId, entry);
    }
  }
  return { open: tickets.filter(t => t.status === 'open').length, closed: tickets.filter(t => t.status === 'closed').length,
    averageMs: closedWithTime ? duration / closedWithTime : null, averageRating: ratings ? ratingSum / ratings : null,
    staff: [...staff.values()].map(s => ({ userId: s.userId, closed: s.closed, averageMs: s.timed ? s.duration / s.timed : null, averageRating: s.ratings ? s.ratingSum / s.ratings : null })) };
}

function botHealth(bot, tickets = [], orders = []) {
  const products = bot.products || [];
  const lowStock = products.filter(p => p.active !== false && p.stockMode === 'finite' &&
    (p.stockItems || []).filter(i => i.status === 'available').length <= Number(bot.settings?.lowStockAlert ?? 3));
  const publications = bot.salesPublications || [];
  const alerts = [];
  for (const issue of bot.runtimeDiagnostics?.issues || []) alerts.push({ key: 'permission:' + issue, message: issue });
  if (bot.status !== 'online' && bot.runtimeEnabled !== false && bot.subscriptionStatus === 'active')
    alerts.push({ key: 'offline', message: bot.runtimeError || 'Bot desconectado.' });
  if (bot.runtimeError && !alerts.some(a => a.message === bot.runtimeError)) alerts.push({ key: 'runtime', message: bot.runtimeError });
  if (lowStock.length) alerts.push({ key: 'stock', message: lowStock.length + ' produto(s) com estoque baixo.' });
  const failed = publications.filter(p => p.error);
  if (failed.length) alerts.push({ key: 'publications', message: failed.length + ' publicação(ões) com falha.' });
  const pending = orders.filter(o => o.status === 'approved' && o.deliveryStatus === 'failed');
  if (pending.length) alerts.push({ key: 'delivery', message: pending.length + ' entrega(s) pendente(s) por falha.' });
  const refused = orders.filter(o => o.status === 'refused' && Date.parse(o.createdAt) > Date.now() - 86400000);
  if (refused.length) alerts.push({ key: 'payments', message: refused.length + ' pagamento(s) recusado(s) nas últimas 24 horas.' });
  const carts = Object.values(bot.salesCarts || {});
  return { alerts, tickets: ticketMetrics(tickets), carts: {
    open: carts.filter(c => !c.orderId).length, checkout: carts.filter(c => c.orderId).length,
    abandoned: Number(bot.abandonedCartCount || 0)
  }, status: bot.status, checkedAt: new Date().toISOString() };
}

function recordAudit(bot, actorId, action) {
  bot.auditLogs ||= [];
  bot.auditLogs.unshift({ id: crypto.randomUUID(), actorId: String(actorId || 'system'), action, at: new Date().toISOString() });
  bot.auditLogs = bot.auditLogs.slice(0, 500);
}

function availableAssignees(ids, tickets) {
  return [...new Set(ids)].map(id => ({ id, load: tickets.filter(t => t.status === 'open' && t.assignedUserId === id).length }))
    .sort((a, b) => a.load - b.load || a.id.localeCompare(b.id)).map(entry => entry.id);
}

function channelPermissions(guild, member, roles, channel, botId) {
  if (!member || !guild || !channel) return 0n;
  if (String(guild.owner_id) === String(botId)) return (1n << 63n) - 1n;
  const memberRoles = new Set([String(guild.id), ...(member.roles || []).map(String)]);
  let permissions = 0n;
  for (const role of roles) if (memberRoles.has(String(role.id))) permissions |= BigInt(role.permissions || 0);
  if (permissions & 8n) return (1n << 63n) - 1n;
  const overwrites = channel.permission_overwrites || [];
  const apply = (deny, allow) => { permissions = (permissions & ~deny) | allow; };
  const everyone = overwrites.find(o => String(o.id) === String(guild.id));
  if (everyone) apply(BigInt(everyone.deny), BigInt(everyone.allow));
  let deny = 0n, allow = 0n;
  for (const o of overwrites) if (Number(o.type) === 0 && String(o.id) !== String(guild.id) && memberRoles.has(String(o.id))) {
    deny |= BigInt(o.deny); allow |= BigInt(o.allow);
  }
  apply(deny, allow);
  const own = overwrites.find(o => Number(o.type) === 1 && String(o.id) === String(botId));
  if (own) apply(BigInt(own.deny), BigInt(own.allow));
  return permissions;
}

async function inspectPermissions(bot, token, discord) {
  const guildId = String(bot.settings?.guildId || '');
  if (!/^\d{17,20}$/.test(guildId)) return ['Servidor Discord não configurado.'];
  const identity = await discord.apiRequest(token, 'GET', '/users/@me');
  const [guild, member, roles, channels] = await Promise.all([
    discord.apiRequest(token, 'GET', '/guilds/' + guildId),
    discord.apiRequest(token, 'GET', '/guilds/' + guildId + '/members/' + identity.id),
    discord.apiRequest(token, 'GET', '/guilds/' + guildId + '/roles'),
    discord.apiRequest(token, 'GET', '/guilds/' + guildId + '/channels')
  ]);
  const targets = new Set([bot.settings?.ticketLogChannelId, bot.settings?.salesLogChannelId,
    bot.settings?.systemLogChannelId, bot.settings?.welcomeChannelId,
    ...(bot.salesPublications || []).filter(p => !p.missing && p.guildId === guildId).map(p => p.channelId)].filter(Boolean));
  const issues = [];
  for (const id of targets) {
    const channel = channels.find(c => c.id === id);
    if (!channel) { issues.push('Canal configurado indisponível: ' + id); continue; }
    const permissions = channelPermissions(guild, member, roles, channel, identity.id);
    if (!(permissions & 1024n) || !(permissions & 2048n)) issues.push('Sem acesso ou permissão de enviar mensagens no canal ' + id);
  }
  return issues;
}

module.exports = { backupState, ticketMetrics, botHealth, recordAudit, channelPermissions, inspectPermissions, availableAssignees };
