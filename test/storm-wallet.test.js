'use strict';

/*
 * Testes da integração StorM Wallet:
 *  - verificação da assinatura X-Storm-Signature (HMAC-SHA256 do corpo bruto);
 *  - fluxo do pedido a partir dos eventos de webhook (liberação idempotente);
 *  - cliente HTTP: Idempotency-Key e repetição apenas em HTTP 500.
 *
 * Rodam sem rede: as chamadas ao `fetch` são simuladas.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const storm = require('../src/storm-wallet');

const SECRET = 'test-webhook-secret';
const API_KEY = 'test-key';

const sign = (raw, secret = SECRET) => crypto.createHmac('sha256', secret).update(raw).digest('hex');

/* ========================= Assinatura do webhook ========================= */

test('verifyWebhook aceita a assinatura correta do corpo bruto', () => {
  process.env.STORM_WALLET_WEBHOOK_SECRET = SECRET;
  const raw = Buffer.from(JSON.stringify({ event: 'payment.completed', data: { id: 'pay_1' } }));
  assert.equal(storm.verifyWebhook(raw, sign(raw)), true);
});

test('verifyWebhook rejeita quando um caractere do corpo muda', () => {
  process.env.STORM_WALLET_WEBHOOK_SECRET = SECRET;
  const raw = JSON.stringify({ event: 'payment.completed', data: { id: 'pay_1', amount: 100 } });
  const signature = sign(raw);
  const tampered = raw.replace('100', '999');
  assert.notEqual(tampered, raw);
  assert.equal(storm.verifyWebhook(tampered, signature), false);
});

test('verifyWebhook rejeita assinatura adulterada, ausente ou malformada', () => {
  process.env.STORM_WALLET_WEBHOOK_SECRET = SECRET;
  const raw = Buffer.from('{"event":"payment.completed"}');
  const good = sign(raw);
  const flipped = good.slice(0, -1) + (good.endsWith('a') ? 'b' : 'a');
  assert.equal(storm.verifyWebhook(raw, flipped), false);
  assert.equal(storm.verifyWebhook(raw, undefined), false);
  assert.equal(storm.verifyWebhook(raw, 'nao-e-hex'), false);
  assert.equal(storm.verifyWebhook(raw, good.slice(0, 32)), false, 'tamanho diferente é recusado antes da comparação');
});

test('verifyWebhook recusa quando o secret não está configurado', () => {
  const previous = process.env.STORM_WALLET_WEBHOOK_SECRET;
  delete process.env.STORM_WALLET_WEBHOOK_SECRET;
  const raw = Buffer.from('{}');
  assert.equal(storm.verifyWebhook(raw, sign(raw, 'outro-secret')), false);
  process.env.STORM_WALLET_WEBHOOK_SECRET = previous;
});

/* ============================= Fluxo do pedido ============================= */

test('aprovação consome somente o item reservado e não repete a baixa', () => {
  const stockItems = [{ id: 'a', status: 'reserved', reservedOrderId: 'o' }, { id: 'b', status: 'available' }];
  const product = { id: 'p', stockMode: 'finite', stockItems };
  const state = { transactions: [], customers: [], products: [], botInstances: [{ id: 'b', ownerDiscordId: 'owner', products: [product] }] };
  const order = { id: 'o', status: 'pending', botInstanceId: 'b', ownerDiscordId: 'owner', botProductId: 'p', stockItemId: 'a', stockItemIds: ['a'], amount: 10 };
  storm.applyStatus(state, order, 'approved');
  assert.deepEqual(stockItems.map(s => s.status), ['sold', 'available']);
  assert.equal(order.deliveryStatus, 'pending');
  storm.applyStatus(state, order, 'approved');
  assert.equal(product.sales, 1);
});

function makeState() {
  return {
    orders: [{
      id: 'ord_1', customerId: 'cus_1', productId: 'prd_1', productName: 'Curso Premium',
      amount: 100, status: 'pending', walletPaymentId: 'pay_1', paidAt: null, createdAt: new Date().toISOString()
    }],
    transactions: [{ orderId: 'ord_1', status: 'pending', history: [] }],
    customers: [{ id: 'cus_1', totalSpent: 0, orders: 0, lastPurchaseAt: null }],
    products: [{ id: 'prd_1', sales: 0, revenue: 0 }]
  };
}

test('payment.completed marca o pedido como pago e libera uma única vez', () => {
  const state = makeState();
  const payload = {
    event: 'payment.completed',
    data: { id: 'pay_1', externalId: 'ord_1', amount: 100, status: 'COMPLETO', completedAt: '2026-07-25T03:00:00.000Z' }
  };

  const first = storm.applyPaymentEvent(state, payload);
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(state.orders[0].status, 'approved');
  assert.equal(state.orders[0].paidAt, '2026-07-25T03:00:00.000Z');
  assert.equal(state.customers[0].totalSpent, 100);
  assert.equal(state.customers[0].orders, 1);
  assert.equal(state.products[0].sales, 1);

  // O mesmo aviso pode chegar mais de uma vez: o pedido não pode ser liberado duas vezes.
  const second = storm.applyPaymentEvent(state, payload);
  assert.equal(second.duplicate, true);
  assert.equal(state.customers[0].totalSpent, 100);
  assert.equal(state.customers[0].orders, 1);
  assert.equal(state.products[0].sales, 1);
});

test('payment.failed marca o pedido como não pago', () => {
  const state = makeState();
  const result = storm.applyPaymentEvent(state, {
    event: 'payment.failed',
    data: { id: 'pay_1', externalId: 'ord_1', status: 'FALHA', completedAt: null }
  });
  assert.equal(result.ok, true);
  assert.equal(state.orders[0].status, 'refused');
  assert.equal(state.orders[0].paidAt, null);
  assert.equal(state.customers[0].totalSpent, 0);
  assert.equal(state.products[0].sales, 0);
});

test('cobrança de outra conta é ignorada sem alterar o pedido', () => {
  const state = makeState();
  const result = storm.applyPaymentEvent(state, { event: 'payment.completed', data: { id: 'pay_de_outro_cliente' } });
  assert.deepEqual(result, { ok: true, ignored: true });
  assert.equal(state.orders[0].status, 'pending');
});

test('evento desconhecido não altera o pedido', () => {
  const state = makeState();
  const result = storm.applyPaymentEvent(state, { event: 'payment.refunded', data: { id: 'pay_1' } });
  assert.equal(result.ok, false);
  assert.equal(state.orders[0].status, 'pending');
});

/* ========================== Cliente HTTP (fetch) ========================== */

test('createPayment recusa CPF inválido ou ausente antes de chamar a Wallet', async () => {
  for (const payerDocument of [undefined, '11111111111', '12345678900']) {
    await assert.rejects(() => storm.createPayment({ amount: 10, payerName: 'Pagador Teste', payerDocument }),
      error => error.status === 400 && error.code === 'INVALID_PAYER');
  }
});

test('createPayment recusa valor inválido sem chamar a API', async () => {
  await assert.rejects(
    () => storm.createPayment({ amount: 0, payerName: 'Fulano de Tal', payerDocument: '39053344705', description: 'Teste' }),
    (error) => error.status === 400 && error.code === 'INVALID_AMOUNT'
  );
});

test('createPayment repete em HTTP 500 com a MESMA Idempotency-Key', async () => {
  process.env.STORM_WALLET_API_KEY = API_KEY;
  const originalFetch = globalThis.fetch;
  const calls = [];
  let attempt = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, headers: options.headers, body: options.body });
    attempt += 1;
    if (attempt === 1) return new Response(JSON.stringify({ success: false, error: 'Erro na Wallet' }), { status: 500 });
    return new Response(JSON.stringify({ success: true, data: { id: 'pay_abc', status: 'PENDENTE' } }), { status: 201 });
  };
  try {
    const payment = await storm.createPayment({
      amount: 10.5, payerName: 'Fulano de Tal', payerDocument: '39053344705',
      description: 'Teste', externalId: 'ord_9', idempotencyKey: 'ord_9'
    });
    assert.equal(payment.id, 'pay_abc');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].headers['Idempotency-Key'], 'ord_9');
    assert.equal(calls[1].headers['Idempotency-Key'], 'ord_9', 'a repetição usa a mesma chave');
    assert.equal(calls[0].headers['x-api-key'], API_KEY);
    assert.equal(JSON.parse(calls[0].body).amount, 10.5);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.STORM_WALLET_API_KEY;
  }
});

test('createPayment não repete em HTTP 409', async () => {
  process.env.STORM_WALLET_API_KEY = API_KEY;
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ success: false, error: 'Chave de idempotência já paga.' }), { status: 409 });
  };
  try {
    await assert.rejects(
      () => storm.createPayment({ amount: 5, payerName: 'Fulano de Tal', payerDocument: '39053344705', description: 'Teste', externalId: 'ord_2' }),
      (error) => error.status === 409
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.STORM_WALLET_API_KEY;
  }
});
