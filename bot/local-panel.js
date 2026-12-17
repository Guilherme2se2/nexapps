'use strict';

const crypto = require('crypto');
const { encryptSensitive } = require('../src/secret-box');
const { sendDiscordLog } = require('../src/discord-logs');
const discord = require('../src/discord');

function createLocalPanel({ instance, store, reply, callback, editOriginal, v2, container, text, row, button, token, canManage }) {
  const input = (id, label, value = '', max = 100, required = true) => row({
    type: 4, custom_id: id, label, style: 1, max_length: max, required,
    ...(value ? { value: String(value).slice(0, max) } : {})
  });
  const modal = (i, id, title, fields) => callback(i, token, 9, { custom_id: 'nexpay:local:' + id, title, components: fields });
  const show = (i, title, lines, controls = []) => reply(i, v2(container(text('# ' + title), text(lines || 'Nenhum registro.'), ...controls,
    row(button('nexpay:hub:home', 'Central', '🏠', 1)))));
  const money = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const orders = i => {
    const accountOwner = String(i.member?.user?.id || i.user?.id || '') === String(instance.ownerDiscordId);
    return (store.getState().orders || []).filter(o => o.botInstanceId === instance.id &&
      String(o.ownerDiscordId) === String(instance.ownerDiscordId) && !o.botPlan &&
      (accountOwner || String(o.discordSaleGuildId || '') === String(instance.settings?.guildId || '')));
  };
  const log = (action, detail) => {
    instance.activityLogs ||= [];
    instance.activityLogs.unshift({ id: crypto.randomBytes(8).toString('hex'), action, detail, at: new Date().toISOString() });
    instance.activityLogs = instance.activityLogs.slice(0, 500);
    store.save();
    void sendDiscordLog(token, instance, 'system', instance.settings?.logGuildId, action, [{ name: 'Detalhe', value: detail }]);
  };
  function channelSelectors(notice = '') {
    const s = instance.settings || {};
    const selectors = [
      ['tickets', 'Canal de logs de tickets', s.ticketLogChannelId],
      ['sales', 'Canal de logs de vendas', s.salesLogChannelId],
      ['system', 'Canal de logs do sistema', s.systemLogChannelId]
    ].map(([kind, label, current]) => row({
      type: 8, custom_id: 'nexpay:local:logchannel:' + kind, channel_types: [0, 5],
      placeholder: label, min_values: 1, max_values: 1,
      ...(current ? { default_values: [{ id: String(current), type: 'channel' }] } : {})
    }));
    return { embeds: [{ title: '⚙️ Canais de logs', color: 0x20d990,
      description: (notice ? notice + '\n\n' : '') + 'Escolha os canais abaixo. Os logs serão enviados por embed.' }], components: selectors };
  }
  async function handle(i, id) {
    const action = id.split(':')[2];
    const instanceOwner = String(i.member?.user?.id || i.user?.id || '') === String(instance.ownerDiscordId);
    const delegated = canManage?.(i) && ['stock', 'orders', 'payments', 'logs', 'logconfig', 'logchannel', 'logsave', 'coupons', 'couponnew', 'couponsave', 'coupontoggle'].includes(action);
    if (!instanceOwner && !delegated)
      return callback(i, token, 4, { content: 'Acesso exclusivo do proprietário.', flags: 64 });
    const target = id.split(':')[3];
    const fields = Object.fromEntries((i.data?.components || []).flatMap(r => r.components || []).map(c => [c.custom_id, String(c.value || '').trim()]));
    const pix = (store.getState().customerPixKeys || []).find(p => String(p.ownerDiscordId) === String(instance.ownerDiscordId));
    if (action === 'logconfig') {
      if (!i.guild_id) return show(i, 'Canais de logs', 'Abra /painel no servidor para configurar os canais.');
      return callback(i, token, 4, { ...channelSelectors(), flags: 64 });
    }
    if (action === 'logchannel') {
      const keys = { tickets: 'ticketLogChannelId', sales: 'salesLogChannelId', system: 'systemLogChannelId' };
      const channelId = String(i.data?.values?.[0] || '');
      if (!i.guild_id || !keys[target] || !/^\d{17,20}$/.test(channelId))
        return callback(i, token, 4, { content: 'Seleção de canal inválida.', flags: 64 });
      await callback(i, token, 6);
      try {
        const channel = await discord.apiRequest(token, 'GET', '/channels/' + channelId);
        if (String(channel.guild_id) !== String(i.guild_id) || ![0, 5].includes(channel.type))
          return editOriginal(i, token, channelSelectors('Escolha um canal de texto deste servidor.'));
        instance.settings ||= {};
        if (instance.settings.logGuildId && String(instance.settings.logGuildId) !== String(i.guild_id)) {
          delete instance.settings.ticketLogChannelId; delete instance.settings.salesLogChannelId; delete instance.settings.systemLogChannelId;
        }
        Object.assign(instance.settings, { logGuildId: String(i.guild_id),
          ...(target === 'sales' ? { logConfiguredAt: new Date().toISOString() } : {}),
          [keys[target]]: channelId });
        log('Canal de logs atualizado', target + ' · ' + channelId);
        return editOriginal(i, token, channelSelectors('✅ Canal salvo.'));
      } catch {
        return editOriginal(i, token, channelSelectors('Não consegui acessar esse canal. Confira as permissões do bot.'));
      }
    }
    if (action === 'logsave') {
      if (!i.guild_id || [fields.tickets, fields.sales, fields.system].some(id => id && !/^\d{17,20}$/.test(id)))
        return show(i, 'Canais de logs', 'Informe IDs válidos de canais do servidor.', [row(button('nexpay:local:logconfig', 'Configurar canais', '⚙️'))]);
      await callback(i, token, 5, { flags: 64 });
      try {
        const channels = await Promise.all([fields.tickets, fields.sales, fields.system].filter(Boolean)
          .map(id => discord.apiRequest(token, 'GET', '/channels/' + id)));
        if (channels.some(c => String(c.guild_id) !== String(i.guild_id) || ![0, 5].includes(c.type)))
          return editOriginal(i, token, { content: 'Informe canais de texto do servidor atual.' });
      } catch {
        return editOriginal(i, token, { content: 'Não consegui acessar um dos canais. Confira os IDs e as permissões do bot.' });
      }
      instance.settings ||= {};
      Object.assign(instance.settings, { logGuildId: String(i.guild_id), ticketLogChannelId: fields.tickets || '',
        salesLogChannelId: fields.sales || '', systemLogChannelId: fields.system || '', logConfiguredAt: new Date().toISOString() });
      log('Canais de logs configurados', 'Tickets, vendas e sistema');
      return editOriginal(i, token, { content: 'Canais de logs salvos. Permita ao bot enviar mensagens e links incorporados nesses canais.' });
    }
    if (action === 'pix') {
      if (pix) return show(i, 'Chave Pix', 'Chave cadastrada: ' + pix.masked + '. A chave não pode ser alterada.');
      return modal(i, 'pixsave', 'Cadastrar chave Pix', [input('type', 'Tipo: cpf, cnpj, email, phone ou random', '', 10), input('key', 'Chave Pix (não poderá ser alterada)', '', 200)]);
    }
    if (action === 'pixsave') {
      if (pix) return show(i, 'Chave Pix', 'A chave já está cadastrada.');
      if (!['cpf', 'cnpj', 'email', 'phone', 'random'].includes(fields.type) || !fields.key || fields.key.length < 5)
        return show(i, 'Chave Pix', 'Tipo ou chave inválidos. Abra o cadastro novamente.', [row(button('nexpay:local:pix', 'Cadastrar Pix', '💳'))]);
      const key = fields.key;
      store.getState().customerPixKeys ||= [];
      store.getState().customerPixKeys.push({ ownerDiscordId: String(instance.ownerDiscordId), type: fields.type,
        masked: key.length > 4 ? '••••' + key.slice(-4) : '••••', keyEncrypted: encryptSensitive(key), createdAt: new Date().toISOString() });
      log('Chave Pix cadastrada', 'Chave protegida');
      return show(i, 'Chave Pix', 'Chave cadastrada com sucesso.');
    }
    if (action === 'stock') return show(i, 'Estoque', 'Selecione um produto para importar itens de estoque.', [row(button('nexpay:pm:list:0', 'Gerenciar produtos', '📦', 1))]);
    if (action === 'orders' || action === 'payments') {
      const list = orders(i).slice(0, 12);
      return show(i, action === 'orders' ? 'Pedidos' : 'Pagamentos', list.map(o => '**' + o.id + '** · ' + (o.productName || 'Produto') + ' · ' + money(o.amount) + ' · ' + o.status).join('\n') || 'Nenhum pedido registrado.',
        action === 'payments' ? [row(button('nexpay:local:pix', 'Chave Pix', '💳'))] : []);
    }
    if (action === 'customers') {
      const grouped = new Map();
      for (const o of orders(i).filter(o => o.status === 'approved')) {
        const key = o.customerDiscordId || o.customerId || o.id;
        const entry = grouped.get(key) || { count: 0, total: 0 };
        entry.count++; entry.total += Number(o.amount || 0); grouped.set(key, entry);
      }
      return show(i, 'Clientes', [...grouped].slice(0, 15).map(([key, v]) => key + ' · ' + v.count + ' compra(s) · ' + money(v.total)).join('\n'));
    }
    if (action === 'reports') {
      const all = orders(i), paid = all.filter(o => o.status === 'approved');
      return show(i, 'Estatísticas', 'Faturamento aprovado: **' + money(paid.reduce((n, o) => n + Number(o.amount || 0), 0)) + '**\nVendas: **' + paid.length + '**\nPendentes: **' + all.filter(o => o.status === 'pending').length + '**');
    }
    if (action === 'logs') {
      const s = instance.settings || {};
      const channel = id => id ? '<#' + id + '>' : 'Não configurado';
      return show(i, 'Logs', '🎫 Tickets: ' + channel(s.ticketLogChannelId) + '\n🛒 Vendas: ' + channel(s.salesLogChannelId) +
        '\n⚙️ Sistema: ' + channel(s.systemLogChannelId), [row(button('nexpay:local:logconfig', 'Configurar canais', '⚙️', 1))]);
    }
    if (action === 'subscription') return show(i, 'Assinatura', 'Plano: **' + (instance.planName || 'Não informado') + '**\nStatus: **' + (instance.subscriptionStatus || 'Não informado') + '**\nVencimento: ' + (instance.expiresAt || 'Não informado'));
    if (action === 'coupons') {
      const list = (instance.coupons || []).slice(0, 20);
      const controls = [row(button('nexpay:local:couponnew', 'Criar cupom', '➕', 3))];
      if (list.length) controls.push(row({ type: 3, custom_id: 'nexpay:local:coupontoggle', placeholder: 'Ativar ou pausar cupom', options: list.map(c => ({ label: (c.code + ' · ' + (c.active ? 'Ativo' : 'Pausado')).slice(0, 100), value: c.id })) }));
      return show(i, 'Cupons', list.map(c => c.code + ' · ' + (c.type === 'percent' ? c.value + '%' : money(c.value)) + ' · ' + (c.active ? 'Ativo' : 'Pausado')).join('\n'), controls);
    }
    if (action === 'couponnew') return modal(i, 'couponsave', 'Criar cupom', [input('code', 'Código do cupom', '', 32), input('type', 'Tipo: percent ou fixed', '', 7), input('value', 'Valor do desconto', '', 20)]);
    if (action === 'couponsave') {
      const code = fields.code?.toUpperCase(), value = Number(fields.value?.replace(',', '.'));
      instance.coupons ||= [];
      if (!/^[A-Z0-9_-]{3,32}$/.test(code || '') || !['percent', 'fixed'].includes(fields.type) || !Number.isFinite(value) || value <= 0 || (fields.type === 'percent' && value > 100) || instance.coupons.some(c => c.code === code))
        return show(i, 'Cupons', 'Dados inválidos ou código já existente.', [row(button('nexpay:local:couponnew', 'Tentar novamente', '✏️'))]);
      instance.coupons.unshift({ id: 'bcpu_' + crypto.randomBytes(8).toString('hex'), code, type: fields.type, value, active: true, used: 0, redemptions: [], productIds: [], createdAt: new Date().toISOString() });
      log('Cupom criado', code); return handle(i, 'nexpay:local:coupons');
    }
    if (action === 'coupontoggle') {
      const coupon = (instance.coupons || []).find(c => c.id === i.data?.values?.[0]);
      if (!coupon) return show(i, 'Cupons', 'Cupom não encontrado.');
      coupon.active = !coupon.active; log('Cupom atualizado', coupon.code);
      return handle(i, 'nexpay:local:coupons');
    }
    return show(i, 'Central', 'Área não encontrada.');
  }
  return { handle };
}
module.exports = { createLocalPanel };
