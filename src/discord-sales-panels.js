'use strict';

const crypto = require('crypto');
const discord = require('./discord');
const { id } = require('./store');

const money = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const available = (p) => p.stockMode !== 'finite' ? Infinity : (p.stockItems || []).filter((s) => s.status === 'available').length;
const price = (p) => Number(p.price);
const usable = (p) => Boolean(p && p.active !== false && Number(p.price) > 0 && available(p) > 0);
const button = (custom_id, label, disabled = false) => ({ type: 2, style: 1, custom_id, label, disabled });
const row = (...components) => ({ type: 1, components });
const emoji = (value) => {
  const match = String(value || '').match(/^<a?:(\w+):(\d{17,20})>$/);
  return match ? { id: match[2], name: match[1], animated: String(value).startsWith('<a:') } : value ? { name: String(value).slice(0, 32) } : undefined;
};
const color = (v) => /^#[0-9a-f]{6}$/i.test(String(v || '')) ? parseInt(v.slice(1), 16) : 0x20d990;
const safeUrl = (v) => { try { const u = new URL(v); return ['https:', 'http:'].includes(u.protocol) ? u.href : undefined; } catch { return undefined; } };
const trim = (v, n) => String(v || '').trim().slice(0, n);
function panelInput(body, bot, existing = {}) {
  const name = trim(body.name ?? existing.name, 100);
  const productIds = [...new Set(Array.isArray(body.productIds) ? body.productIds.map(String) : existing.productIds || [])];
  if (name.length < 2 || productIds.length < 2 || productIds.some((pid) => !(bot.products || []).some((p) => p.id === pid))) return { error: 'Informe um nome e pelo menos dois produtos válidos.' };
  const banner = body.banner ?? existing.banner ?? '', thumbnail = body.thumbnail ?? existing.thumbnail ?? '';
  if ((banner && !safeUrl(banner)) || (thumbnail && !safeUrl(thumbnail))) return { error: 'Informe URLs HTTP ou HTTPS válidas para as imagens.' };
  const hex = body.color ?? existing.color ?? '#20d990';
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return { error: 'Cor inválida.' };
  return { ...existing, name, title: trim(body.title ?? existing.title ?? name, 256) || name, description: trim(body.description ?? existing.description, 4000), color: hex, banner, thumbnail, footer: trim(body.footer ?? existing.footer, 2048), placeholder: trim(body.placeholder ?? existing.placeholder ?? 'Selecione um produto para comprar', 150), productIds, guildId: trim(body.guildId ?? existing.guildId ?? bot.settings?.guildId, 20), channelId: trim(body.channelId ?? existing.channelId, 20) };
}
function render(bot, kind, targetId, page = 0) {
  if (kind === 'product') {
    const p = (bot.products || []).find((x) => x.id === targetId);
    if (!p) return { embeds: [{ title: 'Produto indisponível', color: 0x777777 }], components: [] };
    const stock = available(p);
    const embed = { title: trim(p.name, 256), description: trim(p.description, 4096) || undefined, color: color(p.embedColor), fields: [
      { name: 'Preço', value: money(price(p)), inline: true }, { name: 'Estoque', value: !usable(p) ? 'Indisponível' : stock === Infinity ? 'Ilimitado' : `${stock} unidades`, inline: true }
    ] };
    if (safeUrl(p.imageUrl || p.bannerUrl)) embed.image = { url: safeUrl(p.imageUrl || p.bannerUrl) };
    if (safeUrl(p.thumbnailUrl)) embed.thumbnail = { url: safeUrl(p.thumbnailUrl) };
    return { embeds: [embed], components: [row({ ...button(`nexpay:ps:buy:${p.id}`, 'Comprar agora', !usable(p)), style: 3, emoji: emoji(p.emoji) || { name: '🛒' } })] };
  }
  const panel = (bot.salesPanels || []).find((x) => x.id === targetId);
  if (!panel) return { embeds: [{ title: 'Painel indisponível' }], components: [] };
  const ids = panel.productIds || [];
  const pages = Math.max(1, Math.ceil(ids.length / 25));
  page = Math.min(pages - 1, Math.max(0, page));
  const embed = { title: panel.title || panel.name, description: panel.description || undefined, color: color(panel.color) };
  if (safeUrl(panel.banner)) embed.image = { url: safeUrl(panel.banner) };
  if (safeUrl(panel.thumbnail)) embed.thumbnail = { url: safeUrl(panel.thumbnail) };
  if (panel.footer) embed.footer = { text: panel.footer };
  const options = ids.slice(page * 25, (page + 1) * 25).map((pid) => {
    const p = (bot.products || []).find((x) => x.id === pid);
    const stock = p ? available(p) : 0;
    return { label: trim(p?.name || 'Produto removido', 100), value: pid,
      description: p ? trim(money(price(p)) + ' · Estoque: ' + (stock === Infinity ? 'Ilimitado' : stock), 100) : 'Indisponível',
      emoji: emoji(p?.emoji) || { name: '📦' } };
  });
  const components = options.length ? [row({ type: 3, custom_id: `nexpay:ps:select:${panel.id}:${page}`, placeholder: trim(panel.placeholder || 'Selecione um produto para comprar', 150), options })] : [];
  if (pages > 1) components.push(row(button(`nexpay:ps:page:${panel.id}:${Math.max(0, page - 1)}`, 'Anterior', page === 0), button(`nexpay:ps:page:${panel.id}:${Math.min(pages - 1, page + 1)}`, `Próxima (${page + 1}/${pages})`, page === pages - 1)));
  return { embeds: [embed], components };
}
function hash(payload) { return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'); }
const publishing = new Set();
async function publish(bot, token, kind, targetId, guildId, channelId) {
  const lock = [bot.id, kind, targetId, guildId, channelId].join(':');
  if (publishing.has(lock)) throw new Error('Publicação em andamento.');
  publishing.add(lock);
  try { return await publishLocked(bot, token, kind, targetId, guildId, channelId); }
  finally { publishing.delete(lock); }
}
async function publishLocked(bot, token, kind, targetId, guildId, channelId) {
  if (bot.subscriptionStatus !== 'active' || Date.parse(bot.expiresAt) <= Date.now()) throw new Error('A assinatura do bot está inativa.');
    if (!/^\d{17,20}$/.test(String(guildId)) || !/^\d{17,20}$/.test(String(channelId)) || !bot.settings?.guildId || String(bot.settings.guildId) !== String(guildId)) throw new Error('Configure o servidor do bot antes de publicar.');
  const channel = await discord.apiRequest(token, 'GET', `/channels/${channelId}`);
  if (channel.guild_id !== String(guildId) || ![0, 5].includes(channel.type)) throw new Error('O canal deve ser de texto no servidor configurado.');
  const target = kind === 'product' ? (bot.products || []).find((p) => p.id === targetId) : (bot.salesPanels || []).find((p) => p.id === targetId);
  if (!target) throw new Error('Produto ou painel não encontrado.');
  const payload = { ...render(bot, kind, targetId), allowed_mentions: { parse: [] } };
  const existing = (bot.salesPublications || []).find(p => p.kind === kind && p.targetId === targetId &&
    p.guildId === String(guildId) && p.channelId === String(channelId) && !p.missing);
  if (existing) {
    try {
      await discord.apiRequest(token, 'GET', `/channels/${channelId}/messages/${existing.messageId}`);
      await discord.apiRequest(token, 'PATCH', `/channels/${channelId}/messages/${existing.messageId}`, payload);
      existing.hash = hash(payload);
      delete existing.error; delete existing.retryAt; delete existing.failures;
      return existing;
    } catch (error) {
      if (error.code !== 10008) throw error;
      existing.missing = true;
    }
  }
  const message = await discord.apiRequest(token, 'POST', `/channels/${channelId}/messages`, payload);
  bot.salesPublications ||= [];
  const publication = { id: id('pub'), kind, targetId, guildId: String(guildId), channelId: String(channelId), messageId: message.id, hash: hash(payload), createdAt: new Date().toISOString() };
  bot.salesPublications.push(publication);
  return publication;
}
const syncing = new Set();
async function refreshPublication(bot, token, pub) {
  const payload = { ...render(bot, pub.kind, pub.targetId), allowed_mentions: { parse: [] } };
  await discord.apiRequest(token, 'PATCH', `/channels/${pub.channelId}/messages/${pub.messageId}`, payload);
  pub.hash = hash(payload); pub.updatedAt = pub.verifiedAt = new Date().toISOString();
  delete pub.error; delete pub.missing; delete pub.retryAt; delete pub.failures;
}
async function removePublication(bot, token, pub) {
  try { await discord.apiRequest(token, 'DELETE', `/channels/${pub.channelId}/messages/${pub.messageId}`); }
  catch (error) { if (error.code !== 10008 && error.status !== 404) throw error; }
  bot.salesPublications = (bot.salesPublications || []).filter(p => p.id !== pub.id);
}
async function sync(bot, token, save) {
  if (syncing.has(bot.id)) return;
  syncing.add(bot.id);
  try {
    for (const pub of bot.salesPublications || []) {
      if (pub.missing) continue;
      if (!bot.settings?.guildId || String(pub.guildId) !== String(bot.settings.guildId)) continue;
      if (Date.parse(pub.retryAt || '') > Date.now()) continue;
      const payload = { ...render(bot, pub.kind, pub.targetId), allowed_mentions: { parse: [] } };
      const next = hash(payload);
      if (next === pub.hash && Date.now() - (Date.parse(pub.verifiedAt || '') || 0) < 15 * 60 * 1000) continue;
      try {
        if (next === pub.hash) {
          await discord.apiRequest(token, 'GET', `/channels/${pub.channelId}/messages/${pub.messageId}`);
          pub.verifiedAt = new Date().toISOString(); delete pub.error; delete pub.retryAt; delete pub.failures; save();
          continue;
        }
        await discord.apiRequest(token, 'PATCH', `/channels/${pub.channelId}/messages/${pub.messageId}`, payload);
        pub.verifiedAt = new Date().toISOString();
        pub.hash = next; pub.updatedAt = new Date().toISOString(); delete pub.error; delete pub.retryAt; delete pub.failures; save();
      } catch (error) {
        pub.error = String(error.message).slice(0, 250);
        if (error.code === 10008) { pub.missing = true; delete pub.retryAt; save(); continue; }
        pub.failures = (Number(pub.failures) || 0) + 1;
        pub.retryAt = new Date(Date.now() + Math.min(900000, 30000 * 2 ** Math.min(pub.failures - 1, 5))).toISOString();
        save();
      }
    }
  } finally { syncing.delete(bot.id); }
}
module.exports = { available, price, usable, render, panelInput, publish, sync, money, emoji, refreshPublication, removePublication };
