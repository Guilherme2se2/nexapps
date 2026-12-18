'use strict';
const { reconcileSaleFees } = require('./sale-fees');

/*
 * Cliente StorM Wallet — pagamentos Pix.
 * Todas as chamadas saem do servidor; a chave nunca vai para o navegador.
 *
 *   Base:      https://wallet.stormapplications.com
 *   Auth:      header x-api-key: <STORM_WALLET_API_KEY>
 *   Criar:     POST /api/v1/payments/create
 *   Consultar: GET  /api/v1/payments/:id
 *   Conta:     GET  /api/v1/account
 *   Webhook:   header X-Storm-Signature = HMAC-SHA256 (hexadecimal) do corpo bruto,
 *              com STORM_WALLET_WEBHOOK_SECRET usado como texto; X-Storm-Event = payment.completed | payment.failed.
 *
 * Respostas: sucesso { success: true, data: {...} } · erro { success: false, error: "..." }.
 */

const crypto = require('crypto');

const BASE_URL = 'https://wallet.stormapplications.com';
const REQUEST_TIMEOUT = 15000;
const MAX_AMOUNT = 100000;

const round = (n) => Math.round(n * 100) / 100;

/** Evento do webhook → status interno do pedido. */
const EVENT_STATUS = { 'payment.completed': 'approved', 'payment.failed': 'refused' };
/** Status da Wallet → status interno do pedido. */
const WALLET_STATUS = { COMPLETO: 'approved', PENDENTE: 'pending', FALHA: 'refused', CANCELADO: 'canceled' };

function apiKey() { return String(process.env.STORM_WALLET_API_KEY || '').trim(); }
function webhookSecret() { return String(process.env.STORM_WALLET_WEBHOOK_SECRET || ''); }
function isConfigured() { return Boolean(apiKey()); }

class StormError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'StormError';
    this.status = status || 502;
    this.code = code || null;
  }
}

/** Faz uma chamada autenticada à Wallet e devolve o campo `data`. */
async function request(pathname, options = {}) {
  const key = apiKey();
  if (!key) throw new StormError('A StorM Wallet não está configurada. Defina STORM_WALLET_API_KEY no servidor.', 503, 'NOT_CONFIGURED');

  let response;
  try {
    response = await fetch(`${BASE_URL}${pathname}`, {
      ...options,
      signal: options.signal || AbortSignal.timeout(REQUEST_TIMEOUT),
      headers: {
        'x-api-key': key,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers
      }
    });
  } catch (error) {
    throw new StormError('Não foi possível falar com a StorM Wallet. Tente novamente.', 504, 'NETWORK_ERROR');
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || payload.success === false) {
    const fields = response.status === 400 && Array.isArray(payload?.details)
      ? [...new Set(payload.details.map(detail => detail?.field).filter(field => ['amount', 'payerName', 'payerDocument', 'description', 'externalId', 'split'].includes(field)))] : [];
    const message = fields.length ? `Campos inválidos na StorM: ${fields.join(', ')}.`
      : payload && payload.error ? String(payload.error) : `A StorM Wallet respondeu com HTTP ${response.status}.`;
    throw new StormError(message, response.status || 502, payload ? payload.error : null);
  }
  return payload.data;
}

/**
 * Cria uma cobrança Pix.
 * @param {object} params
 * @param {number} params.amount         Valor em reais (> 0, até 100000).
 * @param {string} params.payerName      Nome do pagador (3 a 100 caracteres).
 * @param {string} params.payerDocument  CPF do pagador (com ou sem pontuação).
 * @param {string} params.description    Descrição (1 a 200 caracteres).
 * @param {string} [params.externalId]   ID do pedido (até 100 caracteres).
 * @param {string} [params.idempotencyKey] Chave de idempotência (padrão: externalId).
 * @returns {Promise<object>} { id, externalId, amount, netAmount, pixCode, qrCode, status }
 */
async function createPayment({ amount, payerName, payerDocument, description, externalId, idempotencyKey, split }) {
  const value = round(Number(amount));
  if (!(value > 0) || value > MAX_AMOUNT) throw new StormError('Valor inválido para cobrança.', 400, 'INVALID_AMOUNT');
  if (String(payerName || '').trim().length < 3 || !validPayerCpf(payerDocument)) {
    throw new StormError('Informe nome e CPF válidos do pagador.', 400, 'INVALID_PAYER');
  }

  const body = {
    amount: value,
    description: String(description || 'Pagamento Nex Pay').slice(0, 200)
  };
  if (payerName) body.payerName = String(payerName).slice(0, 100);
  if (payerDocument) body.payerDocument = String(payerDocument);
  if (externalId) body.externalId = String(externalId).slice(0, 100);
  if (split) body.split = split;

  const key = String(idempotencyKey || externalId || '').slice(0, 100);
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await request('/api/v1/payments/create', {
        method: 'POST',
        headers: key ? { 'Idempotency-Key': key } : undefined,
        body: JSON.stringify(body)
      });
    } catch (error) {
      lastError = error;
      // HTTP 500 = erro na Wallet: repetir com a MESMA chave de idempotência.
      // 409 = chave em andamento ou já usada (paga/falhou): não repetir.
      if (error.status !== 500 || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
  throw lastError;
}

function validPayerCpf(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const check = length => {
    const sum = [...digits.slice(0, length)].reduce((n, d, i) => n + Number(d) * (length + 1 - i), 0);
    return ((sum * 10) % 11) % 10;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

/** Consulta uma cobrança pelo id da Wallet. */
async function getPayment(paymentId) {
  return request(`/api/v1/payments/${encodeURIComponent(paymentId)}`, { method: 'GET' });
}

/**
 * Lista as cobranças da conta.
 * @returns {Promise<{ items: object[], pagination: { page: number, limit: number, total: number, totalPages: number } }>}
 */
async function listPayments({ status, startDate, endDate, page = 1, limit = 100 } = {}) {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (startDate) query.set('startDate', startDate);
  if (endDate) query.set('endDate', endDate);
  query.set('page', String(page));
  query.set('limit', String(Math.min(100, Math.max(1, Number(limit) || 100))));
  return request(`/api/v1/payments?${query.toString()}`, { method: 'GET' });
}

/** Valida a chave atual consultando a conta. */
async function getAccount() {
  return request('/api/v1/account', { method: 'GET' });
}

/** Confere a assinatura X-Storm-Signature (HMAC-SHA256 hex do corpo bruto). */
function verifyWebhook(rawBody, signature) {
  const secret = webhookSecret();
  if (!secret) return false;
  const provided = String(signature || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(provided)) return false;
  const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''), 'utf8');
  const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Aplica um status a um pedido (pedido, transação, cliente e produto). Idempotente. */
function applyStatus(state, order, status, atIso) {
  if (order.status === status || order.status === 'approved') return;
  const at = atIso || new Date().toISOString();
  order.status = status;
  order.paidAt = status === 'approved' ? at : null;

  const tx = state.transactions.find((t) => t.orderId === order.id);
  if (tx) {
    tx.status = status;
    tx.history.push({
      at,
      label: status === 'approved' ? 'Pagamento aprovado · StorM Wallet' : 'Pagamento não concluído · StorM Wallet',
      detail: status
    });
  }

  if (status === 'approved' && order.customerId) {
    const customer = state.customers.find((c) => c.id === order.customerId);
    if (customer) { customer.totalSpent = round(customer.totalSpent + order.amount); customer.orders += 1; customer.lastPurchaseAt = at; }
    const product = state.products.find((p) => p.id === order.productId);
    if (product) { product.sales += 1; product.revenue = round(product.revenue + order.amount); }
  }
  if (status === 'approved' && order.botInstanceId && order.botProductId && order.ownerDiscordId) {
    const bot = (state.botInstances || []).find((instance) => instance.id === order.botInstanceId && instance.ownerDiscordId === order.ownerDiscordId);
    const product = bot && (bot.products || []).find((item) => item.id === order.botProductId);
    if (product) {
      if (!order.deliveryStatus) order.deliveryStatus = 'pending';
      product.sales = (Number(product.sales) || 0) + 1;
      product.revenue = round((Number(product.revenue) || 0) + order.amount);
      bot.lastSaleAt = at;
    }
  }
  if (order.botInstanceId && order.ownerDiscordId) {
    const bot = (state.botInstances || []).find((instance) => instance.id === order.botInstanceId && instance.ownerDiscordId === order.ownerDiscordId);
    if (bot) {
      const product = (bot.products || []).find((item) => item.id === order.botProductId);
      const ids = order.stockItemIds || [order.stockItemId];
      const stocks = product ? (product.stockItems || []).filter((item) => ids.includes(item.id) && item.reservedOrderId === order.id) : [];
      for (const stock of stocks) {
        if (status === 'approved') {
          stock.status = 'sold';
          stock.soldAt = at;
          order.deliveryStatus = 'pending';
        } else {
          stock.status = 'available';
          delete stock.reservedOrderId;
          delete stock.reservedUntil;
        }
      }
      if (!Array.isArray(bot.activityLogs)) bot.activityLogs = [];
      bot.activityLogs.unshift({ id: `blog_${crypto.randomBytes(5).toString('hex')}`, action: status === 'approved' ? 'Pagamento aprovado' : 'Pedido atualizado', detail: `${order.productName} · ${order.id} · R$ ${Number(order.amount || 0).toFixed(2)}`, at });
      bot.activityLogs = bot.activityLogs.slice(0, 500);
    }
  }
  if (status === 'approved' && order.botPlan && order.ownerDiscordId) {
    if (!Array.isArray(state.botInstances)) state.botInstances = [];
    const product = state.products.find((p) => p.id === order.productId);
    const duration = (Number(product && product.durationDays) || 30) * 86400000;
    const renewal = order.renewBotInstanceId && state.botInstances.find((instance) => instance.id === order.renewBotInstanceId && instance.ownerDiscordId === order.ownerDiscordId);
    if (renewal) {
      const base = Math.max(Date.parse(at), Date.parse(renewal.expiresAt) || 0);
      renewal.expiresAt = new Date(base + duration).toISOString();
      renewal.subscriptionStatus = 'active';
      renewal.planId = order.productId;
      renewal.planName = order.productName;
      renewal.sourceOrderId = order.id;
      order.botInstanceId = renewal.id;
    } else if (state.botInstances.some((instance) => instance.sourceOrderId === order.id)) {
      order.botInstanceId = state.botInstances.find((instance) => instance.sourceOrderId === order.id).id;
    } else {
      const expiresAt = new Date(Date.parse(at) + duration).toISOString();
      const instance = {
        id: `bot_${crypto.randomBytes(8).toString('hex')}`,
        ownerDiscordId: order.ownerDiscordId,
        ownerName: order.customerName,
        planId: order.productId,
        planName: order.productName,
        sourceOrderId: order.id,
        status: 'offline',
        subscriptionStatus: 'active',
        createdAt: at,
        expiresAt,
        products: [],
        settings: {}
      };
      state.botInstances.unshift(instance);
      order.botInstanceId = instance.id;
    }
  }
}

/**
 * Processa um evento de webhook da StorM Wallet sobre o estado do store.
 * Não fala com a rede e não persiste — quem chama decide salvar.
 * @returns {{ ok: boolean, order?: object, duplicate?: boolean, ignored?: boolean, reason?: string }}
 */
function matchesPayment(order, data) {
  return !((data.id && order.walletPaymentId && data.id !== order.walletPaymentId) ||
    (data.externalId && data.externalId !== order.id) ||
    (data.amount != null && (!Number.isFinite(Number(data.amount)) || round(Number(data.amount)) !== round(Number(order.amount)))));
}

function applyPaymentEvent(state, payload, atIso) {
  const event = String(payload && payload.event ? payload.event : '');
  const status = EVENT_STATUS[event];
  if (!status) return { ok: false, reason: 'unsupported_event' };

  const data = (payload && payload.data) || {};
  const order = state.orders.find((o) => (data.id && o.walletPaymentId === data.id) || (data.externalId && o.id === data.externalId));
  // O webhook cobre todas as cobranças da conta: se não for nossa, apenas ignoramos.
  if (!order) return { ok: true, ignored: true };
  if (!matchesPayment(order, data)) {
    return { ok: true, ignored: true, reason: 'payment_mismatch' };
  }
  const feesUpdated = reconcileSaleFees(order, data);
  // Idempotência: o mesmo aviso pode chegar mais de uma vez.
  if (order.status === status || order.status === 'approved') return { ok: true, order, duplicate: true, feesUpdated };

  applyStatus(state, order, status, data.completedAt || atIso);
  return { ok: true, order, duplicate: false };
}

module.exports = {
  BASE_URL,
  isConfigured,
  createPayment,
  getPayment,
  listPayments,
  getAccount,
  verifyWebhook,
  applyPaymentEvent,
  matchesPayment,
  applyStatus,
  EVENT_STATUS,
  WALLET_STATUS,
  StormError
};
