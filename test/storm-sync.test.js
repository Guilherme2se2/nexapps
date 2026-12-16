'use strict';

/*
 * Testes da sincronização com a StorM Wallet: uma cobrança real vira/atualiza
 * um pedido no store, sem duplicar registros entre execuções.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const stormSync = require('../src/storm-sync');

function emptyState() {
  return { orders: [], transactions: [], customers: [], products: [] };
}

test('applyPayment cria pedido e transação para uma cobrança nova', () => {
  const state = emptyState();
  const result = stormSync.applyPayment(state, {
    id: 'pay_x', externalId: 'pedido-1', amount: 100, netAmount: 97.02,
    status: 'PENDENTE', createdAt: '2026-07-25T03:00:00.000Z', completedAt: null
  });

  assert.equal(result, 'created');
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].walletPaymentId, 'pay_x');
  assert.equal(state.orders[0].id, 'pedido-1');
  assert.equal(state.orders[0].status, 'pending');
  assert.equal(state.orders[0].source, 'storm_wallet');
  assert.equal(state.orders[0].net, 97.02);
  assert.equal(state.transactions.length, 1);
  assert.equal(state.transactions[0].orderId, 'pedido-1');
  assert.equal(state.transactions[0].status, 'pending');
});

test('applyPayment atualiza o status de um pedido existente e é idempotente', () => {
  const state = emptyState();
  state.orders.push({
    id: 'ord_1', walletPaymentId: 'pay_x', status: 'pending', amount: 100,
    customerId: null, productId: null, customerName: 'Cobrança', productName: 'Cobrança',
    fee: 0, net: 100, createdAt: '2026-07-25T03:00:00.000Z', lastSyncAt: null, paidAt: null
  });
  state.transactions.push({ orderId: 'ord_1', status: 'pending', history: [] });

  const completed = { id: 'pay_x', externalId: 'ord_1', amount: 100, netAmount: 97.02, status: 'COMPLETO', completedAt: '2026-07-25T03:05:00.000Z' };
  assert.equal(stormSync.applyPayment(state, completed), 'updated');
  assert.equal(state.orders[0].status, 'approved');
  assert.equal(state.orders[0].paidAt, '2026-07-25T03:05:00.000Z');
  assert.equal(state.transactions[0].status, 'approved');
  assert.equal(state.orders.length, 1, 'não cria um segundo pedido');

  // Repetir a mesma cobrança não altera nada.
  assert.equal(stormSync.applyPayment(state, completed), 'unchanged');
  assert.equal(state.orders.length, 1);
});
