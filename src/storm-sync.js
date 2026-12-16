'use strict';

/*
 * Sincroniza as cobranças reais da conta StorM Wallet para o store local.
 * Assim Visão geral, Vendas, Transações e Financeiro refletem a conta real,
 * sem depender do webhook (que não é reenviado).
 *
 * Não cria nem altera cobranças na Wallet: apenas lê e espelha os dados.
 */

const store = require('./store');
const stormWallet = require('./storm-wallet');
const { reconcileSaleFees } = require('./sale-fees');

const { id: newId, round } = store;

/** Marca os registros criados a partir de cobranças que não vieram do nosso checkout. */
const SOURCE = 'storm_wallet';

/** Busca todas as páginas de cobranças da conta. */
async function fetchAllPayments() {
  const all = [];
  let page = 1;
  for (;;) {
    const data = await stormWallet.listPayments({ page, limit: 100 });
    const items = Array.isArray(data && data.items) ? data.items : [];
    all.push(...items);
    const totalPages = Number(data && data.pagination ? data.pagination.totalPages : 1) || 1;
    if (page >= totalPages) break;
    page += 1;
    if (page > 100) break; // trava de segurança contra loop infinito
  }
  return all;
}

const walletStatus = (payment) => stormWallet.WALLET_STATUS[String(payment && payment.status ? payment.status : '').toUpperCase()] || 'pending';

/** Pedido sintético para uma cobrança que não passou pelo nosso checkout. */
function buildOrder(payment, status) {
  const amount = round(payment.amount);
  const net = round(payment.netAmount != null ? payment.netAmount : amount);
  const createdAt = payment.createdAt || new Date().toISOString();
  return {
    id: payment.externalId || newId('ord'),
    customerId: null, customerName: 'Cobrança StorM Wallet', customerEmail: null,
    productId: null, productName: 'Cobrança StorM Wallet',
    amount, subtotal: amount, discount: 0, couponCode: null,
    fee: round(amount - net), net,
    method: 'PIX', methodLabel: 'Pix', brand: null,
    status, createdAt, walletPaymentId: payment.id,
    paidAt: status === 'approved' ? (payment.completedAt || null) : null,
    lastSyncAt: null, cardBrand: null, installments: 1, source: SOURCE
  };
}

function buildTransaction(order) {
  const label = order.status === 'approved' ? 'Pagamento aprovado'
    : order.status === 'refused' ? 'Pagamento não concluído'
      : order.status === 'canceled' ? 'Cobrança cancelada'
        : 'Aguardando pagamento';
  return {
    id: newId('txn'), orderId: order.id, customerId: null, customerName: order.customerName,
    amount: order.amount, method: 'PIX', methodLabel: 'Pix', brand: null,
    status: order.status, reason: null, createdAt: order.createdAt,
    history: [
      { at: order.createdAt, label: 'Cobrança da StorM Wallet', detail: 'Pix' },
      { at: order.paidAt || order.createdAt, label, detail: null }
    ]
  };
}

/** Aplica uma cobrança ao estado local (atualiza o pedido existente ou cria um novo). */
function applyPayment(state, payment) {
  const status = walletStatus(payment);
  const order = state.orders.find((o) => o.walletPaymentId === payment.id || (payment.externalId && o.id === payment.externalId));
  if (order) {
    if (!stormWallet.matchesPayment(order, payment)) return 'unchanged';
    const feesUpdated = reconcileSaleFees(order, payment);
    if (order.status === status || order.status === 'approved') return feesUpdated ? 'updated' : 'unchanged';
    stormWallet.applyStatus(state, order, status, payment.completedAt);
    return 'updated';
  }
  const created = buildOrder(payment, status);
  state.orders.unshift(created);
  state.transactions.unshift(buildTransaction(created));
  return 'created';
}

/** Sincroniza todas as cobranças da conta. Não faz nada se a Wallet não estiver configurada. */
async function syncPayments() {
  if (!stormWallet.isConfigured()) return { ok: false, reason: 'not_configured' };
  const payments = await fetchAllPayments();
  const state = store.getState();
  let created = 0;
  let updated = 0;
  for (const payment of payments) {
    const result = applyPayment(state, payment);
    if (result === 'created') created += 1;
    else if (result === 'updated') updated += 1;
  }
  if (created || updated) {
    state.orders.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    state.transactions.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    store.save();
  }
  return { ok: true, total: payments.length, created, updated };
}

module.exports = { syncPayments, applyPayment, fetchAllPayments, SOURCE };
