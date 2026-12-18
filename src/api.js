'use strict';

/*
 * Nex Pay — API REST do painel + fluxos públicos (checkout Pix, webhook StorM Wallet).
 * Todos os números derivam do store único (src/store.js) para manter consistência.
 */

const crypto = require('crypto');
const fs = require('fs');
const express = require('express');
const QRCode = require('qrcode');
const store = require('./store');
const discord = require('./discord');
const stormWallet = require('./storm-wallet');
const stormSync = require('./storm-sync');
const { PLATFORM_FEE_RATE, saleFees, reconcileSaleFees } = require('./sale-fees');
const { encryptSensitive, decryptSensitive } = require('./secret-box');
const { deliverBotOrder } = require('./bot-delivery');
const { notifyApprovedSale } = require('./discord-sale-notifications');
const { notifyWithdrawal, webhookConfigured } = require('./withdrawal-webhook');
const { webhookUrl, postWebhook } = require('./safe-webhook');
const { constantEqual } = require('./site-security');
const salesPanels = require('./discord-sales-panels');
const { registerBotWorkspace } = require('./bot-workspace');
const { botHealth, recordAudit } = require('./operations');

const { round, id: newId } = store;

/* ------------------------------- Sessões ------------------------------- */
const sessions = new Map(); // sid -> { id, name, email, avatar, provider, expires }
const SESSION_TTL = 7 * 86400000;

function safeEqual(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > -1) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* cookie inválido */ }
    }
  });
  return out;
}
function currentUser(req) {
  const sid = parseCookies(req).pc_sid;
  const session = sid ? sessions.get(sid) : null;
  if (!session) return null;
  if (session.expires < Date.now()) { sessions.delete(sid); return null; }
  if (Date.now() - (session.lastSeenAt || 0) > 60000) session.lastSeenAt = Date.now();
  return session;
}
function isAdminUser(user) {
  if (!user) return false;
  if (user.provider === 'credentials' && user.id === 'admin') return true;
  const discordAdmins = String(process.env.ADMIN_DISCORD_IDS || '').split(/[\s,]+/).filter(Boolean);
  return user.provider === 'discord' && discordAdmins.includes(String(user.id));
}
function createSession(user) {
  const now = Date.now();
  for (const [id, session] of sessions) if (session.expires <= now) sessions.delete(id);
  const existing = [...sessions].filter(([, session]) => session.id === user.id && session.provider === user.provider);
  while (existing.length >= 10) sessions.delete(existing.shift()[0]);
  if (sessions.size >= 20000) sessions.delete(sessions.keys().next().value);
  const sid = crypto.randomBytes(32).toString('hex');
  sessions.set(sid, { ...user, publicId: newId('ses'), createdAt: now, lastSeenAt: now, expires: now + SESSION_TTL });
  return sid;
}
function sessionCookie(sid, secure) {
  return `pc_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secure || String(process.env.APP_URL || '').startsWith('https://') ? '; Secure' : ''}`;
}
setInterval(() => { const now = Date.now(); for (const [sid, s] of sessions) if (s.expires < now) sessions.delete(sid); }, 3600000).unref();

/* ----------------------------- Utilitários ----------------------------- */
const log = (action, detail) => {
  const s = store.getState();
  s.activityLogs.unshift({ id: newId('log'), action, detail: detail || null, at: new Date().toISOString() });
  s.activityLogs = s.activityLogs.slice(0, 200);
  store.save();
};
const notify = (type, title, message) => {
  const s = store.getState();
  s.notifications.unshift({ id: newId('ntf'), type, title, message, read: false, at: new Date().toISOString() });
  s.notifications = s.notifications.slice(0, 40);
  store.save();
};
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const RANGES = {
  today: { label: 'Hoje', days: 1 },
  '7d': { label: 'Últimos 7 dias', days: 7 },
  '30d': { label: 'Últimos 30 dias', days: 30 },
  '90d': { label: 'Últimos 90 dias', days: 90 },
  '12m': { label: 'Últimos 12 meses', days: 365 },
  all: { label: 'Todo o período', days: 3650 }
};
function rangeBounds(range) {
  const cfg = RANGES[range] || RANGES['30d'];
  const end = Date.now();
  const start = end - cfg.days * 86400000;
  return { start, end, cfg };
}
const inRange = (iso, start, end) => { const t = Date.parse(iso); return t >= start && t <= end; };
const money = (n) => round(Number(n) || 0);
const pct = (cur, prev) => (prev > 0 ? round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0);
function clientBot(bot) {
  const { settings = {}, ...safeBot } = bot;
  const { discordBotTokenEncrypted, ownerPayerEncrypted, ...safeSettings } = settings;
  return { ...safeBot, settings: safeSettings, tokenConfigured: Boolean(discordBotTokenEncrypted) };
}
function botProductInput(body, existing = {}) {
  const name = String(body.name ?? existing.name ?? '').trim().slice(0, 100);
  const description = String(body.description ?? existing.description ?? '').trim().slice(0, 1000);
  const price = money(body.price ?? existing.price);
  const cost = money(body.cost ?? existing.cost);
  const category = String(body.category ?? existing.category ?? '').trim().slice(0, 64);
  const deliveryType = String(body.deliveryType ?? existing.deliveryType ?? 'automatic');
  const stockMode = String(body.stockMode ?? existing.stockMode ?? 'finite');
  const url = (value, fallback) => {
    const text = String(value ?? fallback ?? '').trim().slice(0, 2048);
    if (!text) return '';
    try { const parsed = new URL(text); return ['https:', 'http:'].includes(parsed.protocol) ? text : null; } catch { return null; }
  };
  const imageUrl = url(body.imageUrl, existing.imageUrl), bannerUrl = url(body.bannerUrl, existing.bannerUrl);
  const thumbnailUrl = url(body.thumbnailUrl, existing.thumbnailUrl);
  const minQuantity = Math.max(1, Math.min(100, Number(body.minQuantity ?? existing.minQuantity ?? 1) || 1));
  const maxQuantity = Math.max(minQuantity, Math.min(100, Number(body.maxQuantity ?? existing.maxQuantity ?? 1) || 1));
  if (name.length < 2 || !(price > 0) || price > 100000 || cost < 0) return { error: 'Informe nome e preço válidos para o produto.' };
  if (!['manual', 'automatic'].includes(deliveryType)) return { error: 'Tipo de entrega inválido.' };
  if (!['infinite', 'finite'].includes(stockMode)) return { error: 'Modo de estoque inválido.' };
  if (imageUrl === null || bannerUrl === null || thumbnailUrl === null) return { error: 'As imagens precisam ser URLs HTTP ou HTTPS válidas.' };
  const variants = Array.isArray(body.variants) ? body.variants.slice(0, 50).map((item) => ({ id: String(item.id || newId('var')), name: String(item.name || '').trim().slice(0, 80), price: money(item.price), active: item.active !== false })).filter((item) => item.name && item.price >= 0) : (existing.variants || []);
  return {
    ...existing, name, description, price, cost, category, imageUrl, bannerUrl,
    thumbnailUrl,
    embedColor: /^#[0-9a-f]{6}$/i.test(String(body.embedColor ?? existing.embedColor ?? '')) ? String(body.embedColor ?? existing.embedColor) : '#20d990',
    emoji: String(body.emoji ?? existing.emoji ?? '').trim().slice(0, 40),
    compareAtPrice: money(body.compareAtPrice ?? existing.compareAtPrice), stockMode,
    minQuantity, maxQuantity, deliveryRoleId: String(body.deliveryRoleId ?? existing.deliveryRoleId ?? '').trim().slice(0, 20),
    publishChannelId: String(body.publishChannelId ?? existing.publishChannelId ?? '').trim().slice(0, 20),
    deliveryType, deliveryMessage: String(body.deliveryMessage ?? existing.deliveryMessage ?? '').trim().slice(0, 1000),
    maxPerCustomer: Math.max(0, Math.min(1000, Number(body.maxPerCustomer ?? existing.maxPerCustomer ?? 0) || 0)),
    variants, active: body.active === undefined ? existing.active !== false : body.active !== false
  };
}

/** Valida um cupom real do painel e calcula o desconto sobre o subtotal informado. */
function resolveCoupon(state, code, product, subtotal, scopedCoupons = null, customerKey = '') {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) return { coupon: null, discount: 0 };
  const coupons = Array.isArray(scopedCoupons) ? scopedCoupons : state.coupons;
  const coupon = coupons.find((c) => c.code === normalized);
  if (!coupon) return { error: 'Cupom não encontrado.' };
  if (!coupon.active) return { error: 'Este cupom não está mais ativo.' };
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) < Date.now()) return { error: 'Este cupom expirou.' };
  if (coupon.usageLimit && coupon.used >= coupon.usageLimit) return { error: 'Este cupom atingiu o limite de usos.' };
  if (Number(coupon.minimumAmount || 0) > subtotal) return { error: `Este cupom exige uma compra mínima de R$ ${Number(coupon.minimumAmount).toFixed(2)}.` };
  if (customerKey && Number(coupon.perCustomerLimit || 0) > 0 && (coupon.redemptions || []).filter((item) => item.customerKey === customerKey).length >= Number(coupon.perCustomerLimit)) return { error: 'Você atingiu o limite de uso deste cupom.' };
  if (Array.isArray(coupon.productIds) && coupon.productIds.length && !coupon.productIds.includes(product.id)) return { error: 'Este cupom não é válido para este produto.' };
  const discount = coupon.type === 'percent' ? subtotal * (coupon.value / 100) : coupon.value;
  return { coupon, discount: money(Math.min(discount, subtotal)) };
}

/* --------------------- StorM Wallet: apoio ao checkout --------------------- */

/** Valida um CPF brasileiro (confere os dígitos verificadores). */
function isValidCpf(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  for (let t = 9; t < 11; t++) {
    let sum = 0;
    for (let i = 0; i < t; i++) sum += Number(digits[i]) * (t + 1 - i);
    if (Number(digits[t]) !== ((sum * 10) % 11) % 10) return false;
  }
  return true;
}

const PENDING_TTL_MS = 30 * 60 * 1000;

/**
 * Confirma o status de um pedido pendente direto na StorM Wallet
 * (o webhook não é reenviado). No máximo uma consulta a cada 6s por pedido.
 */
async function syncOrderStatus(order) {
  if (order.status !== 'pending' || !order.walletPaymentId || !stormWallet.isConfigured()) return;
  if (order.lastSyncAt && Date.now() - Date.parse(order.lastSyncAt) < 6000) return;
  order.lastSyncAt = new Date().toISOString();
  try {
    const payment = await stormWallet.getPayment(order.walletPaymentId);
    if (!payment || !stormWallet.matchesPayment(order, payment)) throw new Error('Dados da cobrança divergentes.');
    if (reconcileSaleFees(order, payment)) store.save();
    const status = stormWallet.WALLET_STATUS[String(payment && payment.status ? payment.status : '').toUpperCase()];
    if (status && status !== 'pending') {
      stormWallet.applyStatus(store.getState(), order, status, payment.completedAt);
      store.save();
      await deliverBotOrder(store.getState(), order, store.save);
      void notifyApprovedSale(store.getState(), order, getBotToken, store.save).catch(error => console.warn('[venda discord] ' + error.message));
    }
  } catch (error) {
    if (error.status !== 404) console.error(`[checkout] Falha ao consultar ${order.walletPaymentId}: ${error.message}`);
  }
}

function approvedOrders(range) {
  const s = store.getState();
  const { start, end } = rangeBounds(range);
  return s.orders.filter((o) => o.status === 'approved' && inRange(o.createdAt, start, end));
}
function balanceSnapshot() {
  const s = store.getState();
  const gross = s.orders.filter((o) => o.status === 'approved').reduce((a, o) => a + o.amount, 0);
  const fees = s.orders.filter((o) => o.status === 'approved').reduce((a, o) => a + o.fee, 0);
  const refunded = s.refunds.filter((r) => ['refunded', 'processing'].includes(r.status)).reduce((a, r) => a + r.amount, 0);
  const withdrawn = s.withdrawals.filter((w) => w.status !== 'denied').reduce((a, w) => a + w.amount, 0);
  const pendingOrders = s.orders.filter((o) => o.status === 'pending').reduce((a, o) => a + o.amount, 0);
  const pendingWithdrawals = s.withdrawals.filter((w) => ['pending', 'approved'].includes(w.status)).reduce((a, w) => a + w.amount, 0);
  const available = money(gross - fees - refunded - withdrawn);
  return {
    available: money(Math.max(available, 0)),
    pending: money(pendingOrders),
    blocked: money(s.chargebacks.filter((c) => c.status !== 'won').reduce((a, c) => a + c.amount, 0)),
    totalReceived: money(gross),
    totalWithdrawn: money(s.withdrawals.filter((w) => w.status === 'paid').reduce((a, w) => a + w.amount, 0)),
    totalFees: money(fees),
    totalRefunded: money(refunded),
    pendingWithdrawals: money(pendingWithdrawals)
  };
}
const CUSTOMER_WITHDRAWAL_FEE = 3;
function maskedPixKey(value, type) {
  const key = String(value || '');
  if (type === 'email') {
    const [name, domain] = key.split('@');
    return domain ? `${name.slice(0, 2)}•••@${domain}` : '••••••';
  }
  if (type === 'phone' || type === 'cpf' || type === 'cnpj') return `${key.slice(0, 2)}••••••${key.slice(-2)}`;
  return `••••${key.slice(-4)}`;
}
function customerPixProfile(ownerDiscordId) {
  return (store.getState().customerPixKeys || []).find((profile) => profile.ownerDiscordId === String(ownerDiscordId)) || null;
}
function customerBalanceSnapshot(ownerDiscordId) {
  const s = store.getState();
  const botIds = new Set((s.botInstances || []).filter((bot) => bot.ownerDiscordId === ownerDiscordId).map((bot) => bot.id));
  const orders = (s.orders || []).filter((order) => !order.botPlan && order.ownerDiscordId === ownerDiscordId && botIds.has(order.botInstanceId));
  const approved = orders.filter((order) => order.status === 'approved');
  const orderIds = new Set(approved.map((order) => order.id));
  const refunded = (s.refunds || []).filter((refund) => orderIds.has(refund.orderId) && ['refunded', 'processing'].includes(refund.status)).reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
  const withdrawals = (s.withdrawals || []).filter((withdrawal) => withdrawal.ownerDiscordId === ownerDiscordId);
  const withdrawn = withdrawals.filter((withdrawal) => withdrawal.status !== 'denied').reduce((sum, withdrawal) => sum + Number(withdrawal.amount || 0), 0);
  const gross = approved.reduce((sum, order) => sum + Number(order.amount || 0), 0);
  const fees = approved.reduce((sum, order) => sum + Number(order.fee || 0), 0);
  return {
    available: money(Math.max(0, gross - fees - refunded - withdrawn)),
    pending: money(orders.filter((order) => order.status === 'pending').reduce((sum, order) => sum + Number(order.amount || 0), 0)),
    totalReceived: money(gross),
    totalFees: money(fees),
    totalRefunded: money(refunded),
    totalWithdrawn: money(withdrawals.filter((withdrawal) => withdrawal.status === 'paid').reduce((sum, withdrawal) => sum + Number(withdrawal.amount || 0), 0)),
    pendingWithdrawals: money(withdrawals.filter((withdrawal) => ['pending', 'approved'].includes(withdrawal.status)).reduce((sum, withdrawal) => sum + Number(withdrawal.amount || 0), 0))
  };
}

/* ----------------------------- Router ----------------------------- */
function createApi() {
  const router = express.Router();
  const requireAuth = (req, res, next) => {
    const user = currentUser(req);
    return isAdminUser(user)
      ? next()
      : res.status(401).json({ error: 'Acesso restrito ao administrador.' });
  };
  const requireCustomer = (req, res, next) => {
    const user = currentUser(req);
    return user && user.provider === 'discord'
      ? next()
      : res.status(401).json({ error: 'Entre com sua conta Discord.' });
  };

  const ownedBot = (req) => (store.getState().botInstances || []).find((bot) => bot.id === req.params.id && bot.ownerDiscordId === currentUser(req)?.id);
  const withOwnedBot = (req, res, next) => {
    const bot = ownedBot(req);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    req.ownedBot = bot; next();
  };
  const panelAccess = [requireCustomer, withOwnedBot];
  router.use('/my-bots/:id', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const bot = ownedBot(req), actor = currentUser(req);
      const resource = req.path.split('/').filter(Boolean)[0] || 'instância';
      if (bot && actor?.provider === 'discord') res.on('finish', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          recordAudit(bot, actor.id, req.method + ' ' + resource);
          store.save();
        }
      });
    }
    next();
  });
  router.get('/my-bots/:id/health', ...panelAccess, (req, res) => {
    const bot = req.ownedBot, state = store.getState();
    const tickets = (state.tickets || []).filter(t => t.botInstanceId === bot.id && t.ownerDiscordId === bot.ownerDiscordId);
    const orders = (state.orders || []).filter(o => o.botInstanceId === bot.id && o.ownerDiscordId === bot.ownerDiscordId);
    res.json({ ...botHealth(bot, tickets, orders), runtime: bot.runtimeDiagnostics || {},
      audit: (bot.auditLogs || []).slice(0, 50), alerts: botHealth(bot, tickets, orders).alerts });
  });
  router.get('/my-bots/:id/refund-requests', ...panelAccess, (req, res) => {
    res.json({ rows: (req.ownedBot.refundRequests || []).slice(0, 100) });
  });
  router.post('/my-bots/:id/refund-requests', ...panelAccess, (req, res) => {
    const bot = req.ownedBot;
    const order = (store.getState().orders || []).find(o => o.id === req.body?.orderId &&
      o.botInstanceId === bot.id && o.ownerDiscordId === bot.ownerDiscordId && o.status === 'approved');
    const amount = money(req.body?.amount), reason = String(req.body?.reason || '').trim().slice(0, 300);
    if (!order || !(amount > 0) || amount > Number(order.amount) || !reason)
      return res.status(400).json({ error: 'Informe um pedido aprovado, valor válido e motivo.' });
    bot.refundRequests ||= [];
    if (bot.refundRequests.some(r => r.orderId === order.id && r.status === 'requested'))
      return res.status(409).json({ error: 'Já existe uma solicitação pendente para este pedido.' });
    const request = { id: newId('rr'), orderId: order.id, amount, reason, status: 'requested', createdAt: new Date().toISOString() };
    bot.refundRequests.unshift(request); store.save();
    res.status(201).json({ request });
  });
  registerBotWorkspace(router, { access: panelAccess, store, getBotToken, wrap });
  router.get('/my-bots/:id/discord-guilds', ...panelAccess, wrap(async (req, res) => {
    try {
      const token = getBotToken(req.ownedBot.id, req.ownedBot.ownerDiscordId);
      if (!token) return res.status(400).json({ error: 'Configure o token do bot primeiro.' });
      const guilds = await discord.apiRequest(token, 'GET', '/users/@me/guilds');
      res.json({ guilds: guilds.map(({ id, name }) => ({ id, name })) });
    } catch (error) { res.status(400).json({ error: error.message }); }
  }));
  router.get('/my-bots/:id/discord-channels', ...panelAccess, wrap(async (req, res) => {
    try {
      const token = getBotToken(req.ownedBot.id, req.ownedBot.ownerDiscordId);
      if (!token) throw new Error('Configure o token do bot primeiro.');
      const configured = String(req.ownedBot.settings?.guildId || '');
      const guildId = String(req.query.guildId || '');
      if (!guildId) {
        const guilds = await discord.apiRequest(token, 'GET', '/users/@me/guilds');
        return res.json({ guilds: guilds.filter((g) => !configured || g.id === configured).map(({ id, name }) => ({ id, name })) });
      }
      if (!/^\d{17,20}$/.test(guildId) || (configured && guildId !== configured)) return res.status(400).json({ error: 'Servidor inválido.' });
      const channels = await discord.apiRequest(token, 'GET', `/guilds/${guildId}/channels`);
      res.json({ channels: channels.filter((c) => [0, 5].includes(c.type)).sort((a, b) => a.position - b.position).map(({ id, name }) => ({ id, name })) });
    } catch (error) { res.status(400).json({ error: error.message }); }
  }));
  router.get('/my-bots/:id/sales-panels', ...panelAccess, (req, res) => res.json({ rows: req.ownedBot.salesPanels || [], publications: req.ownedBot.salesPublications || [] }));
  router.get('/my-bots/:id/catalog-summary', ...panelAccess, (req, res) => {
    const bot = req.ownedBot, units = {};
    for (const order of store.getState().orders || []) {
      if (order.botInstanceId !== bot.id || order.ownerDiscordId !== bot.ownerDiscordId || order.status !== 'approved' || !order.botProductId) continue;
      units[order.botProductId] = (units[order.botProductId] || 0) + Math.max(1, Number(order.quantity) || 1);
    }
    res.json({ units });
  });
  router.get('/my-bots/:id/publications', ...panelAccess, wrap(async (req, res) => {
    const bot = req.ownedBot, guildId = String(bot.settings?.guildId || '');
    let guildName = '', channels = [];
    const token = getBotToken(bot.id, bot.ownerDiscordId);
    if (token && /^\d{17,20}$/.test(guildId)) {
      try {
        const [guild, list] = await Promise.all([
          discord.apiRequest(token, 'GET', '/guilds/' + guildId),
          discord.apiRequest(token, 'GET', '/guilds/' + guildId + '/channels')
        ]);
        guildName = guild.name; channels = list;
      } catch { /* Exibir identificadores quando o Discord estiver indisponível. */ }
    }
    const rows = (bot.salesPublications || []).filter(p => p.guildId === guildId &&
      (!req.query.productId || (p.kind === 'product' && p.targetId === req.query.productId)))
      .map(p => ({ ...p, guildName: guildName || p.guildId, channelName: channels.find(c => c.id === p.channelId)?.name || p.channelId }));
    res.json({ rows });
  }));
  for (const action of ['refresh', 'remove']) router.post('/my-bots/:id/publications/:publicationId/' + action, ...panelAccess, wrap(async (req, res) => {
    const bot = req.ownedBot, pub = (bot.salesPublications || []).find(p => p.id === req.params.publicationId && p.guildId === bot.settings?.guildId);
    if (!pub) return res.status(404).json({ error: 'Publicação não encontrada.' });
    const token = getBotToken(bot.id, bot.ownerDiscordId);
    if (!token) return res.status(400).json({ error: 'Configure o token do bot.' });
    try {
      if (action === 'refresh') await salesPanels.refreshPublication(bot, token, pub);
      else await salesPanels.removePublication(bot, token, pub);
      store.save(); res.json({ ok: true });
    } catch (error) { res.status(502).json({ error: error.message }); }
  }));
  router.post('/my-bots/:id/sales-panels', ...panelAccess, (req, res) => {
    const input = salesPanels.panelInput(req.body || {}, req.ownedBot);
    if (input.error) return res.status(400).json(input);
    const panel = { ...input, id: newId('pnl'), createdAt: new Date().toISOString() };
    (req.ownedBot.salesPanels ||= []).push(panel); store.save(); res.status(201).json({ panel });
  });
  router.put('/my-bots/:id/sales-panels/:panelId', ...panelAccess, (req, res) => {
    const panel = (req.ownedBot.salesPanels || []).find((p) => p.id === req.params.panelId);
    if (!panel) return res.status(404).json({ error: 'Painel não encontrado.' });
    const input = salesPanels.panelInput(req.body || {}, req.ownedBot, panel);
    if (input.error) return res.status(400).json(input);
    Object.assign(panel, input); store.save(); res.json({ panel });
  });
  router.delete('/my-bots/:id/sales-panels/:panelId', ...panelAccess, (req, res) => {
    const panels = req.ownedBot.salesPanels || [];
    if (!panels.some((p) => p.id === req.params.panelId)) return res.status(404).json({ error: 'Painel não encontrado.' });
    req.ownedBot.salesPanels = panels.filter((p) => p.id !== req.params.panelId); store.save(); res.json({ ok: true });
  });
  router.post('/my-bots/:id/sales-publications', ...panelAccess, wrap(async (req, res) => {
    const { kind, targetId, guildId, channelId } = req.body || {};
    if (!['product', 'panel'].includes(kind)) return res.status(400).json({ error: 'Tipo de publicação inválido.' });
    try {
      const token = getBotToken(req.ownedBot.id, req.ownedBot.ownerDiscordId);
      if (!token) throw new Error('Configure o token do bot primeiro.');
      const publication = await salesPanels.publish(req.ownedBot, token, kind, String(targetId || ''), String(guildId || ''), String(channelId || ''));
      store.save(); res.status(201).json({ publication });
    } catch (error) { res.status(400).json({ error: error.message }); }
  }));
  router.post('/my-bots/:id/orders/:orderId/deliver', ...panelAccess, wrap(async (req, res) => {
    const bot = req.ownedBot;
    const order = (store.getState().orders || []).find((o) => o.id === req.params.orderId && o.botInstanceId === bot.id && o.ownerDiscordId === bot.ownerDiscordId);
    if (!order || order.status !== 'approved') return res.status(404).json({ error: 'Pedido aprovado não encontrado.' });
    if (['delivered', 'sending'].includes(order.deliveryStatus)) return res.status(409).json({ error: 'Este pedido já foi entregue ou está em entrega.' });
    if (!/^\d{17,20}$/.test(String(order.customerDiscordId || ''))) return res.status(400).json({ error: 'Comprador sem Discord vinculado.' });
    const message = String(req.body?.message || '').trim().slice(0, 1500);
    if (!message) return res.status(400).json({ error: 'Informe a mensagem de entrega.' });
    const token = getBotToken(bot.id, bot.ownerDiscordId);
    if (!token) return res.status(400).json({ error: 'Configure o token do bot.' });
    const previous = order.deliveryStatus;
    order.deliveryStatus = 'sending'; order.deliveryStartedAt = new Date().toISOString(); store.save();
    try {
      await discord.sendDirectMessage(token, order.customerDiscordId, { flags: 1 << 15, allowed_mentions: { parse: [] }, components: [{ type: 17, accent_color: 0x20d990, components: [{ type: 10, content: `✅ **Entrega de ${order.productName}**\n\n${message}\n\nPedido: ${order.id}` }] }] });
      order.deliveryStatus = 'delivered'; order.deliveredAt = new Date().toISOString();
      const product = (bot.products || []).find((p) => p.id === order.botProductId);
      const ids = order.stockItemIds || [order.stockItemId];
      for (const item of product?.stockItems || []) if (ids.includes(item.id) && item.reservedOrderId === order.id) { item.status = 'delivered'; item.deliveredAt = order.deliveredAt; }
      (bot.activityLogs ||= []).unshift({ id: newId('blog'), action: 'Entrega manual realizada', detail: order.id, at: order.deliveredAt });
      store.save(); res.json({ ok: true });
    } catch (error) { order.deliveryStatus = previous || 'manual'; store.save(); res.status(502).json({ error: error.message }); }
  }));
  router.post('/my-bots/:id/orders/:orderId/retry-delivery', ...panelAccess, wrap(async (req, res) => {
    const bot = req.ownedBot, state = store.getState();
    const order = (state.orders || []).find(o => o.id === req.params.orderId && o.botInstanceId === bot.id && o.ownerDiscordId === bot.ownerDiscordId);
    if (!order || order.status !== 'approved') return res.status(404).json({ error: 'Pedido aprovado não encontrado.' });
    const product = (bot.products || []).find(p => p.id === order.botProductId);
    if (!['failed', 'manual'].includes(order.deliveryStatus) || product?.deliveryType !== 'automatic')
      return res.status(409).json({ error: 'Este pedido não está disponível para nova tentativa automática.' });
    delete order.deliveryRetryAt;
    order.deliveryAttemptCount = 0;
    const result = await deliverBotOrder(state, order, store.save);
    res.json({ status: order.deliveryStatus, error: result.error || null });
  }));

  /* ===== Auth ===== */
  router.get('/auth/session', (req, res) => {
    const user = currentUser(req);
    res.json({ user: user || null, isAdmin: isAdminUser(user), oauthEnabled: discord.oauthConfigured() });
  });
  router.post('/auth/login', wrap(async (req, res) => {
    const { email, password } = req.body || {};
    const adminEmail = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const adminPassword = String(process.env.ADMIN_PASSWORD || '');
    if (!adminEmail || !adminPassword) return res.status(503).json({ error: 'ADMIN_EMAIL/ADMIN_PASSWORD não configurados no .env.' });
    const emailOk = constantEqual(String(email || '').trim().toLowerCase(), adminEmail);
    const passwordOk = constantEqual(password || '', adminPassword);
    if (!emailOk || !passwordOk) {
      return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    }
    const previous = parseCookies(req).pc_sid;
    if (previous) sessions.delete(previous);
    const sid = createSession({ id: 'admin', name: store.getState().account.name, email: adminEmail, avatar: null, provider: 'credentials' });
    log('Login', `Acesso administrativo (${adminEmail})`);
    res.setHeader('Set-Cookie', sessionCookie(sid, req.secure));
    res.json({ ok: true });
  }));
  router.post('/auth/logout', (req, res) => {
    const sid = parseCookies(req).pc_sid;
    if (sid) sessions.delete(sid);
    res.setHeader('Set-Cookie', 'pc_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (req.secure || String(process.env.APP_URL || '').startsWith('https://') ? '; Secure' : ''));
    res.json({ ok: true });
  });

  /* ===== Config pública ===== */
  router.get('/public/config', (req, res) => {
    res.json({
      platform: process.env.PLATFORM_NAME || 'Nex Pay',
      oauthEnabled: discord.oauthConfigured(),
      paymentsEnabled: stormWallet.isConfigured(),
      discordInvite: String(process.env.GUILD_ID || '') ? `https://discord.com/oauth2/authorize?client_id=${process.env.CLIENT_ID || process.env.DISCORD_CLIENT_ID}&scope=bot%20applications.commands&permissions=9896946953040&guild_id=${process.env.GUILD_ID}` : null,
      supportInvite: process.env.DISCORD_SUPPORT_INVITE || null,
      supportEmail: process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL || null
    });
  });

  /* ===== Catálogo público (usado pelo checkout) ===== */
  router.get('/public/products', (req, res) => {
    const s = store.getState();
    res.json({
      platform: process.env.PLATFORM_NAME || 'Nex Pay',
      products: s.products.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, description: p.description, price: p.price, kind: p.kind || null }))
    });
  });
  router.get('/public/bots/:botId/products', (req, res) => {
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.botId && item.subscriptionStatus === 'active' && Date.parse(item.expiresAt) > Date.now());
    if (!bot) return res.status(404).json({ error: 'Loja do bot indisponível.' });
    res.json({
      bot: { id: bot.id, name: bot.settings?.displayName || bot.planName },
      products: (bot.products || []).filter((product) => product.active !== false).map(({ id, name, description, price }) => ({ id, name, description, price }))
    });
  });
  router.get('/my-bots', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const s = store.getState();
    const rows = (s.botInstances || []).filter((bot) => bot.ownerDiscordId === user.id).map((bot) => {
      if (Date.parse(bot.expiresAt) <= Date.now()) { bot.subscriptionStatus = 'expired'; bot.status = 'offline'; }
      return clientBot({ ...bot, productCount: Array.isArray(bot.products) ? bot.products.length : 0 });
    });
    store.save();
    res.json({ rows });
  });
  router.get('/my-dashboard', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const s = store.getState();
    const rows = (s.botInstances || []).filter((bot) => bot.ownerDiscordId === user.id).map((bot) => {
      if (Date.parse(bot.expiresAt) <= Date.now()) { bot.subscriptionStatus = 'expired'; bot.status = 'offline'; }
      return clientBot({ ...bot, productCount: Array.isArray(bot.products) ? bot.products.length : 0 });
    });
    const ownedIds = new Set(rows.map((bot) => bot.id));
    const botOrders = (s.orders || []).filter((order) => !order.botPlan && order.ownerDiscordId === user.id && ownedIds.has(order.botInstanceId));
    const approved = botOrders.filter((order) => order.status === 'approved');
    store.save();
    res.json({
      rows,
      metrics: {
        botCount: rows.length,
        onlineCount: rows.filter((bot) => bot.status === 'online' && bot.subscriptionStatus === 'active').length,
        activeSubscriptions: rows.filter((bot) => bot.subscriptionStatus === 'active').length,
        approvedSales: approved.length,
        pendingSales: botOrders.filter((order) => order.status === 'pending').length,
        revenue: money(approved.reduce((total, order) => total + Number(order.amount || 0), 0))
      },
      recentOrders: botOrders.slice(0, 8).map((order) => ({
        id: order.id, botInstanceId: order.botInstanceId, customerName: order.customerName,
        amount: order.amount, status: order.status, createdAt: order.createdAt
      }))
    });
  });
  router.get('/my-withdrawals', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const pixProfile = customerPixProfile(user.id);
    const rows = (store.getState().withdrawals || [])
      .filter((withdrawal) => withdrawal.ownerDiscordId === user.id)
      .map(({ destinationEncrypted, ...withdrawal }) => ({ ...withdrawal, destination: withdrawal.destination || 'Chave Pix protegida' }));
    res.json({ balance: customerBalanceSnapshot(user.id), fee: CUSTOMER_WITHDRAWAL_FEE, pix: pixProfile ? { configured: true, type: pixProfile.type, masked: pixProfile.masked, createdAt: pixProfile.createdAt } : { configured: false }, rows });
  });
  router.post('/my-pix', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const s = store.getState();
    s.customerPixKeys ||= [];
    if (s.customerPixKeys.some((profile) => profile.ownerDiscordId === String(user.id))) {
      return res.status(409).json({ error: 'A chave Pix já foi cadastrada e não pode ser alterada.' });
    }
    const key = String(req.body?.pixKey || '').trim();
    const type = String(req.body?.pixKeyType || '');
    if (!['cpf', 'cnpj', 'email', 'phone', 'random'].includes(type)) return res.status(400).json({ error: 'Selecione um tipo de chave Pix válido.' });
    if (key.length < 5 || key.length > 200) return res.status(400).json({ error: 'Informe uma chave Pix válida.' });
    const profile = { ownerDiscordId: String(user.id), type, masked: maskedPixKey(key, type), keyEncrypted: encryptSensitive(key), createdAt: new Date().toISOString() };
    s.customerPixKeys.push(profile);
    store.save();
    log('Chave Pix cadastrada', `${user.name || user.id} · ${profile.masked}`);
    res.status(201).json({ pix: { configured: true, type, masked: profile.masked, createdAt: profile.createdAt } });
  });
  router.post('/my-withdrawals', requireCustomer, wrap(async (req, res) => {
    const user = currentUser(req);
    const amount = money(req.body?.amount);
    const pixProfile = customerPixProfile(user.id);
    if (!pixProfile) return res.status(400).json({ error: 'Cadastre sua chave Pix antes de solicitar um saque.' });
    if (!(amount > CUSTOMER_WITHDRAWAL_FEE)) return res.status(400).json({ error: `O saque precisa ser maior que a taxa de ${money(CUSTOMER_WITHDRAWAL_FEE).toFixed(2)}.` });
    const balance = customerBalanceSnapshot(user.id);
    if (amount > balance.available) return res.status(400).json({ error: `Valor acima do saldo disponível (${money(balance.available).toFixed(2)}).` });
    const createdAt = new Date().toISOString();
    const withdrawal = {
      id: newId('wdr'), amount, fee: CUSTOMER_WITHDRAWAL_FEE, netAmount: money(amount - CUSTOMER_WITHDRAWAL_FEE),
      destination: `Chave Pix ${pixProfile.type} protegida`, destinationType: pixProfile.type,
      destinationEncrypted: pixProfile.keyEncrypted, status: 'pending', createdAt, processedAt: null,
      ownerDiscordId: String(user.id), userId: String(user.id)
    };
    const s = store.getState();
    s.withdrawals.unshift(withdrawal);
    store.save();
    log('Saque solicitado', `${user.name || user.id} · R$ ${amount.toFixed(2)}`);
    notify('info', 'Saque solicitado', `R$ ${amount.toFixed(2)} aguardando processamento`);
    const notified = await notifyWithdrawal(withdrawal).catch(() => false);
    const { destinationEncrypted, ...safeWithdrawal } = withdrawal;
    res.status(201).json({ withdrawal: safeWithdrawal, balance: customerBalanceSnapshot(user.id), notified });
  }));
  router.get('/my-bots/orders/:orderId/instance', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const s = store.getState();
    const order = (s.orders || []).find((item) => item.id === req.params.orderId && item.ownerDiscordId === user.id && item.botPlan);
    if (!order) return res.status(404).json({ error: 'Compra de bot não encontrada nesta conta.' });
    const bot = (s.botInstances || []).find((item) => item.ownerDiscordId === user.id && (
      item.id === order.botInstanceId || item.id === order.renewBotInstanceId || item.sourceOrderId === order.id
    ));
    if (!bot) return res.status(409).json({ error: 'O bot ainda está sendo liberado. Atualize esta página em instantes.' });
    res.json({ botInstanceId: bot.id });
  });
  router.get('/my-bots/:id', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    res.json({ bot: clientBot(bot) });
  });
  router.get('/my-bots/:id/dashboard', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const s = store.getState();
    const bot = (s.botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const orders = (s.orders || []).filter((order) => !order.botPlan && order.botInstanceId === bot.id && order.ownerDiscordId === user.id);
    const range = String(req.query.range || '30d');
    const { start, end } = rangeBounds(range);
    const periodOrders = orders.filter((order) => inRange(order.createdAt, start, end));
    const approved = periodOrders.filter((order) => order.status === 'approved');
    const revenue = money(approved.reduce((total, order) => total + Number(order.amount || 0), 0));
    const products = Array.isArray(bot.products) ? bot.products : [];
    const customers = new Set(approved.map((order) => order.customerId || order.customerEmail).filter(Boolean));
    const denominated = periodOrders.filter((order) => ['approved', 'pending', 'canceled', 'refused'].includes(order.status));
    res.json({
      bot: clientBot({ ...bot, productCount: Array.isArray(bot.products) ? bot.products.length : 0 }),
      metrics: {
        revenue,
        estimatedProfit: money(approved.reduce((total, order) => total + Number(order.amount || 0) - Number(order.fee || 0) - Number(order.unitCost || 0), 0)),
        averageTicket: approved.length ? money(revenue / approved.length) : 0,
        approvedSales: approved.length,
        pendingSales: periodOrders.filter((order) => order.status === 'pending').length,
        conversionRate: denominated.length ? round(approved.length / denominated.length * 100) : 0,
        customerCount: customers.size,
        lowStockProducts: products.filter((product) => product.stockMode === 'finite' && (product.stockItems || []).filter((item) => item.status === 'available').length <= Number(bot.settings?.lowStockAlert || 3)).length,
        productCount: products.length
      },
      recentOrders: periodOrders.slice(0, 10).map((order) => ({
        id: order.id, customerName: order.customerName, amount: order.amount,
        status: order.status, createdAt: order.createdAt, paidAt: order.paidAt
      }))
    });
  });
  router.put('/my-bots/:id/settings', requireCustomer, wrap(async (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const body = req.body || {};
    const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
    const displayName = has('displayName') ? String(body.displayName || '').trim() : String(bot.settings?.displayName || '');
    const welcomeMessage = has('welcomeMessage') ? String(body.welcomeMessage || '').trim() : String(bot.settings?.welcomeMessage || '');
    const guildId = has('guildId') ? String(body.guildId || '').trim() : String(bot.settings?.guildId || '');
    const ticketCategoryId = has('ticketCategoryId') ? String(body.ticketCategoryId || '').trim() : String(bot.settings?.ticketCategoryId || '');
    const supportRoleId = has('supportRoleId') ? String(body.supportRoleId || '').trim() : String(bot.settings?.supportRoleId || '');
    const ticketCategoriesText = has('ticketCategories') ? String(body.ticketCategories || '') : null;
    const submittedBotId = has('discordBotId') ? String(body.discordBotId || '').trim() : String(bot.settings?.discordBotId || '');
    const botToken = has('botToken') ? String(body.botToken || '').trim() : '';
    if (displayName.length > 48) return res.status(400).json({ error: 'O nome pode ter até 48 caracteres.' });
    if (welcomeMessage.length > 500) return res.status(400).json({ error: 'A mensagem pode ter até 500 caracteres.' });
    if (guildId && !/^\d{17,20}$/.test(guildId)) return res.status(400).json({ error: 'Informe um ID de servidor Discord válido.' });
    if (ticketCategoryId && !/^\d{17,20}$/.test(ticketCategoryId)) return res.status(400).json({ error: 'Informe um ID de categoria Discord válido.' });
    if (supportRoleId && !/^\d{17,20}$/.test(supportRoleId)) return res.status(400).json({ error: 'Informe um ID de cargo de suporte válido.' });
    let ticketCategories = Array.isArray(bot.settings?.ticketCategories) ? bot.settings.ticketCategories : [];
    if (ticketCategoriesText !== null) {
      const lines = ticketCategoriesText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (lines.length > 25) return res.status(400).json({ error: 'Configure no máximo 25 categorias de ticket.' });
      ticketCategories = [];
      for (const line of lines) {
        const [namePart, idPart = ''] = line.split('|', 2);
        const name = String(namePart || '').trim();
        const categoryId = String(idPart || '').trim();
        if (name.length < 2 || name.length > 60 || !/^\d{17,20}$/.test(categoryId)) return res.status(400).json({ error: 'Use uma categoria por linha no formato Nome | ID da categoria Discord.' });
        ticketCategories.push({ name, categoryId });
      }
    }
    if (submittedBotId && !/^\d{17,20}$/.test(submittedBotId)) return res.status(400).json({ error: 'Informe um ID de bot Discord válido.' });
    if (botToken.length > 256) return res.status(400).json({ error: 'O token do bot informado é inválido.' });
    bot.settings = bot.settings || {};
    let identity = null;
    const discordConfigSubmitted = has('discordBotId') || has('botToken');
    if (botToken) {
      try { identity = await discord.botIdentity(botToken); }
      catch { return res.status(400).json({ error: 'Token inválido ou sem acesso à API do Discord.' }); }
      if (submittedBotId && submittedBotId !== identity.id) return res.status(400).json({ error: 'O ID informado não corresponde ao token deste bot.' });
      const duplicate = (store.getState().botInstances || []).find((item) => item.id !== bot.id && item.settings?.discordBotId === identity.id && item.settings?.discordBotTokenEncrypted);
      if (duplicate) return res.status(409).json({ error: 'Este bot Discord já está vinculado a outra instância.' });
    } else if (discordConfigSubmitted && !bot.settings.discordBotTokenEncrypted) {
      return res.status(400).json({ error: 'Informe o token do bot para concluir a configuração.' });
    } else if (discordConfigSubmitted && submittedBotId && submittedBotId !== bot.settings.discordBotId) {
      return res.status(400).json({ error: 'Para trocar o ID, informe também o novo token do bot.' });
    }
    if (guildId && (has('guildId') || botToken)) {
      const token = botToken || (bot.settings.discordBotTokenEncrypted ? decryptSensitive(bot.settings.discordBotTokenEncrypted) : '');
      if (!token) return res.status(400).json({ error: 'Configure o token antes de selecionar o servidor.' });
      try { await discord.botGuild(guildId, token); }
      catch { return res.status(400).json({ error: 'O bot não está neste servidor. Adicione-o ao servidor e tente novamente.' }); }
    }
    const previousGuild = bot.settings.guildId;
    bot.settings = { ...(bot.settings || {}), displayName, welcomeMessage, guildId, ticketCategoryId, supportRoleId, ticketCategories };
    if (previousGuild && previousGuild !== guildId) {
      for (const key of ['ticketLogChannelId', 'salesLogChannelId', 'systemLogChannelId', 'welcomeChannelId', 'logGuildId']) delete bot.settings[key];
    }
    if (identity) {
      bot.settings.discordBotId = identity.id;
      bot.settings.discordBotName = identity.username || '';
      bot.settings.discordBotAvatarUrl = identity.avatar ? `https://cdn.discordapp.com/avatars/${identity.id}/${identity.avatar}.png?size=256` : '';
      bot.settings.discordBotTokenEncrypted = encryptSensitive(botToken);
    }
    if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
    bot.activityLogs.unshift({ id: newId('blog'), action: 'Configurações atualizadas', detail: displayName || bot.planName, at: new Date().toISOString() });
    bot.activityLogs = bot.activityLogs.slice(0, 500);
    store.save();
    const inviteParams = new URLSearchParams({ client_id: bot.settings.discordBotId, scope: 'bot applications.commands', permissions: '268520464' });
    if (guildId) { inviteParams.set('guild_id', guildId); inviteParams.set('disable_guild_select', 'true'); }
    res.json({ bot: clientBot(bot), inviteUrl: `https://discord.com/oauth2/authorize?${inviteParams.toString()}` });
  }));
  router.get('/my-bots/:id/products', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    res.json({ rows: Array.isArray(bot.products) ? bot.products : [] });
  });
  router.post('/my-bots/:id/products', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    if (!Array.isArray(bot.products)) bot.products = [];
    const input = botProductInput(req.body || {});
    if (input.error) return res.status(400).json({ error: input.error });
    const product = { ...input, id: newId('bprd'), sales: 0, revenue: 0, stockItems: [], createdAt: new Date().toISOString() };
    bot.products.unshift(product);
    if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
    bot.activityLogs.unshift({ id: newId('blog'), action: 'Produto criado', detail: product.name, at: product.createdAt });
    bot.activityLogs = bot.activityLogs.slice(0, 500);
    store.save();
    res.status(201).json({ product });
  });
  router.put('/my-bots/:id/products/:productId', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const product = (bot.products || []).find((item) => item.id === req.params.productId);
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
    const input = botProductInput(req.body || {}, product);
    if (input.error) return res.status(400).json({ error: input.error });
    Object.assign(product, input);
    if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
    bot.activityLogs.unshift({ id: newId('blog'), action: 'Produto atualizado', detail: product.name, at: new Date().toISOString() });
    bot.activityLogs = bot.activityLogs.slice(0, 500);
    store.save();
    res.json({ product });
  });
  router.delete('/my-bots/:id/products/:productId', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    if ((bot.salesPanels || []).some((panel) => (panel.productIds || []).includes(req.params.productId))) return res.status(409).json({ error: 'Remova o produto dos painéis de vendas antes de excluí-lo.' });
    const before = (bot.products || []).length;
    const removed = (bot.products || []).find((item) => item.id === req.params.productId);
    bot.products = (bot.products || []).filter((item) => item.id !== req.params.productId);
    if (bot.products.length === before) return res.status(404).json({ error: 'Produto não encontrado.' });
    if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
    bot.activityLogs.unshift({ id: newId('blog'), action: 'Produto excluído', detail: removed?.name || req.params.productId, at: new Date().toISOString() });
    bot.activityLogs = bot.activityLogs.slice(0, 500);
    store.save();
    res.json({ ok: true });
  });
  router.get('/my-bots/:id/products/:productId/stock', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const product = (bot.products || []).find((item) => item.id === req.params.productId);
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
    res.json({ rows: product.stockItems || [] });
  });
  router.post('/my-bots/:id/products/:productId/stock/import', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const product = (bot.products || []).find((item) => item.id === req.params.productId);
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
    const raw = Array.isArray(req.body?.items) ? req.body.items.join('\n') : String(req.body?.text || '');
    const items = raw.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
    if (!items.length || items.length > 5000 || items.some((value) => value.length > 4000)) return res.status(400).json({ error: 'Informe de 1 a 5.000 itens, um por linha (até 4.000 caracteres cada).' });
    if (!Array.isArray(product.stockItems)) product.stockItems = [];
    const existing = new Set(product.stockItems.map((item) => item.value));
    const unique = [...new Set(items)].filter((value) => !existing.has(value));
    const at = new Date().toISOString();
    const added = unique.map((value) => ({ id: newId('stk'), value, status: 'available', createdAt: at }));
    product.stockItems.push(...added);
    product.stockMode = 'finite';
    if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
    bot.activityLogs.unshift({ id: newId('blog'), action: 'Estoque importado', detail: `${added.length} item(ns) · ${product.name}`, at });
    bot.activityLogs = bot.activityLogs.slice(0, 500);
    store.save();
    res.status(201).json({ added: added.length, duplicates: items.length - unique.length, available: product.stockItems.filter((item) => item.status === 'available').length });
  });
  router.delete('/my-bots/:id/products/:productId/stock/:stockId', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const product = (bot.products || []).find((item) => item.id === req.params.productId);
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
    const stock = (product.stockItems || []).find((item) => item.id === req.params.stockId);
    if (!stock) return res.status(404).json({ error: 'Item de estoque não encontrado.' });
    if (stock.status !== 'available') return res.status(409).json({ error: 'Itens reservados ou entregues não podem ser removidos.' });
    product.stockItems = product.stockItems.filter((item) => item.id !== stock.id);
    store.save();
    res.json({ ok: true });
  });
  router.get('/my-bots/:id/orders', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const s = store.getState();
    const bot = (s.botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const status = String(req.query.status || 'all');
    const search = String(req.query.search || '').trim().toLowerCase();
    const rows = (s.orders || []).filter((order) => order.botInstanceId === bot.id && order.ownerDiscordId === user.id && !order.botPlan)
      .filter((order) => status === 'all' || order.status === status)
      .filter((order) => !search || [order.id, order.customerName, order.customerEmail, order.productName].some((value) => String(value || '').toLowerCase().includes(search)))
      .slice(0, 200).map((order) => ({ id: order.id, customerName: order.customerName, customerEmail: order.customerEmail, customerDiscordId: order.customerDiscordId || null, productName: order.productName, amount: order.amount, status: order.status, deliveryStatus: order.deliveryStatus || null, deliveryError: order.deliveryError || null, method: order.methodLabel || order.method, createdAt: order.createdAt, paidAt: order.paidAt }));
    res.json({ rows });
  });
  router.get('/my-bots/:id/tickets', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const rows = (store.getState().tickets || []).filter((ticket) => ticket.botInstanceId === bot.id && ticket.ownerDiscordId === user.id)
      .slice(0, 200).map(({ botInstanceId, ownerDiscordId, ...ticket }) => ticket);
    res.json({ rows });
  });
  router.get('/my-bots/:id/tickets/:ticketId/transcript', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const ticket = (store.getState().tickets || []).find((item) => item.id === req.params.ticketId && item.botInstanceId === req.params.id && item.ownerDiscordId === user.id);
    if (!ticket) return res.status(404).json({ error: 'Ticket não encontrado nesta conta.' });
    if (!ticket.transcript) return res.status(404).json({ error: 'Transcript ainda não está disponível.' });
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ticket-${String(ticket.id).replace(/[^a-zA-Z0-9_-]/g, '')}.txt"`);
    res.setHeader('X-Transcript-SHA256', String(ticket.transcriptSha256 || ''));
    res.send(ticket.transcript);
  });
  router.get('/my-bots/:id/customers', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const s = store.getState();
    const bot = (s.botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const grouped = new Map();
    for (const order of (s.orders || []).filter((item) => item.botInstanceId === bot.id && item.ownerDiscordId === user.id && !item.botPlan)) {
      const key = order.customerId || order.customerEmail || order.id;
      const row = grouped.get(key) || { id: key, customerId: order.customerDiscordId || null, name: order.customerName || 'Cliente', email: order.customerEmail || '', spent: 0, purchases: 0, lastPurchaseAt: null };
      if (order.status === 'approved') { row.spent = money(row.spent + Number(order.amount || 0)); row.purchases += 1; row.lastPurchaseAt = order.paidAt || order.createdAt; }
      grouped.set(key, row);
    }
    res.json({ rows: [...grouped.values()].sort((a, b) => Date.parse(b.lastPurchaseAt || 0) - Date.parse(a.lastPurchaseAt || 0)) });
  });
  router.get('/my-bots/:id/coupons', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    res.json({ rows: Array.isArray(bot.coupons) ? bot.coupons : [] });
  });
  router.post('/my-bots/:id/coupons', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const code = String(req.body?.code || '').trim().toUpperCase().slice(0, 32);
    const type = req.body?.type === 'fixed' ? 'fixed' : 'percent';
    const value = money(req.body?.value);
    if (!/^[A-Z0-9_-]{3,32}$/.test(code) || !(value > 0) || (type === 'percent' && value > 100)) return res.status(400).json({ error: 'Informe um código e desconto válidos.' });
    if (!Array.isArray(bot.coupons)) bot.coupons = [];
    if (bot.coupons.some((item) => item.code === code)) return res.status(409).json({ error: 'Este código já existe para esta loja.' });
    const coupon = { id: newId('bcpu'), code, type, value, minimumAmount: money(req.body?.minimumAmount), perCustomerLimit: Math.max(0, Number(req.body?.perCustomerLimit) || 0), expiresAt: req.body?.expiresAt || null, usageLimit: Math.max(0, Number(req.body?.usageLimit) || 0), used: 0, redemptions: [], productIds: Array.isArray(req.body?.productIds) ? req.body.productIds.filter((id) => (bot.products || []).some((product) => product.id === id)) : [], active: true, createdAt: new Date().toISOString() };
    bot.coupons.unshift(coupon);
    if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
    bot.activityLogs.unshift({ id: newId('blog'), action: 'Cupom criado', detail: code, at: coupon.createdAt });
    store.save();
    res.status(201).json({ coupon });
  });
  router.patch('/my-bots/:id/coupons/:couponId/toggle', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const coupon = (bot.coupons || []).find((item) => item.id === req.params.couponId);
    if (!coupon) return res.status(404).json({ error: 'Cupom não encontrado.' });
    coupon.active = !coupon.active;
    store.save();
    res.json({ coupon });
  });
  router.delete('/my-bots/:id/coupons/:couponId', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    const before = (bot.coupons || []).length;
    bot.coupons = (bot.coupons || []).filter((item) => item.id !== req.params.couponId);
    if (before === bot.coupons.length) return res.status(404).json({ error: 'Cupom não encontrado.' });
    store.save();
    res.json({ ok: true });
  });
  router.get('/my-bots/:id/activity', requireCustomer, (req, res) => {
    const user = currentUser(req);
    const bot = (store.getState().botInstances || []).find((item) => item.id === req.params.id && item.ownerDiscordId === user.id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado nesta conta.' });
    res.json({ rows: Array.isArray(bot.activityLogs) ? bot.activityLogs.slice(0, 100) : [] });
  });
  router.get('/public/payment-link/:id', (req, res) => {
    const s = store.getState();
    const link = s.paymentLinks.find((l) => l.id === req.params.id);
    if (!link || !link.active) return res.status(404).json({ error: 'Link de pagamento não encontrado.' });
    const product = s.products.find((p) => p.id === link.productId);
    if (!product || !product.active) return res.status(404).json({ error: 'O produto deste link não está mais disponível.' });
    link.views += 1; store.save();
    res.json({ link: { id: link.id, productId: product.id, productName: product.name, description: link.description || product.description, amount: link.amount } });
  });
  router.get('/public/checkout/:orderId', wrap(async (req, res) => {
    const s = store.getState();
    const order = s.orders.find((o) => o.id === req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Pedido não encontrado.' });
    await syncOrderStatus(order);
    res.json({
      order: {
        id: order.id, status: order.status, amount: order.amount, discount: order.discount || 0,
        subtotal: order.subtotal || order.amount, productName: order.productName,
        method: order.methodLabel, createdAt: order.createdAt,
        botPlan: Boolean(order.botPlan)
      }
    });
  }));
  router.post('/public/coupon', (req, res) => {
    const s = store.getState();
    const body = req.body || {};
    const sellerBot = body.botInstanceId && body.botProductId
      ? (s.botInstances || []).find((bot) => bot.id === String(body.botInstanceId) && bot.subscriptionStatus === 'active' && Date.parse(bot.expiresAt) > Date.now())
      : null;
    const product = sellerBot
      ? (sellerBot.products || []).find((p) => p.id === String(body.botProductId) && p.active !== false)
      : s.products.find((p) => p.id === body.productId && p.active);
    if (!product) return res.status(404).json({ error: 'Produto indisponível.' });
    // O subtotal vem do produto (ou do link de pagamento), nunca do valor enviado pelo navegador.
    const quantity = sellerBot ? Math.max(1, Math.min(100, Math.floor(Number(body.quantity) || 1))) : 1;
    let subtotal = money(product.price * quantity);
    if (body.linkId) {
      const link = s.paymentLinks.find((l) => l.id === body.linkId && l.active);
      if (link && link.productId === product.id && Number(link.amount) > 0) subtotal = money(link.amount);
    }
    const resolved = resolveCoupon(s, body.code, product, subtotal, sellerBot ? (sellerBot.coupons || []) : null, String(body.email || '').trim().toLowerCase());
    if (resolved.error) return res.status(400).json({ error: resolved.error });
    if (!resolved.coupon) return res.status(400).json({ error: 'Informe um código de cupom.' });
    res.json({
      coupon: { code: resolved.coupon.code, type: resolved.coupon.type, value: resolved.coupon.value },
      discount: resolved.discount, total: money(subtotal - resolved.discount)
    });
  });

  /* ===== Checkout público (Pix via StorM Wallet) ===== */
  const checkoutHandler = async (req, res) => {
    const s = store.getState();
    const body = req.body || {};
    const buyer = req.discordBuyer || currentUser(req);
    let sellerBot = null;
    let sellerProduct = null;
    let product = null;
    if (body.botInstanceId && body.botProductId) {
      sellerBot = (s.botInstances || []).find((bot) => bot.id === String(body.botInstanceId) && bot.subscriptionStatus === 'active' && Date.parse(bot.expiresAt) > Date.now());
      sellerProduct = sellerBot && (sellerBot.products || []).find((item) => item.id === String(body.botProductId) && item.active !== false);
      if (!sellerBot || !sellerProduct) return res.status(404).json({ error: 'Produto do bot indisponível.' });
      if (!customerPixProfile(sellerBot.ownerDiscordId)?.keyEncrypted) return res.status(409).json({ error: 'O vendedor precisa configurar a chave Pix em Saques antes de receber pedidos.' });
      if (!buyer || buyer.provider !== 'discord') return res.status(401).json({ error: 'Entre com Discord para comprar nesta loja.' });
      product = { ...sellerProduct, kind: 'bot-product' };
    } else {
      product = s.products.find((p) => p.id === body.productId && p.active);
      if (!product) return res.status(404).json({ error: 'Produto indisponível.' });
    }
    if (product.kind === 'bot-plan' && (!buyer || buyer.provider !== 'discord')) {
      return res.status(401).json({ error: 'Entre com Discord antes de comprar um plano.' });
    }
    let renewBot = null;
    if (product.kind === 'bot-plan' && body.botInstanceId && !sellerBot) {
      renewBot = (s.botInstances || []).find((bot) => {
        const currentPlan = s.products.find((item) => item.id === bot.planId);
        return bot.id === String(body.botInstanceId) && bot.ownerDiscordId === buyer.id &&
          (currentPlan?.basePlanId || bot.planId) === (product.basePlanId || product.id);
      });
      if (!renewBot) return res.status(404).json({ error: 'Instância de bot não encontrada para renovação.' });
    }

    // Only the internal Discord gateway can request a checkout without a payer form.
    const discordOnly = Boolean(sellerBot && req.discordNoPayerDetails && buyer?.provider === 'discord');
    const savedPayer = discordOnly ? buyer.payer : null;
    const name = String(discordOnly ? (savedPayer?.name || '') : (body.name || '')).trim().slice(0, 100);
    const email = discordOnly ? '' : String(body.email || '').trim().toLowerCase().slice(0, 254);
    const document = String(discordOnly ? (savedPayer?.document || '') : (body.document || '')).trim();
    if (discordOnly && (name.length < 3 || !isValidCpf(document))) return res.status(400).json({ error: 'Informe nome e CPF válidos de quem paga.' });
    if (!discordOnly && name.length < 3) return res.status(400).json({ error: 'Informe o seu nome completo.' });
    if (!discordOnly && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Informe um e-mail válido para receber o comprovante.' });
    if (!discordOnly && !isValidCpf(document)) return res.status(400).json({ error: 'Informe um CPF válido.' });

    // O valor é calculado no servidor a partir do produto (ou do link de pagamento), nunca do navegador.
    const quantity = sellerBot ? Number(body.quantity || 1) : 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100 || (sellerProduct && (quantity < (Number(sellerProduct.minQuantity) || 1) || quantity > (Number(sellerProduct.maxQuantity) || 1)))) return res.status(400).json({ error: 'Quantidade fora dos limites do produto.' });
    if (sellerProduct && Number(sellerProduct.maxPerCustomer) > 0) {
      const bought = (s.orders || []).filter((o) => o.botInstanceId === sellerBot.id && o.botProductId === sellerProduct.id && o.customerDiscordId === buyer.id && ['approved', 'pending'].includes(o.status)).reduce((n, o) => n + (Number(o.quantity) || 1), 0);
      if (bought + quantity > Number(sellerProduct.maxPerCustomer)) return res.status(409).json({ error: 'Limite de compras por cliente atingido.' });
    }
    let subtotal = money(product.price * quantity);
    if (body.linkId) {
      const link = s.paymentLinks.find((l) => l.id === body.linkId && l.active);
      if (link && link.productId === product.id && Number(link.amount) > 0) subtotal = money(link.amount);
    }

    // Cupom (opcional) — validado contra os cupons reais do painel.
    const resolved = resolveCoupon(s, body.coupon, product, subtotal, sellerBot ? (sellerBot.coupons || []) : null, email);
    if (resolved.error) return res.status(400).json({ error: resolved.error });
    const { coupon, discount } = resolved;
    const amount = money(subtotal - discount);
    if (!(amount > 0)) return res.status(400).json({ error: 'O valor final da compra precisa ser maior que zero.' });

    if (!stormWallet.isConfigured()) {
      return res.status(503).json({ error: 'Pagamentos indisponíveis: configure STORM_WALLET_API_KEY no servidor.', pending: 'STORM_WALLET_API_KEY' });
    }

    const orderId = newId('ord');
    let reservedStockItem = null;
    let reservedStockItems = [];
    if (sellerProduct && sellerProduct.stockMode === 'finite') {
      if (!Array.isArray(sellerProduct.stockItems)) sellerProduct.stockItems = [];
      for (const item of sellerProduct.stockItems) {
        const prior = item.status === 'reserved' && (s.orders || []).find((o) => o.id === item.reservedOrderId);
        if ((prior && ['canceled', 'refused', 'denied'].includes(prior.status)) ||
            (!prior && item.status === 'reserved' && Date.parse(item.reservedUntil || '') <= Date.now())) {
          item.status = 'available'; delete item.reservedOrderId; delete item.reservedUntil;
        }
      }
      reservedStockItems = sellerProduct.stockItems.filter((item) => item.status === 'available').slice(0, quantity);
      if (reservedStockItems.length < quantity) return res.status(409).json({ error: 'Estoque insuficiente para a quantidade escolhida.' });
      reservedStockItem = reservedStockItems[0];
      for (const item of reservedStockItems) {
        item.status = 'reserved'; item.reservedOrderId = orderId;
        item.reservedUntil = new Date(Date.now() + PENDING_TTL_MS).toISOString();
      }
      store.save();
    }
    let payment;
    try {
      payment = await stormWallet.createPayment({
        amount,
        payerName: name,
        payerDocument: document,
      description: `${product.name} — Nex Pay`,
        externalId: orderId,
        idempotencyKey: orderId
      });
    } catch (error) {
      if (error.status >= 400 && error.status < 500) { for (const item of reservedStockItems) { item.status = 'available'; delete item.reservedOrderId; delete item.reservedUntil; } store.save(); }
      console.error(`[checkout] StorM Wallet recusou a cobrança (${error.status}): ${error.message}`);
      const clientError = error.status >= 400 && error.status < 500;
      return res.status(clientError ? 400 : 502).json({ error: clientError ? error.message : 'Não foi possível gerar o Pix agora. Tente novamente em instantes.' });
    }
    if (!payment || !payment.id) {
      return res.status(502).json({ error: 'A StorM Wallet não retornou os dados da cobrança.' });
    }

    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + PENDING_TTL_MS).toISOString();
    const fees = saleFees(amount, payment.netAmount);

    let customer = buyer?.provider === 'discord'
      ? s.customers.find(c => String(c.discord || '') === String(buyer.id))
      : s.customers.find(c => !c.discord && String(c.email || '').toLowerCase() === email);
    if (!customer) {
      customer = { id: newId('cus'), name, email, phone: '', document: discordOnly ? '' : document, discord: null, createdAt: createdAt.toISOString(), totalSpent: 0, orders: 0, lastPurchaseAt: null };
      s.customers.unshift(customer);
    } else if (!discordOnly && !customer.document) {
      customer.document = document;
    }
    if (buyer?.provider === 'discord') customer.discord = String(buyer.id);

    s.orders.unshift({
      id: orderId, customerId: customer.id, customerName: customer.name, customerEmail: email,
      productId: product.id, productName: product.name, amount, subtotal, discount,
      couponCode: coupon ? coupon.code : null,
      ...fees, platformFeeRate: PLATFORM_FEE_RATE,
      method: 'PIX', methodLabel: 'Pix', brand: null, status: 'pending', createdAt: createdAt.toISOString(),
      walletPaymentId: payment.id, paidAt: null, lastSyncAt: null, cardBrand: null, installments: 1,
      botPlan: product.kind === 'bot-plan', ownerDiscordId: sellerBot ? sellerBot.ownerDiscordId : (product.kind === 'bot-plan' ? buyer.id : null),
      customerDiscordId: buyer?.provider === 'discord' ? String(buyer.id) : null,
      discordSaleChannelId: req.discordContext?.channelId || null,
      discordSaleGuildId: req.discordContext?.guildId || null,
      discordCartMessageId: req.discordContext?.cartMessageId || null,
      botInstanceId: sellerBot ? sellerBot.id : null, botProductId: sellerProduct ? sellerProduct.id : null,
      stockItemId: reservedStockItem ? reservedStockItem.id : null,
      stockItemIds: reservedStockItems.map((item) => item.id), quantity,
      unitCost: sellerProduct ? money(sellerProduct.cost) : 0,
      renewBotInstanceId: renewBot ? renewBot.id : null
    });
    s.transactions.unshift({
      id: newId('txn'), orderId, customerId: customer.id, customerName: customer.name,
      amount, method: 'PIX', methodLabel: 'Pix', brand: null, status: 'pending', reason: null,
      createdAt: createdAt.toISOString(),
      history: [{ at: createdAt.toISOString(), label: 'Cobrança criada · StorM Wallet', detail: 'Pix' }]
    });
    if (coupon) {
      coupon.used = (Number(coupon.used) || 0) + 1;
      if (!Array.isArray(coupon.redemptions)) coupon.redemptions = [];
      coupon.redemptions.push({ orderId, customerKey: email, at: createdAt.toISOString() });
    }
    store.save();
    log('Checkout iniciado', `${product.name} · R$ ${amount.toFixed(2)}${coupon ? ` · cupom ${coupon.code}` : ''}`);
    let qrCode = payment.qrCode || null;
    if (payment.pixCode) {
      try { qrCode = await QRCode.toDataURL(String(payment.pixCode), { width: 300, margin: 2 }); }
      catch { /* conserva o QR retornado pelo provedor */ }
    }
    res.status(201).json({
      orderId, walletPaymentId: payment.id,
      subtotal, discount, amount, productName: product.name,
      botPlan: product.kind === 'bot-plan',
      pixCopyPaste: payment.pixCode || null,
      qrCodeBase64: qrCode,
      qrCodeUrl: null,
      expiresAt
    });
  };
  router.post('/checkout', wrap(checkoutHandler));
  router.discordCheckout = async (buyer, body, discordContext = null) => {
    let status = 200, result;
    const response = { status(code) { status = code; return this; }, json(value) { result = value; return this; } };
    await checkoutHandler({ discordBuyer: { id: String(buyer.id), name: String(buyer.name || '').slice(0, 100), payer: buyer.payer, provider: 'discord' },
      discordNoPayerDetails: true, discordContext, body }, response);
    return { status, result };
  };

  /* ===== Sincronização com a StorM Wallet ===== */
  /** Espelha as cobranças reais da conta no painel (o webhook não é reenviado). */
  router.post('/storm/sync', requireAuth, wrap(async (req, res) => {
    if (!stormWallet.isConfigured()) {
      return res.status(503).json({ error: 'StorM Wallet indisponível: configure STORM_WALLET_API_KEY no servidor.', pending: 'STORM_WALLET_API_KEY' });
    }
    try {
      const result = await stormSync.syncPayments();
      const s = store.getState();
      s.activityLogs.unshift({ id: newId('log'), action: 'Sincronização StorM Wallet', detail: `${result.total} cobrança(s) · ${result.created} nova(s) · ${result.updated} atualizada(s)`, at: new Date().toISOString() });
      s.activityLogs = s.activityLogs.slice(0, 200);
      store.save();
      res.json(result);
    } catch (error) {
      console.error(`[sync] ${error.message}`);
      res.status(502).json({ error: 'Não foi possível sincronizar com a StorM Wallet agora. Tente novamente em instantes.' });
    }
  }));

  /* ===== Overview ===== */
  router.get('/overview', requireAuth, (req, res) => {
    const s = store.getState();
    const range = String(req.query.range || '30d');
    const { start, end } = rangeBounds(range);
    const prevStart = start - (end - start);
    const cur = s.orders.filter((o) => o.status === 'approved' && inRange(o.createdAt, start, end));
    const prev = s.orders.filter((o) => o.status === 'approved' && inRange(o.createdAt, prevStart, start));
    const txCur = s.transactions.filter((t) => inRange(t.createdAt, start, end));
    const txPrev = s.transactions.filter((t) => inRange(t.createdAt, prevStart, start));

    const revenue = money(cur.reduce((a, o) => a + o.amount, 0));
    const revenuePrev = money(prev.reduce((a, o) => a + o.amount, 0));
    const fees = money(cur.reduce((a, o) => a + o.fee, 0));
    const refused = txCur.filter((t) => t.status === 'refused').length;
    const refusedPrev = txPrev.filter((t) => t.status === 'refused').length;
    const conversion = txCur.length ? round((cur.length / txCur.length) * 100) : 0;
    const conversionPrev = txPrev.length ? round((prev.length / txPrev.length) * 100) : 0;
    const ticket = cur.length ? money(revenue / cur.length) : 0;
    const ticketPrev = prev.length ? money(revenuePrev / prev.length) : 0;
    const balance = balanceSnapshot();

    // Sparkline (12 buckets) + série do gráfico
    const bucketCount = range === '12m' ? 12 : range === 'today' ? 6 : range === '7d' ? 7 : 14;
    const span = (end - start) / bucketCount;
    const bucketLabel = (t) => {
      const d = new Date(t);
      return range === '12m' ? d.toLocaleDateString('pt-BR', { month: 'short' }) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    };
    const series = { current: [], previous: [] };
    const labels = [];
    for (let i = 0; i < bucketCount; i++) {
      const bStart = start + i * span;
      const bEnd = bStart + span;
      labels.push(bucketLabel(bStart));
      series.current.push(money(s.orders.filter((o) => o.status === 'approved' && inRange(o.createdAt, bStart, bEnd)).reduce((a, o) => a + o.amount, 0)));
      const pStart = bStart - (end - start); const pEnd = bEnd - (end - start);
      series.previous.push(money(s.orders.filter((o) => o.status === 'approved' && inRange(o.createdAt, pStart, pEnd)).reduce((a, o) => a + o.amount, 0)));
    }
    const spark = (n) => series.current.slice(-n);

    const methodDist = {};
    txCur.forEach((t) => { methodDist[t.method] = methodDist[t.method] || { method: t.method, label: t.methodLabel, count: 0, amount: 0 }; methodDist[t.method].count++; methodDist[t.method].amount = money(methodDist[t.method].amount + t.amount); });
    const topProducts = Object.values(cur.reduce((acc, o) => {
      acc[o.productId] = acc[o.productId] || { id: o.productId, name: o.productName, sales: 0, revenue: 0 };
      acc[o.productId].sales++; acc[o.productId].revenue = money(acc[o.productId].revenue + o.amount);
      return acc;
    }, {})).sort((a, b) => b.revenue - a.revenue).slice(0, 5);

    const movements = [
      ...s.orders.filter((o) => o.status === 'approved' && inRange(o.createdAt, start, end)).map((o) => ({ id: o.id, type: 'in', label: `Venda · ${o.productName}`, amount: o.amount, at: o.createdAt })),
      ...s.refunds.filter((r) => inRange(r.createdAt, start, end)).map((r) => ({ id: r.id, type: 'out', label: `Reembolso · ${r.customerName}`, amount: -r.amount, at: r.createdAt })),
      ...s.withdrawals.filter((w) => inRange(w.createdAt, start, end)).map((w) => ({ id: w.id, type: 'out', label: 'Saque', amount: -w.amount, at: w.createdAt }))
    ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);

    res.json({
      range: { key: range, label: RANGES[range]?.label || RANGES['30d'].label, from: new Date(start).toISOString(), to: new Date(end).toISOString() },
      kpis: {
        revenue: { value: revenue, prev: revenuePrev, change: pct(revenue, revenuePrev), spark: spark(12) },
        approved: { value: cur.length, prev: prev.length, change: pct(cur.length, prev.length), spark: spark(12).map((v) => v || 0) },
        refused: { value: refused, prev: refusedPrev, change: pct(refused, refusedPrev), spark: spark(12).map(() => 0) },
        conversion: { value: conversion, prev: conversionPrev, change: round(conversion - conversionPrev), spark: spark(12).map(() => conversion) },
        ticket: { value: ticket, prev: ticketPrev, change: pct(ticket, ticketPrev), spark: spark(12) },
        balance: { value: balance.available, prev: balance.available, change: 0, spark: spark(12) }
      },
      fees: money(fees),
      chart: { labels, ...series },
      approvalRate: txCur.length ? round((txCur.filter((t) => t.status === 'approved').length / txCur.length) * 100) : 0,
      paymentMethods: Object.values(methodDist).sort((a, b) => b.amount - a.amount),
      topProducts,
      recentTransactions: s.transactions.slice(0, 8),
      movements,
      balance
    });
  });

  /* ===== Vendas ===== */
  function filterOrders(query) {
    const s = store.getState();
    const { start, end } = rangeBounds(query.period || 'all');
    const search = String(query.search || '').trim().toLowerCase();
    let rows = s.orders.filter((o) => {
      if (!inRange(o.createdAt, start, end)) return false;
      if (query.status && query.status !== 'all' && o.status !== query.status) return false;
      if (query.method && query.method !== 'all' && o.method !== query.method) return false;
      if (search && !(`${o.id} ${o.customerName} ${o.customerEmail} ${o.productName}`.toLowerCase().includes(search))) return false;
      return true;
    });
    const dir = query.dir === 'asc' ? 1 : -1;
    const sort = query.sort || 'createdAt';
    rows.sort((a, b) => {
      const va = sort === 'amount' ? a.amount : a.createdAt;
      const vb = sort === 'amount' ? b.amount : b.createdAt;
      return va > vb ? dir : va < vb ? -dir : 0;
    });
    return rows;
  }
  router.get('/sales', requireAuth, (req, res) => {
    const rows = filterOrders(req.query);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(5, parseInt(req.query.pageSize, 10) || 10));
    const total = rows.length;
    const totalAmount = money(rows.reduce((a, o) => a + o.amount, 0));
    res.json({ rows: rows.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)), totalAmount });
  });
  router.get('/sales/export', requireAuth, (req, res) => {
    const rows = filterOrders(req.query);
    const header = ['ID', 'Cliente', 'E-mail', 'Produto', 'Valor', 'Taxa', 'Líquido', 'Método', 'Bandeira', 'Status', 'Data'];
    const csv = [header.join(',')].concat(rows.map((o) => [o.id, o.customerName, o.customerEmail || '', o.productName, o.amount.toFixed(2), o.fee.toFixed(2), o.net.toFixed(2), o.methodLabel, o.cardBrand || '', o.status, new Date(o.createdAt).toLocaleString('pt-BR')].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="vendaspurincash-${Date.now()}.csv"`);
    res.send('\uFEFF' + csv);
  });
  router.get('/sales/:id', requireAuth, (req, res) => {
    const s = store.getState();
    const order = s.orders.find((o) => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: 'Venda não encontrada.' });
    const tx = s.transactions.find((t) => t.orderId === order.id);
    res.json({ order, history: tx?.history || [], customer: s.customers.find((c) => c.id === order.customerId) || null });
  });

  /* ===== Transações ===== */
  router.get('/transactions', requireAuth, (req, res) => {
    const s = store.getState();
    const search = String(req.query.search || '').trim().toLowerCase();
    const status = String(req.query.status || 'all');
    let rows = s.transactions.filter((t) => {
      if (status !== 'all' && t.status !== status) return false;
      if (search && !`${t.id} ${t.customerName} ${t.methodLabel}`.toLowerCase().includes(search)) return false;
      return true;
    });
    const counts = { all: s.transactions.length, approved: 0, pending: 0, refused: 0, canceled: 0 };
    s.transactions.forEach((t) => { if (counts[t.status] !== undefined) counts[t.status]++; });
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = 12;
    res.json({ rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pages: Math.max(1, Math.ceil(rows.length / pageSize)), counts });
  });
  router.get('/transactions/:id', requireAuth, (req, res) => {
    const tx = store.getState().transactions.find((t) => t.id === req.params.id);
    if (!tx) return res.status(404).json({ error: 'Transação não encontrada.' });
    res.json({ transaction: tx });
  });

  /* ===== Clientes ===== */
  router.get('/customers', requireAuth, (req, res) => {
    const s = store.getState();
    const search = String(req.query.search || '').trim().toLowerCase();
    let rows = s.customers.filter((c) => !search || `${c.name} ${c.email}`.toLowerCase().includes(search));
    rows = rows.slice().sort((a, b) => (b.lastPurchaseAt || '').localeCompare(a.lastPurchaseAt || ''));
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = 12;
    res.json({ rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pages: Math.max(1, Math.ceil(rows.length / pageSize)) });
  });
  router.get('/customers/:id', requireAuth, (req, res) => {
    const s = store.getState();
    const customer = s.customers.find((c) => c.id === req.params.id);
    if (!customer) return res.status(404).json({ error: 'Cliente não encontrado.' });
    res.json({ customer, purchases: s.orders.filter((o) => o.customerId === customer.id).slice(0, 20), subscriptions: s.subscriptions.filter((x) => x.customerId === customer.id) });
  });
  router.post('/customers', requireAuth, (req, res) => {
    const { name, email, phone } = req.body || {};
    if (!String(name || '').trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || ''))) return res.status(400).json({ error: 'Informe nome e um e-mail válido.' });
    const s = store.getState();
    const customer = { id: newId('cus'), name: String(name).trim(), email: String(email).trim(), phone: String(phone || '').trim(), document: null, discord: null, createdAt: new Date().toISOString(), totalSpent: 0, orders: 0, lastPurchaseAt: null };
    s.customers.unshift(customer); store.save(); log('Cliente criado', customer.name);
    res.status(201).json({ customer });
  });
  router.delete('/customers/:id', requireAuth, (req, res) => {
    const s = store.getState();
    const customer = s.customers.find((c) => c.id === req.params.id);
    if (!customer) return res.status(404).json({ error: 'Cliente não encontrado.' });
    s.customers = s.customers.filter((c) => c.id !== req.params.id); store.save();
    log('Cliente removido', customer.name);
    res.json({ ok: true });
  });

  /* ===== Produtos ===== */
  function validateProduct(body) {
    const name = String(body?.name || '').trim();
    const price = Number(body?.price);
    const errors = {};
    if (name.length < 2) errors.name = 'Informe um nome com pelo menos 2 caracteres.';
    if (!(price > 0)) errors.price = 'O preço precisa ser maior que zero.';
    return { errors, name, price };
  }
  router.get('/products', requireAuth, (req, res) => res.json({ rows: store.getState().products }));
  router.post('/products', requireAuth, (req, res) => {
    const { errors, name, price } = validateProduct(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Verifique os campos.', errors });
    const s = store.getState();
    const product = {
      id: newId('prd'), name, price: money(price),
      description: String(req.body.description || '').slice(0, 400),
      active: req.body.active !== false, image: req.body.image || null,
      variants: Array.isArray(req.body.variants) ? req.body.variants : [],
      sales: 0, revenue: 0, createdAt: new Date().toISOString()
    };
    s.products.unshift(product); store.save(); log('Produto criado', name);
    res.status(201).json({ product });
  });
  router.put('/products/:id', requireAuth, (req, res) => {
    const s = store.getState();
    const product = s.products.find((p) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
    const { errors, name, price } = validateProduct(req.body);
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Verifique os campos.', errors });
    Object.assign(product, { name, price: money(price), description: String(req.body.description || ''), active: req.body.active !== false, image: req.body.image || null, variants: Array.isArray(req.body.variants) ? req.body.variants : product.variants });
    store.save(); log('Produto atualizado', name);
    res.json({ product });
  });
  router.patch('/products/:id/toggle', requireAuth, (req, res) => {
    const s = store.getState();
    const product = s.products.find((p) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
    product.active = !product.active; store.save();
    log('Produto ' + (product.active ? 'ativado' : 'desativado'), product.name);
    res.json({ product });
  });
  router.delete('/products/:id', requireAuth, (req, res) => {
    const s = store.getState();
    const product = s.products.find((p) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
    s.products = s.products.filter((p) => p.id !== req.params.id); store.save(); log('Produto removido', product.name);
    res.json({ ok: true });
  });

  /* ===== Assinaturas ===== */
  router.get('/subscriptions', requireAuth, (req, res) => {
    const s = store.getState();
    const status = String(req.query.status || 'all');
    const rows = s.subscriptions.filter((x) => status === 'all' || x.status === status);
    const mrr = money(s.subscriptions.filter((x) => x.status === 'active').reduce((a, x) => a + x.amount, 0));
    res.json({ rows, counts: { all: s.subscriptions.length, active: s.subscriptions.filter((x) => x.status === 'active').length, canceled: s.subscriptions.filter((x) => x.status === 'canceled').length, pending: s.subscriptions.filter((x) => x.status === 'pending').length }, mrr });
  });
  router.post('/subscriptions/:id/cancel', requireAuth, (req, res) => {
    const s = store.getState();
    const sub = s.subscriptions.find((x) => x.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Assinatura não encontrada.' });
    sub.status = 'canceled'; sub.canceledAt = new Date().toISOString(); sub.nextChargeAt = null; store.save();
    log('Assinatura cancelada', sub.customerName); notify('info', 'Assinatura cancelada', `${sub.customerName} · ${sub.productName}`);
    res.json({ subscription: sub });
  });

  /* ===== Reembolsos ===== */
  router.get('/refunds', requireAuth, (req, res) => {
    const s = store.getState();
    const status = String(req.query.status || 'all');
    res.json({ rows: s.refunds.filter((r) => status === 'all' || r.status === status), counts: { all: s.refunds.length, requested: s.refunds.filter((r) => r.status === 'requested').length, processing: s.refunds.filter((r) => r.status === 'processing').length, refunded: s.refunds.filter((r) => r.status === 'refunded').length, denied: s.refunds.filter((r) => r.status === 'denied').length } });
  });
  router.post('/refunds', requireAuth, (req, res) => {
    const s = store.getState();
    const order = s.orders.find((o) => o.id === req.body?.orderId);
    if (!order) return res.status(404).json({ error: 'Venda não encontrada.' });
    const refund = { id: newId('rfd'), orderId: order.id, customerId: order.customerId, customerName: order.customerName, amount: money(req.body.amount || order.amount), reason: String(req.body.reason || 'Solicitação do cliente').slice(0, 200), status: 'requested', createdAt: new Date().toISOString(), history: [{ at: new Date().toISOString(), label: 'Solicitação registrada', detail: 'Origem: painel' }] };
    s.refunds.unshift(refund); store.save(); notify('warning', 'Reembolso solicitado', `${refund.customerName} · R$ ${refund.amount.toFixed(2)}`);
    res.status(201).json({ refund });
  });
  router.post('/refunds/:id/process', requireAuth, (req, res) => {
    const s = store.getState();
    const refund = s.refunds.find((r) => r.id === req.params.id);
    if (!refund) return res.status(404).json({ error: 'Reembolso não encontrado.' });
    const action = String(req.body?.action || 'process');
    if (action === 'deny') { refund.status = 'denied'; refund.history.push({ at: new Date().toISOString(), label: 'Reembolso recusado', detail: null }); }
    else {
      // O estorno financeiro real é executado pela StorM Wallet (integração pendente de endpoint de reembolso).
      refund.status = 'processing';
      refund.history.push({ at: new Date().toISOString(), label: 'Enviado para processamento', detail: 'Aguardando confirmação da StorM Wallet' });
    }
    store.save(); log('Reembolso ' + action, refund.customerName);
    res.json({ refund, pendingIntegration: action !== 'deny' ? 'Estorno automático requer endpoint de reembolso da StorM Wallet.' : null });
  });

  /* ===== Chargebacks ===== */
  router.get('/chargebacks', requireAuth, (req, res) => res.json({
    rows: store.getState().chargebacks,
    counts: (() => { const s = store.getState().chargebacks; return { all: s.length, received: s.filter((c) => c.status === 'received').length, contested: s.filter((c) => c.status === 'contested').length, won: s.filter((c) => c.status === 'won').length, lost: s.filter((c) => c.status === 'lost').length }; })()
  }));
  router.post('/chargebacks/:id/evidence', requireAuth, (req, res) => {
    const s = store.getState();
    const cb = s.chargebacks.find((c) => c.id === req.params.id);
    if (!cb) return res.status(404).json({ error: 'Chargeback não encontrado.' });
    const files = (Array.isArray(req.body?.evidences) ? req.body.evidences : []).map((e) => String(e).slice(0, 120));
    cb.evidences = [...new Set([...(cb.evidences || []), ...files])];
    if (req.body?.contest) cb.status = 'contested';
    store.save(); log('Chargeback atualizado', cb.id);
    res.json({ chargeback: cb });
  });

  /* ===== Financeiro ===== */
  router.get('/finance/balance', requireAuth, (req, res) => res.json({ balance: balanceSnapshot(), withdrawals: store.getState().withdrawals.slice(0, 5) }));
  router.get('/finance/statement', requireAuth, (req, res) => {
    const s = store.getState();
    const { start, end } = rangeBounds(req.query.period || '30d');
    const type = String(req.query.type || 'all');
    let rows = [
      ...s.orders.filter((o) => o.status === 'approved').map((o) => ({ id: o.id, kind: 'in', label: `Venda · ${o.productName}`, customer: o.customerName, amount: o.amount, at: o.createdAt })),
      ...s.orders.filter((o) => o.status === 'approved').map((o) => ({ id: `${o.id}-fee`, kind: 'fee', label: 'Taxa', customer: o.customerName, amount: -o.fee, at: o.createdAt })),
      ...s.refunds.map((r) => ({ id: r.id, kind: 'refund', label: `Reembolso · ${r.reason}`, customer: r.customerName, amount: -r.amount, at: r.createdAt })),
      ...s.withdrawals.map((w) => ({ id: w.id, kind: 'withdrawal', label: 'Saque', customer: w.destination, amount: -w.amount, at: w.createdAt }))
    ].filter((r) => inRange(r.at, start, end) && (type === 'all' || r.kind === type)).sort((a, b) => b.at.localeCompare(a.at));
    const totals = { in: 0, out: 0, fees: 0, refunds: 0, withdrawals: 0 };
    rows.forEach((r) => { if (r.kind === 'in') totals.in = money(totals.in + r.amount); if (r.kind === 'fee') totals.fees = money(totals.fees - r.amount); if (r.kind === 'refund') totals.refunds = money(totals.refunds - r.amount); if (r.kind === 'withdrawal') totals.withdrawals = money(totals.withdrawals - r.amount); });
    totals.out = money(totals.fees + totals.refunds + totals.withdrawals);
    res.json({ rows: rows.slice(0, 200), totals });
  });
  router.get('/withdrawals', requireAuth, (req, res) => {
    const s = store.getState();
    res.json({
      rows: s.withdrawals.map((withdrawal) => {
        if (!withdrawal.destinationEncrypted) return withdrawal;
        const { destinationEncrypted, ...safeWithdrawal } = withdrawal;
        return { ...safeWithdrawal, destination: `${withdrawal.destinationType || 'Pix'}: ${decryptSensitive(destinationEncrypted)}` };
      }),
      balance: balanceSnapshot(),
      feePercent: s.fees.withdrawal,
      destination: `${s.settings.receiving.bank} · Ag ${s.settings.receiving.agency} · CC ${s.settings.receiving.account}`,
      webhookConfigured: webhookConfigured()
    });
  });
  router.post('/withdrawals', requireAuth, wrap(async (req, res) => {
    const s = store.getState();
    const amount = money(req.body?.amount);
    const balance = balanceSnapshot();
    if (!(amount > 0)) return res.status(400).json({ error: 'Informe um valor válido.' });
    if (amount > balance.available) return res.status(400).json({ error: `Valor acima do saldo disponível (R$ ${balance.available.toFixed(2)}).` });
    const withdrawal = {
      id: newId('wdr'), amount, fee: money(amount * (s.fees.withdrawal / 100)),
      destination: String(req.body?.destination || `${s.settings.receiving.bank} · Ag ${s.settings.receiving.agency} · CC ${s.settings.receiving.account}`),
      status: 'pending', createdAt: new Date().toISOString(), processedAt: null, userId: 'admin'
    };
    s.withdrawals.unshift(withdrawal); store.save();
    log('Saque solicitado', `R$ ${amount.toFixed(2)}`);
    notify('info', 'Saque solicitado', `R$ ${amount.toFixed(2)} aguardando aprovação`);
    const notified = await notifyWithdrawal(withdrawal).catch(() => false);
    res.status(201).json({ withdrawal, balance: balanceSnapshot(), notified });
  }));

  /* ===== Relatórios ===== */
  router.get('/reports', requireAuth, (req, res) => {
    const s = store.getState();
    const range = String(req.query.range || '30d');
    const { start, end } = rangeBounds(range);
    const orders = s.orders.filter((o) => o.status === 'approved' && inRange(o.createdAt, start, end));
    const byDay = {};
    orders.forEach((o) => { const key = new Date(o.createdAt).toISOString().slice(0, 10); byDay[key] = byDay[key] || { date: key, revenue: 0, sales: 0 }; byDay[key].revenue = money(byDay[key].revenue + o.amount); byDay[key].sales++; });
    const byMethod = {};
    orders.forEach((o) => { byMethod[o.method] = byMethod[o.method] || { label: o.methodLabel, revenue: 0, sales: 0 }; byMethod[o.method].revenue = money(byMethod[o.method].revenue + o.amount); byMethod[o.method].sales++; });
    const byProduct = {};
    orders.forEach((o) => { byProduct[o.productId] = byProduct[o.productId] || { name: o.productName, revenue: 0, sales: 0 }; byProduct[o.productId].revenue = money(byProduct[o.productId].revenue + o.amount); byProduct[o.productId].sales++; });
    const revenue = money(orders.reduce((a, o) => a + o.amount, 0));
    const fees = money(orders.reduce((a, o) => a + o.fee, 0));
    const refunds = money(s.refunds.filter((r) => inRange(r.createdAt, start, end)).reduce((a, r) => a + r.amount, 0));
    const chargebacks = money(s.chargebacks.filter((c) => inRange(c.createdAt, start, end)).reduce((a, c) => a + c.amount, 0));
    res.json({
      range: RANGES[range]?.label || range, revenue, fees, net: money(revenue - fees), refunds, chargebacks,
      sales: orders.length,
      conversion: (() => { const tx = s.transactions.filter((t) => inRange(t.createdAt, start, end)); return tx.length ? round((orders.length / tx.length) * 100) : 0; })(),
      timeline: Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)),
      byMethod: Object.values(byMethod).sort((a, b) => b.revenue - a.revenue),
      byProduct: Object.values(byProduct).sort((a, b) => b.revenue - a.revenue)
    });
  });

  /* ===== Integrações / API / Webhooks ===== */
  router.get('/integrations', requireAuth, (req, res) => {
    const s = store.getState();
    const integrations = s.integrations.map((it) => ({
      ...it,
      configured: it.id === 'storm_wallet' ? stormWallet.isConfigured()
        : it.id === 'discord_oauth' ? discord.oauthConfigured()
        : it.id === 'discord_bot' ? discord.botConfigured()
        : it.id === 'discord_webhook' ? webhookConfigured()
        : it.configured,
      status: (it.id === 'storm_wallet' ? stormWallet.isConfigured()
        : it.id === 'discord_oauth' ? discord.oauthConfigured()
        : it.id === 'discord_bot' ? discord.botConfigured()
        : it.id === 'discord_webhook' ? webhookConfigured()
        : it.status === 'connected') ? 'connected' : 'disconnected'
    }));
    res.json({ integrations });
  });
  router.post('/integrations/:id/:action', requireAuth, (req, res) => {
    const s = store.getState();
    const it = s.integrations.find((i) => i.id === req.params.id);
    if (!it) return res.status(404).json({ error: 'Integração não encontrada.' });
    const action = req.params.action;
    if (!['connect', 'disconnect'].includes(action)) return res.status(400).json({ error: 'Ação inválida.' });
    const fixed = ['storm_wallet', 'discord_oauth', 'discord_bot', 'discord_webhook'].includes(it.id);
    if (fixed) {
      return res.status(409).json({ error: 'Esta integração é gerenciada por variáveis de ambiente (.env) e não pode ser alternada por aqui.' });
    }
    it.status = action === 'connect' ? 'connected' : 'disconnected';
    store.save(); log(`Integração ${action}`, it.name);
    res.json({ integration: it });
  });
  router.get('/keys', requireAuth, (req, res) => {
    const k = store.getState().apiKeys;
    const mask = (v) => `${v.slice(0, 8)}${'•'.repeat(Math.max(0, v.length - 12))}${v.slice(-4)}`;
    res.json({ publicKey: k.publicKey, secretMasked: mask(k.secretKey), createdAt: k.createdAt, lastUsedAt: k.lastUsedAt });
  });
  router.post('/keys/reveal', requireAuth, (req, res) => {
    log('Chave secreta revelada', 'Solicitado pelo administrador');
    res.json({ secretKey: store.getState().apiKeys.secretKey });
  });
  router.post('/keys/regenerate', requireAuth, (req, res) => {
    const s = store.getState();
    s.apiKeys = { publicKey: `pk_live_${crypto.randomBytes(10).toString('hex')}`, secretKey: `sk_live_${crypto.randomBytes(18).toString('hex')}`, createdAt: new Date().toISOString(), lastUsedAt: null };
    store.save(); log('Chaves de API regeneradas');
    res.json({ ok: true });
  });
  router.get('/webhooks', requireAuth, (req, res) => {
    const s = store.getState();
    res.json({ rows: s.webhooks, events: ['payment.paid', 'payment.pending', 'payment.refused', 'payment.canceled', 'refund.created', 'chargeback.received', 'subscription.canceled', 'withdrawal.requested'] });
  });
  router.post('/webhooks', requireAuth, (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (!webhookUrl(url)) return res.status(400).json({ error: 'Informe uma URL HTTPS pública válida.' });
    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    if (!events.length) return res.status(400).json({ error: 'Selecione ao menos um evento.' });
    const s = store.getState();
    const hook = { id: newId('wh'), url, events, active: true, createdAt: new Date().toISOString(), deliveries: [] };
    s.webhooks.unshift(hook); store.save(); log('Webhook criado', new URL(url).hostname);
    res.status(201).json({ webhook: hook });
  });
  router.patch('/webhooks/:id', requireAuth, (req, res) => {
    const s = store.getState();
    const hook = s.webhooks.find((w) => w.id === req.params.id);
    if (!hook) return res.status(404).json({ error: 'Webhook não encontrado.' });
    if (req.body?.url && !webhookUrl(req.body.url)) return res.status(400).json({ error: 'Informe uma URL HTTPS pública válida.' });
    if (typeof req.body?.active === 'boolean') hook.active = req.body.active;
    if (Array.isArray(req.body?.events)) hook.events = req.body.events;
    if (req.body?.url) {
      hook.url = String(req.body.url);
    }
    store.save();
    res.json({ webhook: hook });
  });
  router.delete('/webhooks/:id', requireAuth, (req, res) => {
    const s = store.getState();
    s.webhooks = s.webhooks.filter((w) => w.id !== req.params.id); store.save();
    res.json({ ok: true });
  });
  router.post('/webhooks/:id/test', requireAuth, wrap(async (req, res) => {
    const s = store.getState();
    const hook = s.webhooks.find((w) => w.id === req.params.id);
    if (!hook) return res.status(404).json({ error: 'Webhook não encontrado.' });
    const started = Date.now();
    let code = 0; let ok = false; let detail = '';
    try {
      const response = await postWebhook(hook.url, { event: 'ping', at: new Date().toISOString() });
      code = response.status; ok = response.ok;
    } catch { detail = 'Destino indisponível ou não permitido.'; }
    const delivery = { id: newId('dlv'), event: 'ping', status: ok ? 'success' : 'failed', code: code || 0, at: new Date().toISOString(), durationMs: Date.now() - started, detail: detail || null };
    hook.deliveries.unshift(delivery); hook.deliveries = hook.deliveries.slice(0, 50); store.save();
    res.json({ delivery });
  }));
  router.post('/webhooks/:id/deliveries/:deliveryId/resend', requireAuth, (req, res) => {
    const s = store.getState();
    const hook = s.webhooks.find((w) => w.id === req.params.id);
    if (!hook) return res.status(404).json({ error: 'Webhook não encontrado.' });
    const original = hook.deliveries.find((d) => d.id === req.params.deliveryId);
    if (!original) return res.status(404).json({ error: 'Entrega não encontrada.' });
    const delivery = { ...original, id: newId('dlv'), at: new Date().toISOString(), status: 'success', code: 200, resent: true };
    hook.deliveries.unshift(delivery); store.save();
    res.json({ delivery });
  });

  /* ===== Cupons ===== */
  router.get('/coupons', requireAuth, (req, res) => res.json({ rows: store.getState().coupons }));
  router.post('/coupons', requireAuth, (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const value = Number(req.body?.value);
    const type = req.body?.type === 'fixed' ? 'fixed' : 'percent';
    const errors = {};
    if (!/^[A-Z0-9]{3,24}$/.test(code)) errors.code = 'Use de 3 a 24 caracteres (A-Z e 0-9).';
    if (!(value > 0)) errors.value = 'Informe um desconto maior que zero.';
    if (type === 'percent' && value > 90) errors.value = 'O desconto percentual máximo é 90%.';
    if (store.getState().coupons.some((c) => c.code === code)) errors.code = 'Este código já existe.';
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Verifique os campos.', errors });
    const s = store.getState();
    const coupon = { id: newId('cpn'), code, type, value, expiresAt: req.body?.expiresAt || null, usageLimit: Number(req.body?.usageLimit) || 0, used: 0, productIds: Array.isArray(req.body?.productIds) ? req.body.productIds : [], active: true, createdAt: new Date().toISOString() };
    s.coupons.unshift(coupon); store.save(); log('Cupom criado', code);
    res.status(201).json({ coupon });
  });
  router.patch('/coupons/:id/toggle', requireAuth, (req, res) => {
    const s = store.getState();
    const coupon = s.coupons.find((c) => c.id === req.params.id);
    if (!coupon) return res.status(404).json({ error: 'Cupom não encontrado.' });
    coupon.active = !coupon.active; store.save();
    res.json({ coupon });
  });
  router.delete('/coupons/:id', requireAuth, (req, res) => {
    const s = store.getState();
    s.coupons = s.coupons.filter((c) => c.id !== req.params.id); store.save();
    res.json({ ok: true });
  });

  /* ===== Links de pagamento ===== */
  router.get('/payment-links', requireAuth, (req, res) => res.json({ rows: store.getState().paymentLinks }));
  router.post('/payment-links', requireAuth, (req, res) => {
    const s = store.getState();
    const product = s.products.find((p) => p.id === req.body?.productId);
    if (!product) return res.status(404).json({ error: 'Selecione um produto válido.' });
    const linkId = newId('lnk');
    const base = String(process.env.APP_URL || '').replace(/\/+$/, '');
    const link = { id: linkId, productId: product.id, productName: product.name, amount: money(req.body?.amount || product.price), description: String(req.body?.description || `Compra de ${product.name}`), url: `${base}/checkout?link=${linkId}`, views: 0, conversions: 0, active: true, createdAt: new Date().toISOString() };
    s.paymentLinks.unshift(link); store.save(); log('Link de pagamento criado', product.name);
    res.status(201).json({ link });
  });
  router.delete('/payment-links/:id', requireAuth, (req, res) => {
    const s = store.getState();
    s.paymentLinks = s.paymentLinks.filter((l) => l.id !== req.params.id); store.save();
    res.json({ ok: true });
  });

  /* ===== Configurações ===== */
  router.get('/settings', requireAuth, (req, res) => {
    const s = store.getState();
    const user = currentUser(req);
    const activeSessions = [...sessions.values()]
      .filter((session) => session.id === user.id && session.provider === user.provider && session.expires > Date.now())
      .map((session) => ({ id: session.publicId, device: 'Navegador', lastSeenAt: new Date(session.lastSeenAt).toISOString(), current: session === user }));
    res.json({ settings: { ...s.settings, security: { ...s.settings.security, twoFactor: false }, sessions: activeSessions }, account: s.account, fees: s.fees });
  });
  router.put('/settings/:section', requireAuth, (req, res) => {
    const s = store.getState();
    const section = req.params.section;
    const allowed = {
      profile: { name: 'string', email: 'string', phone: 'string' },
      business: { company: 'string', document: 'string', address: 'string' },
      receiving: { bank: 'string', agency: 'string', account: 'string', pixKey: 'string' },
      security: { loginAlerts: 'boolean' },
      notifications: { emailSales: 'boolean', emailWithdrawals: 'boolean', discordSales: 'boolean', discordWithdrawals: 'boolean', weeklyReport: 'boolean' },
      appearance: { theme: 'string', accent: 'string', density: 'string', sidebarCollapsed: 'boolean' }
    };
    if (!Object.hasOwn(allowed, section)) return res.status(404).json({ error: 'Seção de configuração inválida.' });
    const changes = req.body;
    if (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
      Object.entries(changes).some(([key, value]) => !Object.hasOwn(allowed[section], key) || typeof value !== allowed[section][key] || (typeof value === 'string' && value.length > 500))) {
      return res.status(400).json({ error: 'Configuração inválida.' });
    }
    s.settings[section] = { ...s.settings[section], ...changes };
    store.save(); log('Configurações salvas', section);
    res.json({ settings: s.settings[section] });
  });
  router.post('/settings/password', requireAuth, (req, res) => {
    const { current, next } = req.body || {};
    if (!safeEqual(current || '', process.env.ADMIN_PASSWORD || '')) return res.status(400).json({ error: 'A senha atual está incorreta.' });
    if (String(next || '').length < 8) return res.status(400).json({ error: 'A nova senha precisa ter ao menos 8 caracteres.' });
    // A senha administrativa é definida por ADMIN_PASSWORD no .env — não é persistida em texto no store.
    return res.status(409).json({ error: 'A senha é definida por ADMIN_PASSWORD no arquivo .env. Atualize o .env e reinicie o servidor.', pending: '.env' });
  });
  router.post('/settings/2fa', requireAuth, (req, res) => {
    res.status(409).json({ error: '2FA local ainda não está disponível.' });
  });
  router.post('/settings/sessions/:id/revoke', requireAuth, (req, res) => {
    const user = currentUser(req);
    const entry = [...sessions].find(([, session]) => session.publicId === req.params.id && session.id === user.id && session.provider === user.provider);
    if (!entry) return res.status(404).json({ error: 'Sessão não encontrada.' });
    if (entry[1] === user) return res.status(400).json({ error: 'Encerre a sessão atual pelo botão Sair.' });
    sessions.delete(entry[0]);
    res.json({ ok: true });
  });
  router.post('/settings/team', requireAuth, (req, res) => {
    const { name, email, role } = req.body || {};
    if (!String(name || '').trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || ''))) return res.status(400).json({ error: 'Informe nome e e-mail válidos.' });
    const s = store.getState();
    s.settings.team.push({ id: newId('usr'), name: String(name).trim(), email: String(email).trim(), role: String(role || 'Suporte'), status: 'pending' });
    store.save(); log('Membro adicionado', name);
    res.status(201).json({ team: s.settings.team });
  });
  router.delete('/settings/team/:id', requireAuth, (req, res) => {
    const s = store.getState();
    s.settings.team = s.settings.team.filter((x) => x.id !== req.params.id); store.save();
    res.json({ team: s.settings.team });
  });

  /* ===== Painel admin ===== */
  router.get('/admin/status', requireAuth, (req, res) => {
    const s = store.getState();
    const counts = {
      customers: s.customers.length, products: s.products.length, orders: s.orders.length,
      transactions: s.transactions.length, subscriptions: s.subscriptions.length,
      refunds: s.refunds.length, chargebacks: s.chargebacks.length, withdrawals: s.withdrawals.length,
      coupons: s.coupons.length, paymentLinks: s.paymentLinks.length, webhooks: s.webhooks.length
    };
    let storeSize = 0; let storeUpdatedAt = null;
    try { const st = fs.statSync(store.STORE_FILE); storeSize = st.size; storeUpdatedAt = st.mtime.toISOString(); } catch { /* arquivo ainda não criado */ }
    const configured = (id) => id === 'storm_wallet' ? stormWallet.isConfigured()
      : id === 'discord_oauth' ? discord.oauthConfigured()
      : id === 'discord_bot' ? discord.botConfigured()
      : id === 'discord_webhook' ? webhookConfigured()
      : Boolean(s.integrations.find((it) => it.id === id)?.configured);
    res.json({
      platform: process.env.PLATFORM_NAME || 'Nex Pay',
      environment: process.env.NODE_ENV || 'development',
      node: process.version,
      os: process.platform,
      pid: process.pid,
      uptime: Math.floor(process.uptime()),
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
      memory: process.memoryUsage().rss,
      sessions: sessions.size,
      store: { size: storeSize, updatedAt: storeUpdatedAt, createdAt: s.createdAt },
      counts,
      account: { name: s.account.name, email: s.account.email, plan: s.account.plan },
      team: s.settings.team.length,
      integrations: s.integrations.map((it) => ({ id: it.id, name: it.name, category: it.category, configured: configured(it.id) })),
      activity: s.activityLogs.slice(0, 12)
    });
  });

  /* ===== Notificações / Sistema ===== */
  router.get('/notifications', requireAuth, (req, res) => {
    const s = store.getState();
    res.json({ rows: s.notifications.slice(0, 20), unread: s.notifications.filter((n) => !n.read).length });
  });
  router.post('/notifications/read', requireAuth, (req, res) => {
    const s = store.getState();
    if (req.body?.id) s.notifications = s.notifications.map((n) => (n.id === req.body.id ? { ...n, read: true } : n));
    else s.notifications = s.notifications.map((n) => ({ ...n, read: true }));
    store.save();
    res.json({ ok: true });
  });

  return router;
}

function getBotToken(instanceId, ownerDiscordId) {
  const bot = (store.getState().botInstances || []).find((item) => item.id === instanceId && item.ownerDiscordId === ownerDiscordId);
  return bot?.settings?.discordBotTokenEncrypted ? decryptSensitive(bot.settings.discordBotTokenEncrypted) : null;
}

module.exports = { createApi, currentUser, isAdminUser, sessions, createSession, balanceSnapshot, getBotToken, botProductInput, resolveCoupon, syncOrderStatus, isValidCpf };
