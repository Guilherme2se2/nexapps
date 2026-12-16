'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSalesInstance } = require('../bot/sales-instance');

test('carrinho privado, Pix e vínculo da venda', async () => {
  const previous = global.fetch;
  const calls = [], apiCalls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => ({}) };
  };
  try {
    const buyer = '111111111111111111', guild = '222222222222222222';
    const owner = '333333333333333333', app = '444444444444444444', channel = '555555555555555555';
    const instance = { id: 'bot', ownerDiscordId: owner, settings: { guildId: guild },
      products: [{ id: 'p', name: 'Produto', price: 10, active: true }, { id: 'p2', name: 'Outro', price: 20, active: true }] };
    const state = { customerPixKeys: [{ ownerDiscordId: owner, keyEncrypted: 'encrypted' }], orders: [] };
    let handlers, checkout, rejectWithoutPayer = true;
    let channelCount = 0;
    const secondChannel = '777777777777777777';
    const discord = {
      createBot(h) { handlers = h; return h; },
      async apiRequest(token, method, route, body, files) {
        apiCalls.push({ method, route, body, files });
        if (method === 'GET' && route === '/channels/999999999999999999') return { id: '999999999999999999', guild_id: guild, type: 0 };
        if (method === 'POST' && route === '/channels/999999999999999999/messages') return { id: '999999999999999998' };
        if (route === '/guilds/' + guild + '/channels' && method === 'POST') return { id: ++channelCount === 1 ? channel : secondChannel };
        if (route === '/channels/' + channel + '/messages') return { id: '666666666666666666' };
        if (route === '/channels/' + secondChannel + '/messages') return { id: '888888888888888888' };
        return {};
      }
    };
    createSalesInstance({ instance, token: 'test', discord, store: { getState: () => state, save() {} },
      createCheckout: async (buyerInfo, body, context) => {
        checkout = { buyerInfo, body, context };
        if (rejectWithoutPayer) return { status: 400, result: { error: 'Erro de validação' } };
        return { status: 201, result: { orderId: 'order', productName: 'Produto', amount: 10, pixCopyPaste: 'PIX', qrCodeBase64: 'data:image/png;base64,iVBORw0KGgo=' } };
      } });
    const run = async interaction => {
      handlers.onInteraction({ id: 'i', token: 't', application_id: app, guild_id: guild, user: { id: buyer }, ...interaction });
      await new Promise(resolve => setTimeout(resolve, 25));
    };
    await run({ guild_id: '999999999999999999', type: 3, data: { custom_id: 'nexpay:ps:buy:p' } });
    assert.equal(apiCalls.length, 0, 'outros servidores não executam ações');
    assert.ok(calls.some(c => typeof c.options.body === 'string' && c.options.body.includes('somente no servidor')));
    await run({ type: 3, data: { custom_id: 'nexpay:ps:buy:p' } });
    assert.equal(apiCalls[0].body.permission_overwrites[0].id, guild);
    assert.ok(apiCalls[0].body.permission_overwrites[0].deny);
    assert.ok(apiCalls[0].body.permission_overwrites.some(p => p.id === buyer));
    const firstClick = calls.length;
    await run({ type: 3, channel_id: undefined, message: { id: '666666666666666666' },
      data: { custom_id: 'nexpay:ps:pay:p:1' } });
    assert.ok(calls.slice(firstClick).some(c => typeof c.options.body === 'string' && JSON.parse(c.options.body).type === 9),
      'primeiro clique identifica o carrinho pela mensagem');
    await run({ type: 3, channel_id: channel, user: { id: buyer, username: 'comprador' }, data: { custom_id: 'nexpay:ps:pay:p:1' } });
    assert.ok(calls.some(c => typeof c.options.body === 'string' && c.options.body.includes('payerDocument')));
    const form = { type: 5, channel_id: channel, user: { id: buyer, username: 'comprador' }, data: { custom_id: 'nexpay:ps:payform:p:1', components: [
      { components: [{ custom_id: 'payerName', value: 'Fulano de Tal' }] },
      { components: [{ custom_id: 'payerDocument', value: '39053344705' }] }
    ] } };
    await run(form);
    assert.ok(calls.some(c => typeof c.options.body === 'string' && c.options.body.includes('StorM recusou a cobrança')));
    checkout = null;
    await run({ ...form, channel_id: undefined, channel: { id: channel } });
    assert.equal(checkout?.buyerInfo.id, buyer, 'modal com channel.id mantém o vínculo do carrinho');
    rejectWithoutPayer = false;
    await run(form);
    assert.equal(checkout.buyerInfo.id, buyer);
    assert.equal(checkout.buyerInfo.name, 'comprador');
    assert.equal(checkout.buyerInfo.payer.document, '39053344705');
    assert.equal(checkout.body.document, undefined);
    assert.equal(checkout.body.email, undefined);
    assert.equal(checkout.context.channelId, channel);
    assert.ok(apiCalls.some(c => c.method === 'DELETE' && c.route.endsWith('/666666666666666666')));
    assert.ok(apiCalls.some(c => c.body?.embeds?.[0]?.title.includes('Pix')));
    const pix = apiCalls.find(c => c.body?.embeds?.[0]?.image?.url === 'attachment://pix-qrcode.png');
    assert.equal(pix?.files?.[0]?.filename, 'pix-qrcode.png');
    assert.ok(pix.body.components[0].components.some(c => c.custom_id === 'nexpay:ps:copy:order'));
    checkout = null;
    const before = calls.length;
    await run({ type: 3, channel_id: channel, user: { id: owner }, data: { custom_id: 'nexpay:ps:copy:order' } });
    assert.ok(calls.slice(before).some(c => typeof c.options.body === 'string' && c.options.body.includes('Pedido não encontrado')));
    state.orders.push({ id: 'order', botInstanceId: instance.id, customerDiscordId: buyer, walletPaymentId: 'payment' });
    const previousKey = process.env.STORM_WALLET_API_KEY;
    process.env.STORM_WALLET_API_KEY = 'test';
    const mockFetch = global.fetch;
    global.fetch = async (url, options) => String(url).includes('/api/v1/payments/payment')
      ? new Response(JSON.stringify({ success: true, data: { status: 'PENDENTE', pixCode: '00020112345678901234567890' } }))
      : mockFetch(url, options);
    try {
      await run({ type: 3, channel_id: channel, user: { id: buyer }, data: { custom_id: 'nexpay:ps:copy:order' } });
      assert.ok(calls.some(c => typeof c.options.body === 'string' && c.options.body.includes('00020112345678901234567890')));
    } finally {
      global.fetch = mockFetch;
      if (previousKey === undefined) delete process.env.STORM_WALLET_API_KEY; else process.env.STORM_WALLET_API_KEY = previousKey;
    }
    checkout = null;
    await run({ ...form, channel_id: '999999999999999999' });
    assert.equal(checkout, null, 'outro canal não acessa o carrinho');
    checkout = null;
    await run({ type: 5, channel_id: channel, user: { id: owner }, data: { custom_id: 'nexpay:ps:payform:p:1', components: [] } });
    assert.equal(checkout, null);
    await run({ type: 3, data: { custom_id: 'nexpay:ps:buy:p2' } });
    const channelNames = apiCalls.filter(c => c.method === 'POST' && c.route === '/guilds/' + guild + '/channels').map(c => c.body.name);
    assert.deepEqual(channelNames, ['carrinho-000001', 'carrinho-000002']);
    const cancel = { type: 3, channel_id: secondChannel, data: { custom_id: 'nexpay:ps:cancel:p2' } };
    await run({ ...cancel, user: { id: owner } });
    assert.ok(instance.salesCarts['channel:' + secondChannel]);
    await run(cancel);
    assert.equal(instance.salesCarts['channel:' + secondChannel], undefined);
    assert.ok(apiCalls.some(c => c.method === 'DELETE' && c.route === '/channels/' + secondChannel));
    const centralStart = calls.length;
    await run({ type: 2, user: { id: owner }, data: { name: 'painel' } });
    const centralCalls = calls.slice(centralStart);
    assert.equal(JSON.parse(centralCalls[0].options.body).type, 5, 'confirma a interação antes do upload');
    assert.equal(centralCalls[1].options.method, 'PATCH');
    assert.ok(centralCalls[1].options.body instanceof FormData);
    const ticketStart = calls.length;
    await run({ type: 3, user: { id: owner }, data: { custom_id: 'nexpay:hub:createticket' } });
    assert.ok(calls.slice(ticketStart).some(c => typeof c.options.body === 'string' && JSON.parse(c.options.body).type === 9));
    await run({ type: 5, user: { id: owner }, data: { custom_id: 'nexpay:tp:save:new', components: [
      { components: [{ custom_id: 'title', value: 'Suporte' }, { custom_id: 'description', value: 'Abra um atendimento.' }] }
    ] } });
    const ticketPanel = instance.ticketPanels[0];
    await run({ type: 5, user: { id: owner }, data: { custom_id: 'nexpay:tt:save', components: [
      { components: [{ custom_id: 'title', value: 'Suporte técnico' }] }, { components: [{ custom_id: 'description', value: 'Ajuda técnica' }] }
    ] } });
    const ticketType = instance.ticketTypes[0];
    await run({ type: 3, user: { id: owner }, data: { custom_id: 'nexpay:tt:attachpanel:' + ticketType.id, values: [ticketPanel.id] } });
    assert.deepEqual(ticketPanel.ticketTypeIds, [ticketType.id]);
    await run({ type: 3, user: { id: owner }, data: { custom_id: 'nexpay:tp:channel:' + ticketPanel.id, values: ['999999999999999999'] } });
    assert.equal(ticketPanel.guildId, guild);
    assert.equal(ticketPanel.messageId, '999999999999999998');
    assert.ok(apiCalls.some(c => c.method === 'POST' && c.body?.components?.[0]?.components?.[0]?.custom_id === 'nexpay:tt:select:' + ticketPanel.id));
    await run({ type: 3, user: { id: owner }, data: { custom_id: 'nexpay:tt:channel:' + ticketType.id, values: ['999999999999999999'] } });
    assert.equal(ticketType.guildId, guild);
    await run({ type: 3, channel_id: '999999999999999999', data: { custom_id: 'nexpay:tt:select:' + ticketPanel.id, values: [ticketType.id] } });
    assert.equal(state.tickets[0].category, 'Suporte técnico');
    await run({ type: 3, channel_id: '999999999999999999', user: { id: '888888888888888887' }, data: { custom_id: 'nexpay:tt:open:' + ticketType.id } });
    assert.equal(state.tickets[1].category, 'Suporte técnico');
    await run({ type: 5, user: { id: owner }, data: { custom_id: 'nexpay:hub:ticketsettings', components: [
      { components: [{ custom_id: 'logChannel', value: '999999999999999999' }] },
      { components: [{ custom_id: 'feedback', value: 'sim' }] },
      { components: [{ custom_id: 'feedbackMessage', value: 'Avalie nosso atendimento.' }] }
    ] } });
    assert.equal(instance.settings.ticketLogChannelId, '999999999999999999');
    assert.equal(instance.settings.ticketFeedbackMessage, 'Avalie nosso atendimento.');
    const ticket = state.tickets.find(t => t.userId === buyer);
    await run({ type: 3, channel_id: ticket.channelId, data: { custom_id: 'nexpay:close-ticket:' + ticket.id } });
    assert.equal(ticket.status, 'closing');
    assert.ok(Date.parse(ticket.closeAt) > Date.now());
  } finally { global.fetch = previous; }
});
