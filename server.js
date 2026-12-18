'use strict';

/*
 * Nex Pay — servidor principal.
 * - Estáticos (landing, login, dashboard)
 * - OAuth2 do Discord (login de clientes)
 * - Webhook da StorM Wallet (assinatura + reconciliação)
 * - API do painel
 * - Bot do Discord
 */

require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');

const store = require('./src/store');
const { publicHealth } = require('./src/public-status');
const { landingData } = require('./src/public-landing');
const { reconcileSaleFees } = require('./src/sale-fees');
const { applyBotGrant } = require('./src/bot-grant-migration');
const api = require('./src/api');
const discord = require('./src/discord');
const stormWallet = require('./src/storm-wallet');
const stormSync = require('./src/storm-sync');
const { deliverBotOrder } = require('./src/bot-delivery');
const { backupState, botHealth, inspectPermissions } = require('./src/operations');
const { sendDiscordLog } = require('./src/discord-logs');
const { processCartRecovery } = require('./src/cart-recovery');
const { createSalesInstance } = require('./bot/sales-instance');
const salesPanels = require('./src/discord-sales-panels');
const { notifyApprovedSale, hasSaleLog } = require('./src/discord-sale-notifications');
const { createRateLimit, browserMutationGuard, securityHeaders, constantEqual, inlineScriptHashes } = require('./src/site-security');

const botRuntimes = new Map();
let publicationSyncTimer;
let runtimeReconcileTimer;
store.onChange(() => {
  clearTimeout(runtimeReconcileTimer);
  runtimeReconcileTimer = setTimeout(() => {
    try { reconcileBotRuntimes(); } catch (error) { console.error('[instâncias] ' + error.message); }
  }, 300);
  runtimeReconcileTimer.unref();
  clearTimeout(publicationSyncTimer);
  publicationSyncTimer = setTimeout(() => {
    for (const runtime of botRuntimes.values()) {
      if (runtime.client.status().connected) void runtime.syncPublications().catch((error) => console.error(`[publicações] ${error.message}`));
    }
  }, 300);
  publicationSyncTimer.unref();
});

function reconcileBotRuntimes() {
  const state = store.getState();
  const activeIds = new Set();
  let changed = false;
  for (const instance of state.botInstances || []) {
    if (Date.parse(instance.expiresAt) <= Date.now() && instance.subscriptionStatus !== 'expired') { instance.subscriptionStatus = 'expired'; changed = true; }
    const eligible = instance.runtimeEnabled !== false && instance.subscriptionStatus === 'active' && Date.parse(instance.expiresAt) > Date.now() && instance.settings?.discordBotTokenEncrypted;
    if (!eligible) {
      const running = botRuntimes.get(instance.id);
      if (running) { running.client.stop(); botRuntimes.delete(instance.id); }
      if (instance.status !== 'offline') { instance.status = 'offline'; changed = true; }
      continue;
    }
    activeIds.add(instance.id);
    let token;
    try { token = api.getBotToken(instance.id, instance.ownerDiscordId); }
    catch (error) {
      const running = botRuntimes.get(instance.id);
      if (running) { running.client.stop(); botRuntimes.delete(instance.id); }
      instance.status = 'offline'; instance.runtimeError = error.message;
      changed = true;
      continue;
    }
    if (!token) continue;
    if (instance.status === 'online') void salesPanels.sync(instance, token, store.save).catch((error) => console.error(`[publicações] ${error.message}`));
    const fingerprint = crypto.createHash('sha256').update(`${token}:${instance.settings?.guildId || ''}:${Boolean(instance.settings?.welcomeChannelId)}:${instance.runtimeRevision || 0}`).digest('hex');
    let running = botRuntimes.get(instance.id);
    if (running && running.fingerprint !== fingerprint) { running.client.stop(); botRuntimes.delete(instance.id); running = null; }
    if (!running) {
      const client = createSalesInstance({
        instance, token, discord, store, createCheckout: apiRouter.discordCheckout,
        onReady: (ready) => {
          const current = (store.getState().botInstances || []).find((item) => item.id === instance.id);
          if (current) {
            current.settings ||= {};
            const guilds = (ready.guilds || []).filter(g => /^\d{17,20}$/.test(String(g.id || '')));
            if (!current.settings.guildId && guilds.length === 1) current.settings.guildId = String(guilds[0].id);
            current.status = 'online'; delete current.runtimeError; store.save();
          }
        }
      });
      botRuntimes.set(instance.id, { client, fingerprint, syncPublications: () => salesPanels.sync(instance, token, store.save) });
      instance.status = 'starting';
      delete instance.runtimeError;
      client.start();
      changed = true;
    } else {
      const status = running.client.status();
      instance.runtimeDiagnostics ||= {};
      instance.runtimeDiagnostics.latencyMs = status.latencyMs ?? null;
      instance.runtimeDiagnostics.startedAt = status.startedAt;
      const nextStatus = status.connected ? 'online' : 'offline';
      if (instance.status !== nextStatus || instance.runtimeError !== (status.error || undefined)) {
        instance.status = nextStatus;
        if (status.error) instance.runtimeError = status.error; else delete instance.runtimeError;
        changed = true;
      }
    }
  }
  for (const [id, running] of botRuntimes) {
    if (!activeIds.has(id)) { running.client.stop(); botRuntimes.delete(id); }
  }
  if (changed) store.save();
}

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const APP_URL = String(process.env.APP_URL || 'https://nexapps.discloud.app').replace(/\/+$/, '');
const PUBLIC_DIR = path.join(__dirname, 'public');

function runBackup() {
  try { backupState(store.getState(), path.join(store.DATA_DIR, 'backups')); }
  catch (error) { console.error('[backup] ' + error.message); }
}
let operationsRunning = false;
async function monitorInstances() {
  if (operationsRunning) return;
  operationsRunning = true;
  try {
    const state = store.getState();
    for (const instance of state.botInstances || []) {
      if (instance.status === 'online') {
        try {
          const token = api.getBotToken(instance.id, instance.ownerDiscordId);
          if (token) {
            const issues = await inspectPermissions(instance, token, discord);
            instance.runtimeDiagnostics = { ...instance.runtimeDiagnostics, issues, checkedAt: new Date().toISOString() };
          }
        } catch (error) {
          instance.runtimeDiagnostics = { ...instance.runtimeDiagnostics, issues: ['Não foi possível verificar as permissões do Discord.'], checkedAt: new Date().toISOString() };
        }
      }
      const health = botHealth(instance, (state.tickets || []).filter(t => t.botInstanceId === instance.id && t.ownerDiscordId === instance.ownerDiscordId),
        (state.orders || []).filter(o => o.botInstanceId === instance.id && o.ownerDiscordId === instance.ownerDiscordId));
      const previous = new Set(instance.activeAlertKeys || []);
      const fresh = health.alerts.filter(a => !previous.has(a.key));
      instance.activeAlertKeys = health.alerts.map(a => a.key);
      if (fresh.length) {
        try {
          const token = api.getBotToken(instance.id, instance.ownerDiscordId);
          if (token && instance.status === 'online') await sendDiscordLog(token, instance, 'system', instance.settings?.guildId, 'Alertas da instância',
            fresh.map(a => ({ name: 'Atenção', value: a.message })));
          if (token && fresh.some(a => ['offline', 'payments', 'delivery'].includes(a.key))) {
            await discord.sendDirectMessage(token, instance.ownerDiscordId, { allowed_mentions: { parse: [] },
              embeds: [{ title: 'Alertas da sua instância Nex Pay', color: 0xe9a23b,
                description: fresh.map(a => '• ' + a.message).join('\n').slice(0, 4000) }] });
          }
        } catch { /* Alertas continuam disponíveis no painel. */ }
      }
    }
    store.save();
  } finally { operationsRunning = false; }
}
setInterval(runBackup, 60 * 60 * 1000).unref();
setInterval(() => { void monitorInstances().catch(error => console.error('[monitor] ' + error.message)); }, 15 * 60 * 1000).unref();

const app = express();
app.disable('x-powered-by');
app.use(securityHeaders(APP_URL, [
  ...inlineScriptHashes(PUBLIC_DIR),
  ...inlineScriptHashes(path.join(__dirname, 'landing', 'out'), true)
]));
app.get('/assets/vendor/lucide.min.js', (req, res) =>
  res.sendFile(path.join(__dirname, 'node_modules', 'lucide', 'dist', 'umd', 'lucide.min.js')));
const secureCookies = APP_URL.startsWith('https://') ? '; Secure' : '';

/* --------------------------- Helpers --------------------------- */
function redirectUri(req) {
  return process.env.DISCORD_REDIRECT_URI || APP_URL + '/auth/callback';
}
function setCookie(res, value, { maxAge = 600, name = 'pc_state' } = {}) {
  res.append('Set-Cookie', `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureCookies}`);
}
function clearCookie(res, name) {
  res.append('Set-Cookie', `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookies}`);
}
function pending(res, feature, envVar) {
  return res.status(503).json({
    error: `${feature} indisponível: configure ${envVar} no arquivo .env.`,
    pending: envVar
  });
}
/** Monta a URL da foto de perfil do Discord (avatar personalizado ou padrão). */
function discordAvatarUrl(user) {
  if (typeof user.avatar === 'string' && user.avatar) {
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`;
  }
  const discriminator = Number(user.discriminator || 0);
  const index = discriminator ? discriminator % 5 : Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

/* --------------------- Webhook StorM Wallet (raw body) --------------------- */
const webhookRouter = express.Router();
webhookRouter.post('/', express.raw({ type: '*/*', limit: '256kb' }), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!process.env.STORM_WALLET_WEBHOOK_SECRET) return res.status(503).json({ error: 'STORM_WALLET_WEBHOOK_SECRET não configurada.', pending: 'STORM_WALLET_WEBHOOK_SECRET' });
  if (!stormWallet.verifyWebhook(raw, req.headers['x-storm-signature'])) return res.status(401).json({ error: 'Assinatura do webhook inválida.' });

  let payload;
  try { payload = JSON.parse(raw.toString('utf8') || '{}'); } catch { return res.status(400).json({ error: 'Corpo do webhook inválido.' }); }

  const state = store.getState();
  const result = stormWallet.applyPaymentEvent(state, payload);
  if (result.feesUpdated) store.save();
  if (result.ok && result.order && !result.duplicate) {
    const order = result.order;
    state.notifications.unshift({ id: store.id('ntf'), type: order.status === 'approved' ? 'success' : 'info', title: order.status === 'approved' ? 'Pagamento aprovado' : 'Pagamento não concluído', message: `${order.productName} · R$ ${order.amount.toFixed(2)}`, read: false, at: new Date().toISOString() });
    store.save();
    void deliverBotOrder(state, order, store.save).catch((error) => console.error(`[entrega] ${error.message}`));
    void notifyApprovedSale(state, order, api.getBotToken, store.save).catch(error => console.error(`[venda discord] ${error.message}`));
    console.log(`[webhook] ${payload.event} aplicado à venda ${order.id}.`);
  }
  // Resposta 2xx rápida: a Wallet não reenvia o aviso caso a rota falhe.
  res.json({ received: true });
});
app.use('/webhook', webhookRouter);

/* ---------- Reserva: consulta periódica de cobranças ainda pendentes ---------- */
const PENDING_TTL_MS = 30 * 60 * 1000;
async function reconcilePendingOrders() {
  if (!stormWallet.isConfigured()) return;
  const state = store.getState();
  let changed = false;
  for (const order of state.orders) {
    if (order.status !== 'pending' || !order.walletPaymentId) continue;
    if (!order.botInstanceId && Date.now() - Date.parse(order.createdAt) > PENDING_TTL_MS) {
      stormWallet.applyStatus(state, order, 'canceled', new Date().toISOString());
      changed = true;
      continue;
    }
    try {
      const payment = await stormWallet.getPayment(order.walletPaymentId);
      if (!payment || !stormWallet.matchesPayment(order, payment)) {
        console.error('[reserva] Cobrança divergente para pedido ' + order.id);
        continue;
      }
      if (reconcileSaleFees(order, payment)) changed = true;
      const status = stormWallet.WALLET_STATUS[String(payment && payment.status ? payment.status : '').toUpperCase()];
      if (status && status !== 'pending') {
        stormWallet.applyStatus(state, order, status, payment.completedAt);
        await deliverBotOrder(state, order, store.save);
        void notifyApprovedSale(state, order, api.getBotToken, store.save).catch(error => console.error(`[venda discord] ${error.message}`));
        changed = true;
      }
    } catch (error) {
      if (error.status !== 404) console.error(`[reserva] Falha ao consultar ${order.walletPaymentId}: ${error.message}`);
    }
  }
  if (changed) store.save();
}
setInterval(() => { reconcilePendingOrders().catch((error) => console.error(`[reserva] ${error.message}`)); }, 5 * 60 * 1000).unref();
let cartRecoveryRunning = false;
async function reconcileCartRecovery() {
  if (cartRecoveryRunning) return;
  cartRecoveryRunning = true;
  try { await processCartRecovery({ state: store.getState(), save: store.save, discord, getBotToken: api.getBotToken }); }
  catch (error) { console.error(`[carrinhos] ${error.message}`); }
  finally { cartRecoveryRunning = false; }
}
setInterval(reconcileCartRecovery, 15000).unref();
setInterval(async () => {
  const state = store.getState();
  const pending = state.orders.filter((order) => order.status === 'approved' && order.botInstanceId && order.botProductId && ['pending', 'failed', 'sending'].includes(order.deliveryStatus)).slice(0, 20);
  for (const order of pending) await deliverBotOrder(state, order, store.save).catch((error) => console.error(`[entrega] ${error.message}`));
  const notifications = state.orders.filter(order => order.status === 'approved' && !order.discordSaleNotifiedAt &&
    (order.discordSaleChannelId || hasSaleLog(state.botInstances.find(b => b.id === order.botInstanceId && b.ownerDiscordId === order.ownerDiscordId), order))).slice(0, 20);
  for (const order of notifications) await notifyApprovedSale(state, order, api.getBotToken, store.save).catch(error => console.error(`[venda discord] ${error.message}`));
}, 60 * 1000).unref();

/* ---------- Sincronização: espelha as cobranças reais da conta no painel ---------- */
async function syncWalletPayments() {
  try {
    const result = await stormSync.syncPayments();
    if (result.ok && (result.created || result.updated)) console.log(`[sync] StorM Wallet: ${result.created} nova(s) e ${result.updated} atualizada(s) de ${result.total}.`);
  } catch (error) {
    console.error(`[sync] Falha ao sincronizar as cobranças da StorM Wallet: ${error.message}`);
  }
}
setInterval(syncWalletPayments, 5 * 60 * 1000).unref();

/* ------------------------------ Body parsers ------------------------------ */
app.use('/api', createRateLimit({ windowMs: 60000, max: 300 }), browserMutationGuard(APP_URL));
app.use('/api/auth/login', createRateLimit({ windowMs: 15 * 60000, max: 8 }));
app.use('/api/checkout', createRateLimit({ windowMs: 5 * 60000, max: 20 }));
app.use('/auth', createRateLimit({ windowMs: 15 * 60000, max: 60 }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/status/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(publicHealth(store));
});
app.get('/api/public/landing', (req, res) => {
  res.set('Cache-Control', 'public, max-age=30');
  res.json(landingData(store.getState()));
});

/* ------------------------------- OAuth Discord ------------------------------- */
app.get('/auth/discord', (req, res) => {
  if (!discord.oauthConfigured()) return pending(res, 'Login com Discord', 'DISCORD_CLIENT_ID/DISCORD_CLIENT_SECRET');
  const returnTo = String(req.query.return || '');
  if (/^\/(?!\/)[^\r\n]*$/.test(returnTo) && !returnTo.includes('\\')) setCookie(res, encodeURIComponent(returnTo), { maxAge: 600, name: 'pc_return' });
  else clearCookie(res, 'pc_return');
  const state = crypto.randomBytes(24).toString('hex');
  setCookie(res, state);
  res.redirect(discord.authorizeUrl({ redirectUri: redirectUri(req), state, prompt: req.query.direct === '1' ? 'none' : 'consent' }));
});

app.get('/auth/callback', async (req, res) => {
  const back = (code) => res.redirect(`/login?auth=${code}`);
  const cookies = Object.fromEntries(String(req.headers.cookie || '').split(';').map((p) => { const i = p.indexOf('='); return i > -1 ? [p.slice(0, i).trim(), p.slice(i + 1).trim()] : []; }).filter((x) => x.length === 2));
  if (typeof req.query.state !== 'string' || !cookies.pc_state || !constantEqual(req.query.state, cookies.pc_state)) return back('invalid');
  clearCookie(res, 'pc_state');
  if (req.query.error) return back('cancelled');
  try {
    const token = await discord.exchangeCode({ code: String(req.query.code || ''), redirectUri: redirectUri(req) });
    const granted = new Set(String(token.scope || '').split(/\s+/));
    if (!discord.SCOPES.every((s) => granted.has(s))) return back('permissions');
    const user = await discord.fetchUser(token.access_token);
    let returnTo = '/dashboard.html';
    try {
      const requested = decodeURIComponent(cookies.pc_return || '');
      if (/^\/(?!\/)[^\r\n]*$/.test(requested) && !requested.includes('\\')) returnTo = requested;
    } catch { /* invalid return path falls back to the dashboard */ }
    const guildId = String(process.env.DISCORD_AUTO_JOIN_GUILD_ID || '').trim() || '1582778010187202753';
    if (/^\d{17,20}$/.test(guildId) && discord.botConfigured()) {
      await discord.addUserToGuild({ guildId, userId: user.id, accessToken: token.access_token })
        .catch((error) => console.error(`[oauth] guilds.join falhou: ${error.message}`));
    }
    if (cookies.pc_sid) api.sessions.delete(cookies.pc_sid);
    const sid = api.createSession({
        id: user.id,
        name: String(user.global_name || user.username || 'Cliente Discord').slice(0, 80),
        email: typeof user.email === 'string' ? user.email.slice(0, 254) : null,
        avatar: discordAvatarUrl(user),
        provider: 'discord'
    });
    res.append('Set-Cookie', `pc_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secureCookies}`);
    clearCookie(res, 'pc_return');
    console.log(`[oauth] ${user.username} autenticado via Discord.`);
    res.redirect(returnTo);
  } catch (error) {
    console.error(`[oauth] Falha no login Discord: ${error.message}`);
    back('failed');
  }
});

/* ---------------------------------- API ---------------------------------- */
const apiRouter = api.createApi();
app.use('/api', apiRouter);

/* -------------------------------- Estáticos -------------------------------- */
app.get('/dashboard.html', (req, res) => {
  const cookies = Object.fromEntries(String(req.headers.cookie || '').split(';').map((p) => {
    const i = p.indexOf('=');
    return i > -1 ? [p.slice(0, i).trim(), p.slice(i + 1).trim()] : [];
  }).filter((x) => x.length === 2));
  const session = api.sessions.get(cookies.pc_sid);
  if (!session || session.expires < Date.now() || (!api.isAdminUser(session) && session.provider !== 'discord')) return res.redirect('/login');
  res.sendFile(path.join(PUBLIC_DIR, 'dashboard.html'));
});
app.get('/dashboard', (req, res) => {
  const cookies = Object.fromEntries(String(req.headers.cookie || '').split(';').map((p) => {
    const i = p.indexOf('=');
    return i > -1 ? [p.slice(0, i).trim(), p.slice(i + 1).trim()] : [];
  }).filter((x) => x.length === 2));
  const session = api.sessions.get(cookies.pc_sid);
  if (!session || session.expires < Date.now()) return res.redirect('/login');
  if (api.isAdminUser(session) || session.provider === 'discord') return res.sendFile(path.join(PUBLIC_DIR, 'dashboard.html'));
  return res.redirect('/login');
});
const serveBotDashboard = (req, res) => {
  const session = api.currentUser(req);
  const botId = String(req.query.id || '');
  if (!session || session.provider !== 'discord') {
    const sections = new Set(['products', 'stock', 'orders', 'customers', 'coupons', 'reports', 'activity', 'settings', 'subscription', 'tickets']);
    const section = sections.has(String(req.query.section || '')) ? String(req.query.section) : '';
    const query = new URLSearchParams({ id: botId.slice(0, 100) });
    if (section) query.set('section', section);
    const returnTo = `/bot-dashboard?${query.toString()}${section ? `#${section}` : ''}`;
    return res.redirect(`/auth/discord?direct=1&return=${encodeURIComponent(returnTo)}`);
  }
  const bot = (store.getState().botInstances || []).find((item) => item.id === botId && item.ownerDiscordId === session.id);
  if (!bot) return res.redirect('/meusbots');
  return res.sendFile(path.join(PUBLIC_DIR, 'bot-dashboard.html'));
};
app.get('/bot-dashboard', serveBotDashboard);
app.get('/bot-dashboard.html', serveBotDashboard);
const serveBotOptions = (req, res) => {
  const session = api.currentUser(req);
  const botId = String(req.query.id || '');
  if (!session || session.provider !== 'discord')
    return res.redirect('/auth/discord?direct=1&return=' + encodeURIComponent('/configurar-bot?id=' + encodeURIComponent(botId.slice(0, 100))));
  const bot = (store.getState().botInstances || []).find((item) => item.id === botId && item.ownerDiscordId === session.id);
  if (!bot) return res.redirect('/meusbots');
  return res.sendFile(path.join(PUBLIC_DIR, 'configurar-bot.html'));
};
app.get('/configurar-bot', serveBotOptions);
app.get('/configurar-bot.html', serveBotOptions);
app.get('/meusbots', (req, res) => {
  const cookies = Object.fromEntries(String(req.headers.cookie || '').split(';').map((p) => {
    const i = p.indexOf('=');
    return i > -1 ? [p.slice(0, i).trim(), p.slice(i + 1).trim()] : [];
  }).filter((x) => x.length === 2));
  const session = api.sessions.get(cookies.pc_sid);
  if (!session || session.expires < Date.now()) return res.redirect('/auth/discord?direct=1&return=%2Fmeusbots');
  if (session.provider === 'discord') return res.sendFile(path.join(PUBLIC_DIR, 'meus-bots.html'));
  if (api.isAdminUser(session)) return res.redirect('/dashboard');
  return res.redirect('/login');
});
app.get('/customer-dashboard.html', (req, res) => res.redirect('/dashboard'));
app.get('/status', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'status.html')));
// The Next.js landing is exported at build time and served by the existing application.
app.use(express.static(path.join(__dirname, 'landing', 'out'), { index: 'index.html', dotfiles: 'deny' }));
app.use(express.static(PUBLIC_DIR, { extensions: ['html'], dotfiles: 'deny' }));
app.get('/login', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'login.html')));
app.get('/checkout', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'checkout.html')));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html')));

/* ------------------------------ Error handler ------------------------------ */
app.use((error, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = error.status || error.statusCode || 500;
  if (status >= 500) console.error(`[http] ${req.method} ${req.path}: ${error.message}`);
  res.status(status).json({ error: status >= 500 ? 'Erro interno no servidor.' :
    status === 413 ? 'Solicitação muito grande.' : 'Solicitação inválida.' });
});

/* ---------------------------------- Start ---------------------------------- */
if (applyBotGrant(store.getState())) store.save();
const server = app.listen(PORT, HOST, () => {
  store.getState(); // garante a base criada
  runBackup();
  void monitorInstances().catch(error => console.error('[monitor] ' + error.message));
  console.log(`\n  Nex Pay no ar em ${APP_URL}`);
  console.log(`  Painel:   ${APP_URL}/dashboard`);
  console.log(`  Login:    ${APP_URL}/login`);
  console.log(`  Webhook:  POST ${APP_URL}/webhook\n`);
  console.log(`  StorM Wallet ... ${stormWallet.isConfigured() ? 'configurada' : 'PENDENTE (STORM_WALLET_API_KEY)'}`);
  console.log(`  Discord OAuth .. ${discord.oauthConfigured() ? 'configurado' : 'PENDENTE (DISCORD_CLIENT_ID/SECRET)'}`);
  console.log(`  Bot Discord .... ${discord.botConfigured() ? 'configurado' : 'PENDENTE (DISCORD_TOKEN/CLIENT_ID)'}`);
  require('./src/withdrawal-webhook'); // garante carregamento da config de webhook
  console.log('');
  syncWalletPayments(); // espelha as cobranças reais da conta ao subir
  bot.start();
  reconcileBotRuntimes();
});

setInterval(() => {
  try { reconcileBotRuntimes(); }
  catch (error) { console.error(`[instâncias] ${error.message}`); }
}, 15000).unref();

let bot = { start() {}, stop() {}, status: () => ({ configured: false }) };
try {
  bot = discord.createBot({ onReady: () => {} });
} catch (error) {
  console.warn(`[bot] Não foi possível inicializar o bot: ${error.message}`);
}

function stopAllBots() {
  bot.stop();
  for (const { client } of botRuntimes.values()) client.stop();
  botRuntimes.clear();
}
process.on('SIGINT', () => { stopAllBots(); server.close(() => process.exit(0)); });
process.on('SIGTERM', () => { stopAllBots(); server.close(() => process.exit(0)); });
