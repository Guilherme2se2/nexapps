'use strict';

/*
 * Nex Pay — camada de persistência.
 * Armazena tudo em um único arquivo JSON (data/store.json) com cache em memória.
 * Todos os números do dashboard são derivados deste store, garantindo consistência
 * entre as páginas (vendas, transações, financeiro, relatórios...).
 *
 * O painel começa zerado: não há base de demonstração. Os dados exibidos vêm
 * das cobranças reais da conta StorM Wallet (sincronizadas para este store).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const changes = new EventEmitter();

const DATA_DIR = path.join(__dirname, '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

const round = (n) => Math.round(n * 100) / 100;
const id = (prefix) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`;

const MONTHLY_BOT_PLANS = [
  { id: 'nexpay-bot-iniciante', name: 'Iniciante', description: 'Plano mensal para começar com seu bot Discord.', price: 9.99, active: true, kind: 'bot-plan', durationDays: 30 },
  { id: 'nexpay-bot-profissional', name: 'Profissional', description: 'Plano mensal com recursos avançados para seu bot Discord.', price: 14.99, active: true, kind: 'bot-plan', durationDays: 30 },
  { id: 'nexpay-bot-enterprise', name: 'Enterprise', description: 'Plano mensal completo para seu bot Discord.', price: 44.99, active: true, kind: 'bot-plan', durationDays: 30 }
];
const BOT_PLANS = [
  ...MONTHLY_BOT_PLANS,
  ...MONTHLY_BOT_PLANS.map((plan) => ({
    ...plan, id: `${plan.id}-anual`, basePlanId: plan.id,
    name: `${plan.name} anual`, description: 'Plano anual para seu bot Discord.',
    price: Math.round(plan.price * 1200) / 100, durationDays: 365
  }))
];

/* ------------------------------------------------------------------ *
 * Seed — estado inicial vazio. Só a conta, as configurações e as
 * integrações são pré-preenchidas; todo o resto entra pela sincronização
 * com a StorM Wallet.
 * ------------------------------------------------------------------ */
function seed() {
  const now = Date.now();
  const day = 86400000;
  return {
    createdAt: new Date().toISOString(),
    account: {
      name: 'Administrador Nex Pay',
      email: process.env.ADMIN_EMAIL || 'admin@vendeon.com.br',
      company: 'Nex Pay Pagamentos LTDA',
      document: '42.881.305/0001-77',
      phone: '+55 11 98888-1234',
      avatar: null,
      plan: 'Business',
      planRenewsAt: new Date(now + 18 * day).toISOString(),
      createdAt: new Date(now).toISOString()
    },
    fees: { pix: 0.99, credit: 3.99, debit: 2.49, boleto: 1.99, withdrawal: 1.5 },
    customers: [],
    products: BOT_PLANS.map((p) => ({ ...p, image: null, variants: [], sales: 0, revenue: 0, createdAt: new Date(now).toISOString() })),
    orders: [],
    botInstances: [],
    tickets: [],
    transactions: [],
    subscriptions: [],
    refunds: [],
    chargebacks: [],
    withdrawals: [],
    customerPixKeys: [],
    coupons: [],
    paymentLinks: [],
    notifications: [],
    activityLogs: [],
    integrations: [
      { id: 'storm_wallet', name: 'StorM Wallet', category: 'Pagamentos', description: 'Processamento de cobranças Pix via StorM Wallet.', status: 'connected', configured: true },
      { id: 'discord_oauth', name: 'Discord Login', category: 'Autenticação', description: 'Login de clientes via Discord OAuth2.', status: 'connected', configured: true },
      { id: 'discord_bot', name: 'Discord Bot', category: 'Automação', description: 'Entrega de produtos e notificações no servidor.', status: 'connected', configured: true },
      { id: 'discord_webhook', name: 'Webhook de Saques', category: 'Notificações', description: 'Avisa o Discord a cada solicitação de saque.', status: 'connected', configured: true },
      { id: 'meta_ads', name: 'Meta Ads', category: 'Marketing', description: 'Envie eventos de conversão para o Facebook.', status: 'disconnected', configured: false },
      { id: 'google_analytics', name: 'Google Analytics 4', category: 'Analytics', description: 'Acompanhe o funil de compra no GA4.', status: 'disconnected', configured: false },
      { id: 'zapier', name: 'Zapier', category: 'Automação', description: 'Conecte a Nex Pay a milhares de apps.', status: 'disconnected', configured: false }
    ],
    apiKeys: {
      publicKey: `pk_live_${crypto.randomBytes(10).toString('hex')}`,
      secretKey: `sk_live_${crypto.randomBytes(18).toString('hex')}`,
      createdAt: new Date(now).toISOString(),
      lastUsedAt: null
    },
    webhooks: [],
    settings: {
      profile: { name: 'Administrador Nex Pay', email: process.env.ADMIN_EMAIL || 'admin@vendeon.com.br', phone: '+55 11 98888-1234' },
      business: { company: 'Nex Pay Pagamentos LTDA', document: '42.881.305/0001-77', address: 'Av. Paulista, 1000 — São Paulo/SP' },
      receiving: { bank: 'Banco Purin', agency: '0001', account: '12345-6', pixKey: 'admin@vendeon.com.br', type: 'Pix' },
      security: { twoFactor: false, loginAlerts: true },
      notifications: { emailSales: true, emailWithdrawals: true, discordSales: true, discordWithdrawals: true, weeklyReport: false },
      appearance: { theme: 'dark', accent: '#00E58A', density: 'comfortable', sidebarCollapsed: false },
      team: [
        { id: id('usr'), name: 'Administrador Nex Pay', email: process.env.ADMIN_EMAIL || 'admin@vendeon.com.br', role: 'Proprietário', status: 'active' }
      ],
      sessions: [
        { id: id('ses'), device: 'Chrome · Windows', ip: '191.0.0.1', location: 'São Paulo, BR', current: true, lastSeenAt: new Date().toISOString() }
      ]
    }
  };
}

/* ------------------------------------------------------------------ *
 * Load / Save
 * ------------------------------------------------------------------ */
let state = null;

/** Ajusta dados antigos: links de pagamento, integração e pedidos migrados do provedor anterior. */
function normalize(loaded) {
  loaded.products = Array.isArray(loaded.products) ? loaded.products : [];
  for (const plan of BOT_PLANS) {
    const product = loaded.products.find((p) => p.id === plan.id);
    if (!product) loaded.products.push({ ...plan, image: null, variants: [], sales: 0, revenue: 0, createdAt: new Date().toISOString() });
    else Object.assign(product, { ...plan, sales: product.sales || 0, revenue: product.revenue || 0 });
  }
  if (!Array.isArray(loaded.botInstances)) loaded.botInstances = [];
  if (!Array.isArray(loaded.tickets)) loaded.tickets = [];
  for (const bot of loaded.botInstances) {
    if (!Array.isArray(bot.products)) bot.products = [];
    if (!Array.isArray(bot.coupons)) bot.coupons = [];
    if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
    if (!bot.settings || typeof bot.settings !== 'object') bot.settings = {};
    for (const cart of Object.values(bot.salesCarts || {})) {
      if (cart && typeof cart === 'object') { delete cart.closing; delete cart.checkoutStartedAt; }
    }
    for (const product of bot.products) {
      if (!Array.isArray(product.variants)) product.variants = [];
      if (!Array.isArray(product.stockItems)) product.stockItems = [];
      if (!product.deliveryType) product.deliveryType = 'manual';
      if (!loaded.automaticDeliveryMigrationV1 && (product.stockMode === 'finite' || String(product.deliveryMessage || '').trim())) {
        product.deliveryType = 'automatic';
      }
    }
  }
  loaded.automaticDeliveryMigrationV1 = true;
  const base = String(process.env.APP_URL || '').replace(/\/+$/, '');
  if (base && Array.isArray(loaded.paymentLinks)) {
    loaded.paymentLinks.forEach((link) => {
      if (/^https?:\/\/pay\.purincash\.com\/l\//.test(String(link.url || ''))) link.url = `${base}/checkout?link=${link.id}`;
    });
  }
  // Integração e pedidos criados quando o provedor era outro passam a apontar para a StorM Wallet.
  if (Array.isArray(loaded.integrations)) {
    loaded.integrations.forEach((it) => {
      if (it.id === 'yuvex') { it.id = 'storm_wallet'; it.name = 'StorM Wallet'; it.category = 'Pagamentos'; it.description = 'Processamento de cobranças Pix via StorM Wallet.'; }
    });
  }
  if (Array.isArray(loaded.orders)) {
    loaded.orders.forEach((order) => {
      if (order.yuvexPaymentId && !order.walletPaymentId) order.walletPaymentId = order.yuvexPaymentId;
      if ('yuvexPaymentId' in order) delete order.yuvexPaymentId;
    });
  }
  if (Array.isArray(loaded.transactions)) {
    loaded.transactions.forEach((tx) => {
      (tx.history || []).forEach((entry) => {
        if (entry.detail === 'YuvexPay') entry.detail = 'StorM Wallet';
        if (typeof entry.label === 'string') entry.label = entry.label.replace(/YuvexPay/g, 'StorM Wallet');
      });
    });
  }
  return loaded;
}

function load() {
  if (state) return state;
  try {
    if (fs.existsSync(STORE_FILE)) {
      state = normalize(JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')));
      save();
      return state;
    }
  } catch (error) {
    console.error(`Falha ao ler o store (${error.message}). Recriando a base.`);
  }
  state = normalize(seed());
  save();
  return state;
}

let flushTimer = null;
function save() {
  changes.emit('change');
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${STORE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
      fs.renameSync(tmp, STORE_FILE);
    } catch (error) {
      console.error(`Falha ao salvar o store: ${error.message}`);
    }
  }, 120);
}

function getState() { return load(); }
function reset() {
  state = seed();
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2)); } catch { /* ignore */ }
  return state;
}

module.exports = { getState, save, reset, id, round, STORE_FILE, DATA_DIR, onChange: (listener) => changes.on('change', listener) };
