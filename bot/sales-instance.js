'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { botProductInput, resolveCoupon, syncOrderStatus, isValidCpf } = require('../src/api');
const salesPanels = require('../src/discord-sales-panels');
const { ticketPayload } = require('../src/bot-workspace');
const { createPanelCommands } = require('./panel-commands');
const customEmoji = require('../src/discord-emoji');
const stormWallet = require('../src/storm-wallet');
const { sendDiscordLog } = require('../src/discord-logs');
const { discordFetch } = require('../src/discord-http');
const DISCORD_API = 'https://discord.com/api/v10';
const FLAGS_COMPONENTS_V2 = 1 << 15;
const FLAGS_EPHEMERAL = 1 << 6;
const PERMISSION_VIEW_CHANNEL = 1n << 10n;
const PERMISSION_SEND_MESSAGES = 1n << 11n;
const PERMISSION_READ_HISTORY = 1n << 16n;
const PERMISSION_MANAGE_CHANNELS = 1n << 4n;
const CUSTOMER_CHANNEL_PERMS = String(PERMISSION_VIEW_CHANNEL | PERMISSION_SEND_MESSAGES | PERMISSION_READ_HISTORY);

function pixQrAttachment(value) {
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(value || ''));
  if (!match || match[1].length > 7_000_000) return null;
  const data = Buffer.from(match[1], 'base64');
  if (!data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return null;
  return { filename: 'pix-qrcode.png', contentType: 'image/png', data };
}

const money = (value) => Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const txt = (value, max = 1500) => String(value || '').trim().slice(0, max);
const row = (...components) => ({ type: 1, components });
const text = (content) => ({ type: 10, content });
const separator = () => ({ type: 14, divider: true, spacing: 1 });
const container = (...components) => ({ type: 17, accent_color: 0x20d990, components });
const button = (customId, label, emoji, style = 2) => ({ type: 2, custom_id: customId, label, emoji: { name: emoji }, style });
const linkButton = (url, label, emoji) => ({ type: 2, style: 5, url, label, emoji: { name: emoji } });

async function discordRequest(token, method, route, body) {
  const response = await discordFetch(`${DISCORD_API}${route}`, {
    method,
    headers: { Authorization: `Bot ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(route.includes('/commands') ? body : customEmoji.serialize(token, body)) : undefined,
    signal: AbortSignal.timeout(12000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`Discord HTTP ${response.status}: ${payload.message || 'Erro'} ${JSON.stringify(payload.errors || {}).slice(0, 1500)}`);
    error.code = payload.code; error.status = response.status; throw error;
  }
  return payload;
}

async function interactionCallback(interaction, token, type, data) {
  if (interaction.acknowledged || interaction.acknowledging) {
    const error = new Error('Interação já respondida.'); error.code = 40060; throw error;
  }
  const payload = { type };
  if (data) payload.data = Array.isArray(data.components) && (type === 4 || type === 7) ? { ...data, allowed_mentions: data.allowed_mentions || { parse: [] } } : data;
  interaction.acknowledging = true;
  try {
    const result = await discordRequest(token, 'POST', `/interactions/${interaction.id}/${interaction.token}/callback`, payload);
    interaction.acknowledged = true;
    return result;
  } finally { interaction.acknowledging = false; }
}

async function editOriginal(interaction, token, data) {
  return discordRequest(token, 'PATCH', `/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`, data);
}

function v2(...components) {
  return { flags: FLAGS_COMPONENTS_V2, components };
}

function activeProducts(instance) {
  return (instance.products || []).filter((product) => product.active !== false && Number(product.price) > 0).slice(0, 25);
}

function storefront(instance) {
  const products = activeProducts(instance);
  const shopName = txt(instance.settings?.displayName || instance.planName || 'Loja', 80);
  if (!products.length) {
    return v2(container(
      text(`# 🛍️ ${shopName}`), separator(),
      text('📦 Esta loja ainda não tem produtos ativos. O responsável pode cadastrar e publicar produtos no painel da Nex Pay.'),
      row(linkButton(`${String(process.env.APP_URL || 'https://nexapps.discloud.app').replace(/\/$/, '')}/bot-dashboard?id=${encodeURIComponent(instance.id)}`, '⚙️ Abrir painel', '⚙️'))
    ));
  }
  const select = {
    type: 3,
    custom_id: `nexpay:product:${instance.id}`,
    placeholder: '🛒 Escolha um produto para ver detalhes',
    options: products.map((product) => ({
      label: txt(product.name, 100) || 'Produto',
      value: String(product.id).slice(0, 100),
      description: txt(`${money(product.price)} · ${(product.description || 'Disponível para compra').replace(/\s+/g, ' ')}`, 100),
      emoji: { name: '📦' }
    }))
  };
  return v2(container(
    text(`# 🛍️ ${shopName}`),
    text('✨ Selecione um produto abaixo para consultar os detalhes e continuar pelo checkout seguro da loja.'),
    separator(),
    text(`📦 **${products.length} produto${products.length === 1 ? '' : 's'} disponível${products.length === 1 ? '' : 'is'}** · 💳 pagamento via Pix no site`),
    row(select),
    row(button(`nexpay:help:${instance.id}`, '🎫 Abrir atendimento', '🎫', 2))
  ));
}

function selectedProductResponse(instance, product) {
  const url = new URL('/checkout', String(process.env.APP_URL || 'https://nexapps.discloud.app'));
  url.searchParams.set('bot', instance.id);
  url.searchParams.set('product', product.id);
  return v2(container(
    text(`# 📦 ${txt(product.name, 150)}`),
    text(`💵 **${money(product.price)}**\n\n📝 ${txt(product.description || 'Produto disponível na loja.', 900)}\n\n🔒 O pagamento é processado pelo checkout da Nex Pay. Após a confirmação, a entrega configurada para este produto é iniciada automaticamente.`),
    separator(),
    row(linkButton(url.toString(), '💳 Comprar via Pix', '💳'))
  ));
}

function helpMessage(instance) {
  return v2(container(
    text(`# 🤖 ${txt(instance.settings?.displayName || instance.planName || 'Bot de vendas', 80)}`),
    text('🎫 **/ticket** · atendimento privado\n🧾 **/compras** · suas compras nesta loja\n🔎 **/pedido** · consultar pedido\n🏆 **/ranking** · clientes por volume de compras\n⚙️ **/painel** · central de gerenciamento do proprietário'),
    separator(),
    text('🔐 Use /painel para gerenciar esta loja diretamente no Discord.')
  ));
}

function centralMessage(instance) {
  const hub = (id, label, emoji, style = 2) => button('nexpay:hub:' + id, label, emoji, style);
  return {
    embeds: [{ color: 0x20d990, title: '🛍️ Central de controle · Nex Pay',
      description: `**${txt(instance.settings?.displayName || instance.planName || 'Minha loja', 80)}**\nGerencie a loja, os atendimentos e as configurações pelo Discord.`,
      image: { url: 'attachment://nex-pay-central.png' }, footer: { text: 'Nex Pay • Central da loja' } }],
    components: [
      row(hub('setproduto', 'Produtos', '🛒', 3), hub('criarpainel', 'Criar painel', '🛍️', 1), hub('setpainel', 'Editar painéis', '🎛️', 1), hub('vendas', 'Vendas', '📊')),
      row(hub('tickets', 'Tickets', '🎫', 1), hub('createticket', 'Criar ticket', '➕', 3), hub('estoque', 'Estoque', '📦'), hub('pedidos', 'Pedidos', '🧾')),
      row(hub('pagamentos', 'Pagamentos', '💳'), hub('cupom', 'Cupons', '🏷️'), hub('personalizar', 'Personalização', '🎨'), hub('logs', 'Logs', '📜')),
      row(button('nexpay:local:pix', 'Chave Pix', '🔐'), button('nexpay:local:customers', 'Clientes', '👥'),
        button('nexpay:local:reports', 'Estatísticas', '📈'), button('nexpay:local:subscription', 'Assinatura', '💳')),
      row(button('nexpay:hub:voiceoff', 'Desconectar voz', '🔇'), button('nexpay:hub:health', 'Diagnóstico', '🩺'))
    ]
  };
}

function centralFallback(instance) {
  const data = centralMessage(instance);
  delete data.embeds[0].image;
  return data;
}

async function openCentral(interaction, token, instance) {
  await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
  const data = { ...centralMessage(instance),
    allowed_mentions: { parse: [] }, attachments: [{ id: 0, filename: 'nex-pay-central.png' }] };
  try {
    const form = new FormData();
    form.append('payload_json', JSON.stringify(customEmoji.serialize(token, data)));
    form.append('files[0]', new Blob([fs.readFileSync(path.join(__dirname, 'assets', 'nex-pay-central.png'))], { type: 'image/png' }), 'nex-pay-central.png');
    const response = await fetch(`${DISCORD_API}/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`, {
      method: 'PATCH', body: form, signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error(`Discord HTTP ${response.status}`);
  } catch (error) {
    console.warn(`[central:${instance.id}] Imagem indisponível: ${error.message}`);
    await editOriginal(interaction, token, centralFallback(instance));
  }
}


function userOrders(instance, userId, store) {
  return (store.getState().orders || []).filter((order) =>
    order.botInstanceId === instance.id && order.ownerDiscordId === instance.ownerDiscordId && !order.botPlan && String(order.customerDiscordId || '') === String(userId)
  ).sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0));
}

function userIdOf(interaction) {
  return String(interaction.member?.user?.id || interaction.user?.id || '');
}

function memberHasRole(interaction, roleId) {
  return Boolean(roleId && (interaction.member?.roles || []).includes(String(roleId)));
}

function canManageTicket(interaction, ticket, instance) {
  if (userIdOf(interaction) === ticket.userId) return true;
  const permissions = BigInt(interaction.member?.permissions || '0');
  return memberHasRole(interaction, instance.settings?.supportRoleId) || (permissions & PERMISSION_MANAGE_CHANNELS) === PERMISSION_MANAGE_CHANNELS;
}
function isTicketStaff(interaction, instance) {
  const permissions = BigInt(interaction.member?.permissions || '0');
  return memberHasRole(interaction, instance.settings?.supportRoleId) || (permissions & PERMISSION_MANAGE_CHANNELS) === PERMISSION_MANAGE_CHANNELS;
}

function safeChannelName(user) {
  const value = String(user?.global_name || user?.username || 'cliente')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `ticket-${value || 'cliente'}`;
}

function ticketMessage(instance, ticket, closed = false) {
  const supportRole = String(instance.settings?.supportRoleId || '');
  const priority = ({ low: '🟢 Baixa', normal: '🔵 Normal', high: '🟠 Alta', urgent: '🔴 Urgente' })[ticket.priority || 'normal'];
  const support = /^\d{17,20}$/.test(supportRole) ? `Equipe: <@&${supportRole}>` : 'A equipe de suporte poderá responder neste canal.';
  const components = [
    text(`# ${closed ? '🔒 Atendimento encerrado' : '🎫 Atendimento aberto'}`),
    text(closed
      ? `✅ Atendimento de <@${ticket.userId}> encerrado.\n📂 Categoria: **${txt(ticket.category || 'Geral', 60)}** · ⚡ Prioridade: **${priority}**\n${ticket.assignedUserId ? `👤 Responsável: <@${ticket.assignedUserId}>` : '👥 Sem responsável atribuído'}\n🧾 Transcript ${ticket.transcriptSha256 ? `salvo · SHA-256 \`${ticket.transcriptSha256}\`` : 'indisponível'}`
      : `👋 Olá <@${ticket.userId}>! Conte para a equipe como podemos ajudar.\n\n📌 Informe o produto ou pedido relacionado.\n📂 Categoria: **${txt(ticket.category || 'Geral', 60)}** · ⚡ Prioridade: **${priority}**\n${ticket.assignedUserId ? `👤 Responsável: <@${ticket.assignedUserId}>` : '👥 A equipe pode assumir este ticket.'}\n🔔 ${support}${(ticket.additionalUserIds || []).length ? `\n👥 Participantes: ${(ticket.additionalUserIds || []).map((id) => `<@${id}>`).join(' ')}` : ''}`),
    separator(),
    text(`🧾 Protocolo: ${ticket.id} · 🛍️ ${txt(instance.settings?.displayName || instance.planName || 'Nex Pay', 80)}`)
  ];
  if (closed) {
    components.push(row(button(`nexpay:reopen-ticket:${ticket.id}`, '🔓 Reabrir ticket', '🔓', 3)));
    if (instance.settings?.ticketFeedbackEnabled !== false) {
      components.push(text(txt(instance.settings?.ticketFeedbackMessage || '⭐ Como foi seu atendimento? Escolha uma nota abaixo.', 500)));
      components.push(row(...[1, 2, 3, 4, 5].map((rating) => button(`nexpay:rate-ticket:${ticket.id}:${rating}`, `${rating} ⭐`, '⭐'))));
    }
  } else {
    components.push(row(button(`nexpay:assume-ticket:${ticket.id}`, '👤 Assumir', '👤'), button(`nexpay:close-ticket:${ticket.id}`, '🔒 Fechar', '🔒', 4)));
    components.push(row({ type: 5, custom_id: `nexpay:assign-ticket:${ticket.id}`, placeholder: '👥 Atribuir atendente', min_values: 1, max_values: 1 }));
    components.push(row({ type: 5, custom_id: `nexpay:add-ticket-user:${ticket.id}`, placeholder: '➕ Adicionar participante', min_values: 1, max_values: 1 }));
    components.push(row({ type: 5, custom_id: `nexpay:remove-ticket-user:${ticket.id}`, placeholder: '➖ Remover participante', min_values: 1, max_values: 1 }));
    components.push(row({ type: 3, custom_id: `nexpay:priority-ticket:${ticket.id}`, placeholder: '⚡ Definir prioridade', options: [
      { label: '🟢 Baixa', value: 'low', emoji: { name: '🟢' } }, { label: '🔵 Normal', value: 'normal', emoji: { name: '🔵' } },
      { label: '🟠 Alta', value: 'high', emoji: { name: '🟠' } }, { label: '🔴 Urgente', value: 'urgent', emoji: { name: '🔴' } }
    ] }));
  }
  return { flags: FLAGS_COMPONENTS_V2, components: [container(...components)] };
}

function ticketClosedDm(instance, ticket) {
  const emoji = (name, id) => `<:nex_${name}:${id}>`;
  const priority = ({ low: 'Baixa', normal: 'Normal', high: 'Alta', urgent: 'Urgente' })[ticket.priority || 'normal'];
  const components = [
    text(`# ${emoji('lock_keyhole', '1582712625412706367')} Atendimento encerrado`),
    text(`${emoji('circle_check', '1582712633218572368')} Atendimento de **${txt(ticket.username || 'Cliente', 80)}** encerrado.\n${emoji('folder_open', '1582712646229041152')} Categoria: **${txt(ticket.category || 'Geral', 60)}** · ${emoji('zap', '1582712649135816734')} Prioridade: **${priority}**\n${emoji('user_round', '1582712644845047828')} ${ticket.assignedUserId ? `Responsável: <@${ticket.assignedUserId}>` : 'Sem responsável atribuído'}\n${emoji('receipt_text', '1582712641040810034')} Transcript ${ticket.transcriptSha256 ? `salvo · SHA-256 \`${ticket.transcriptSha256}\`` : 'indisponível'}`),
    separator(),
    text(`${emoji('receipt_text', '1582712641040810034')} Protocolo: ${ticket.id} · ${emoji('shopping_bag', '1582712631800766466')} ${txt(instance.settings?.displayName || instance.planName || 'Nex Pay', 80)}`)
  ];
  if (instance.settings?.ticketFeedbackEnabled !== false) {
    components.push(text(`${emoji('star', '1582712655305515098')} ${txt(instance.settings?.ticketFeedbackMessage || 'Como foi seu atendimento? Escolha uma nota abaixo.', 500)}`));
    components.push(row(...[1, 2, 3, 4, 5].map(rating => button(`nexpay:rate-ticket:${ticket.id}:${rating}`, `${rating} ⭐`, '⭐'))));
  }
  return { flags: FLAGS_COMPONENTS_V2, allowed_mentions: { parse: [] }, components: [container(...components)] };
}

async function syncCommands(token, applicationId, guildId) {
  if (!/^\d{17,20}$/.test(String(guildId || ''))) return;
  const base = `/applications/${applicationId}/guilds/${guildId}/commands`;
  const commands = [
    { name: 'painel', description: '⚙️ Abrir a dashboard desta instância' },
    { name: 'conectar', description: '🔊 Conectar o bot a um canal de voz', options: [
      { type: 7, name: 'canal', description: 'Canal de voz', required: true, channel_types: [2] }
    ] }
  ];
  const current = await discordRequest(token, 'GET', base);
  const removeRetired = async (items, route, keepActive = false) => {
    for (const item of items) {
      if (!(keepActive && commands.some(c => c.name === item.name) && (item.type === 1 || item.type === undefined))) {
        await discordRequest(token, 'DELETE', `${route}/${item.id}`);
      }
    }
  };
  await removeRetired(current, base, true);
  const globalBase = `/applications/${applicationId}/commands`;
  if (base !== globalBase) await removeRetired(await discordRequest(token, 'GET', globalBase), globalBase);
  for (const command of commands) {
    const found = current.find((item) => item.name === command.name && (item.type === 1 || item.type === undefined));
    if (found) {
      const currentShape = JSON.stringify({ name: found.name, description: found.description, options: found.options || [] });
      const nextShape = JSON.stringify({ name: command.name, description: command.description, options: command.options || [] });
      if (currentShape !== nextShape) await discordRequest(token, 'PATCH', `${base}/${found.id}`, command);
    } else await discordRequest(token, 'POST', base, command);
  }
}

function createSalesInstance({ instance, token, discord, store, createCheckout, onReady } = {}) {
  customEmoji.register(token, instance.customEmojis || []);
  const productReply = (interaction, data, type = 4) => {
    if (data.panelPreview) {
      const p = data.panelPreview;
      const components = (data.components || []).flatMap(c => c.type === 17 ? c.components : [c]).filter(c => c.type === 1).slice(0, 4);
      const embed = { title: '🛍️ ' + txt(p.title || p.name || 'Painel de vendas', 200), color: 0x20d990,
        description: txt(p.description || '📝 Defina a descrição do painel.', 1000),
        fields: [{ name: '✏️ Nome do painel', value: txt(p.name || 'Painel de vendas', 100) },
          { name: '📦 Produtos selecionados', value: String(new Set(p.productIds || []).size) + ' · mínimo 2' },
          ...(p.notice ? [{ name: '⚠️ Atenção', value: txt(p.notice, 1000) }] : [])],
        footer: { text: 'Nex Pay • Prévia do painel' } };
      if (/^https?:\/\//i.test(p.banner || '')) embed.image = { url: p.banner };
      return interactionCallback(interaction, token, type, { embeds: [embed], components, flags: type === 4 ? FLAGS_EPHEMERAL : 0 });
    }
    if (data.productCard) {
      const p = data.productCard;
      const stock = salesPanels.available(p);
      const embed = { title: `🛒 ${txt(p.name, 200)}`, color: parseInt(/^#[0-9a-f]{6}$/i.test(p.embedColor || '') ? p.embedColor.slice(1) : '20d990', 16),
        description: txt(p.description || 'Descrição não configurada.', 1000),
        fields: [
          { name: '💵 Preço', value: money(p.price), inline: true },
          { name: '📦 Estoque', value: stock === Infinity ? 'Ilimitado' : String(stock), inline: true },
          { name: '🔌 Status', value: p.active === false ? 'Pausado' : 'Ativo', inline: true },
          { name: '🆔 Identificador', value: `\`${p.id}\``, inline: false }
        ], footer: { text: 'Nex Pay • Configuração de produto' } };
      if (/^https?:\/\//i.test(p.imageUrl || '')) embed.image = { url: p.imageUrl };
      if (/^https?:\/\//i.test(p.thumbnailUrl || '')) embed.thumbnail = { url: p.thumbnailUrl };
      return interactionCallback(interaction, token, type, { embeds: [embed], flags: type === 4 ? FLAGS_EPHEMERAL : 0, components: [
        row(button(`nexpay:pm:fieldname:${p.id}`, 'Nome', '✏️', 3), button(`nexpay:pm:fieldprice:${p.id}`, 'Preço', '💰', 3),
          button(`nexpay:pm:fielddescription:${p.id}`, 'Descrição', '📝', 3), button(`nexpay:pm:stock:${p.id}`, 'Estoque', '📦', 3)),
        row(button(`nexpay:pm:fulfillment:${p.id}`, 'Avançado', '⚙️', 1), button(`nexpay:pm:appearance:${p.id}`, 'Aparência', '🎨'),
          button(`nexpay:pm:publish:${p.id}`, 'Postar', '📢', 1), button(`nexpay:pm:toggle:${p.id}`, p.active === false ? 'Ativar' : 'Pausar', '⏯️', 4)),
        row(button('nexpay:pm:list:0', 'Produtos', '↩️'), button('nexpay:hub:home', 'Central', '🏠', 1))
      ] });
    }
    const parts = (data.components || []).flatMap(c => c.type === 17 ? c.components : [c]);
    const texts = parts.filter(c => c.type === 10).map(c => c.content);
    const title = (texts.shift() || 'Nex Pay').replace(/^#+\s*/, '').slice(0, 256);
    const components = parts.filter(c => c.type === 1).slice(0, 4);
    return interactionCallback(interaction, token, type, {
      embeds: [{ title, description: texts.join('\n\n').slice(0, 4096) || undefined, color: 0x20d990, footer: { text: 'Nex Pay • Central da loja' } }],
      components, flags: type === 4 ? FLAGS_EPHEMERAL : 0
    });
  };
  const guildAccess = require('./guild-access').createGuildAccess(instance, discord, token);
  const { delegatedAreas, canDelegate } = require('./management-roles');
  const productOwner = i => guildAccess.canManage(i) || canDelegate(i, instance);
  const isInstanceOwner = i => userIdOf(i) === String(instance.ownerDiscordId);
  const panelCommands = createPanelCommands({ instance, token, store, canManage: productOwner, callback: interactionCallback,
    reply: (i, data, type) => productReply(i, { ...data, hideNavigation: true }, type), v2, container, text, row, button, editOriginal });
  const localPanel = require('./local-panel').createLocalPanel({ instance, store, token, canManage: productOwner, callback: interactionCallback, editOriginal,
    reply: (i, data, type) => productReply(i, data, type), v2, container, text, row, button });
  const productDenied = (interaction) => productReply(interaction, v2(container(text('🔒 Apenas o proprietário pode gerenciar produtos.'))));
  const openManagement = i => isInstanceOwner(i) ? openCentral(i, token, instance) : productReply(i, v2(container(
    text('# Central do servidor'),
    text('Gerencie os produtos, painéis e atendimentos deste servidor.'),
    row(button('nexpay:hub:setproduto', 'Produtos', '🛒', 3), button('nexpay:hub:criarpainel', 'Criar painel', '➕', 1), button('nexpay:hub:setpainel', 'Painéis', '🎛️', 1)),
    row(button('nexpay:hub:tickets', 'Tickets', '🎫', 1), button('nexpay:hub:cupom', 'Cupons', '🏷️', 1), button('nexpay:hub:logs', 'Logs', '📜', 1)),
    row(button('nexpay:hub:pedidos', 'Pedidos', '🧾', 1), button('nexpay:hub:pagamentos', 'Pagamentos', '💳', 1), button('nexpay:hub:config', 'Configurações', '⚙️', 1))
  )));
  const centralSettingsForm = i => {
    const s = instance.settings || {};
    const field = (id, label, value, max, required = false) => row({ type: 4, custom_id: id, label, style: 1, max_length: max, required, ...(value ? { value: String(value).slice(0, max) } : {}) });
    return { custom_id: 'nexpay:hub:settings', title: 'Configurações da loja', components: [
      field('displayName', 'Nome da loja', s.displayName || instance.planName, 48, true),
      ...(isInstanceOwner(i) ? [field('guildId', 'ID do servidor', s.guildId, 20)] : []),
      field('ticketCategoryId', 'ID da categoria de tickets', s.ticketCategoryId, 20),
      field('supportRoleId', 'ID do cargo de suporte', s.supportRoleId, 20),
      field('welcomeMessage', 'Mensagem de boas-vindas', s.welcomeMessage, 400)
    ] };
  };
  function ticketSettingsForm() {
    const s = instance.settings || {};
    const field = (id, label, value, max, style = 1) => row({ type: 4, custom_id: id, label, style, max_length: max, required: false, ...(value ? { value: String(value).slice(0, max) } : {}) });
    return { custom_id: 'nexpay:hub:ticketsettings', title: 'Configurar tickets', components: [
      field('logChannel', 'ID do canal de logs', s.ticketLogChannelId, 20),
      field('feedback', 'Feedback ativo (sim ou não)', s.ticketFeedbackEnabled === false ? 'não' : 'sim', 3),
      field('feedbackMessage', 'Mensagem de avaliação', s.ticketFeedbackMessage, 500, 2)
    ] };
  }
  async function sendTicketLog(ticket, action, actorId) {
    return sendDiscordLog(token, instance, 'tickets', ticket.guildId, '🎫 ' + action, [
      { name: 'Protocolo', value: ticket.id }, { name: 'Canal', value: '<#' + ticket.channelId + '>' },
      { name: 'Cliente', value: '<@' + ticket.userId + '>' }, { name: 'Autor da ação', value: '<@' + actorId + '>' },
      ...(ticket.rating ? [{ name: 'Avaliação', value: ticket.rating + '/5' }] : [])
    ]);
  }
  const productById = (id) => (instance.products || []).find((product) => product.id === id);
  const interactionChannelId = interaction => String(interaction.channel_id || interaction.channel?.id || interaction.message?.channel_id || '');
  function findInteractionCart(interaction, productId) {
    const channelId = interactionChannelId(interaction);
    const buyerId = String(userIdOf(interaction));
    const guildId = String(interaction.guild_id || '');
    const messageId = String(interaction.message?.id || '');
    if ((!channelId && !messageId) || !buyerId) return null;
    return Object.entries(instance.salesCarts || {}).find(([, cart]) => cart &&
      cart.channelId && (String(cart.channelId) === channelId || (messageId && String(cart.messageId) === messageId)) && String(cart.buyerId) === buyerId &&
      String(cart.productId) === String(productId) && (!guildId || String(cart.guildId) === guildId)) || null;
  }
  const openingCarts = new Map();
  const checkoutInFlight = new Set();
  const sellerPixConfigured = () => (store.getState().customerPixKeys || []).some(p => String(p.ownerDiscordId) === String(instance.ownerDiscordId) && p.keyEncrypted);
  async function openPrivateCart(interaction, productId) {
    const guild = String(interaction.guild_id || ''), buyer = userIdOf(interaction);
    if (!/^\d{17,20}$/.test(guild) || (instance.settings?.guildId && String(instance.settings.guildId) !== guild)) {
      return interactionCallback(interaction, token, 4, { content: 'Abra a loja no servidor configurado para comprar.', flags: FLAGS_EPHEMERAL });
    }
    if (!salesPanels.usable(productById(productId))) return interactionCallback(interaction, token, 4, { content: 'Produto indisponível.', flags: FLAGS_EPHEMERAL });
    const key = `${guild}:${buyer}:${productId}`;
    await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
    if (openingCarts.has(key)) return editOriginal(interaction, token, { content: 'O carrinho está sendo criado. Aguarde alguns segundos.', embeds: [], components: [] });
    const work = (async () => {
      instance.salesCarts ||= {};
      const previousCarts = Object.values(instance.salesCarts).filter(cart => cart?.guildId === guild && cart.buyerId === buyer && cart.productId === productId && cart.channelId && !cart.orderId);
      for (const previous of previousCarts) {
        const channel = await discord.apiRequest(token, 'GET', '/channels/' + previous.channelId).catch(() => null);
        if (channel?.guild_id === guild && !previous.orderId) return previous.channelId;
      }
      const perms = String(PERMISSION_VIEW_CHANNEL | PERMISSION_SEND_MESSAGES | PERMISSION_READ_HISTORY);
      const overwrites = [{ id: guild, type: 0, deny: String(PERMISSION_VIEW_CHANNEL) }];
      for (const id of new Set([buyer, String(instance.ownerDiscordId), String(interaction.application_id)])) {
        if (/^\d{17,20}$/.test(id)) overwrites.push({ id, type: 1, allow: perms });
      }
      const category = String(instance.settings?.cartCategoryId || '');
      const lastCartNumber = Math.max(Number(instance.cartSequence) || 0,
        ...Object.values(instance.salesCarts).map(cart => Number(cart?.number) || 0));
      const cartNumber = lastCartNumber + 1;
      instance.cartSequence = cartNumber;
      store.save();
      const channel = await discord.apiRequest(token, 'POST', '/guilds/' + guild + '/channels', {
        name: 'carrinho-' + String(cartNumber).padStart(6, '0'), type: 0, permission_overwrites: overwrites,
        ...(/^\d{17,20}$/.test(category) ? { parent_id: category } : {})
      });
      const channelKey = 'channel:' + channel.id;
      instance.salesCarts[channelKey] = { number: cartNumber, channelId: channel.id, guildId: guild, buyerId: buyer, productId, quantity: 1,
        sourceChannelId: interactionChannelId(interaction), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      store.save();
      const message = await discord.apiRequest(token, 'POST', '/channels/' + channel.id + '/messages', {
        ...cartView(interaction, productId, 1, undefined, channelKey), allowed_mentions: { parse: [] }
      });
      instance.salesCarts[channelKey].messageId = message.id;
      store.save(); return channel.id;
    })();
    openingCarts.set(key, work);
    try {
      const channelId = await work;
      return editOriginal(interaction, token, { content: '🛒 Seu carrinho privado está em <#' + channelId + '>.', embeds: [], components: [], allowed_mentions: { parse: [] } });
    } catch (error) {
      console.error('[carrinho] ' + error.message);
      return editOriginal(interaction, token, { content: 'Não foi possível abrir o carrinho. Confira as permissões do bot para criar canais.', embeds: [], components: [] });
    } finally { openingCarts.delete(key); }
  }
  function cartView(interaction, productId, requested = 1, code, explicitKey) {
    const product = productById(productId);
    if (!salesPanels.usable(product)) return { content: '📦 Este produto está indisponível.', embeds: [], components: [] };
    instance.salesCarts ||= {};
    const key = explicitKey || findInteractionCart(interaction, productId)?.[0];
    if (!key || !instance.salesCarts[key]?.channelId) return { content: 'Carrinho indisponível.', embeds: [], components: [] };
    const previous = instance.salesCarts[key];
    const min = Math.max(1, Number(product.minQuantity) || 1);
    const max = Math.max(min, Math.min(Number(product.maxQuantity) || 1, salesPanels.available(product)));
    if (salesPanels.available(product) < min) return { content: '📦 Estoque insuficiente para a quantidade mínima.', embeds: [], components: [] };
    const quantity = Math.max(min, Math.min(max, Math.floor(Number(requested) || min)));
    const coupon = code === undefined ? (previous?.coupon || '') : String(code).trim().toUpperCase().slice(0, 40);
    const subtotal = Math.round(Number(product.price) * quantity * 100) / 100;
    const resolved = resolveCoupon(store.getState(), coupon, product, subtotal, instance.coupons || [], userIdOf(interaction));
    const discount = resolved.error ? 0 : Number(resolved.discount || 0);
    instance.salesCarts[key] = { ...previous, quantity, coupon: resolved.error ? '' : coupon, updatedAt: new Date().toISOString() };
    store.save();
    return { ...(resolved.error ? { content: `⚠️ ${resolved.error}` } : { content: '' }), embeds: [{ title: '🛒 Seu carrinho', color: 0x20d990, description: `**${txt(product.name, 100)}**\nQuantidade: ${quantity}\nPreço unitário: ${money(product.price)}${coupon && !resolved.error ? `\nCupom: ${txt(coupon, 40)}` : ''}\n\n**Total: ${money(subtotal - discount)}**` }], components: [
      { type: 1, components: [
        { type: 2, style: 2, custom_id: `nexpay:ps:qty:${productId}:${quantity - 1}`, label: '−', disabled: quantity <= min },
        { type: 2, style: 2, custom_id: `nexpay:ps:qty:${productId}:${quantity + 1}`, label: '+', disabled: quantity >= max },
        { type: 2, style: 2, custom_id: `nexpay:ps:coupon:${productId}:${quantity}`, label: 'Aplicar cupom' },
        { type: 2, style: 3, custom_id: `nexpay:ps:pay:${productId}:${quantity}`, label: 'Gerar Pix' }
      ] },
      { type: 1, components: [
        { type: 2, style: 4, custom_id: `nexpay:ps:cancel:${productId}`, label: 'Cancelar carrinho', emoji: { name: '❌' } }
      ] }
    ] };
  }
  async function handleSalesPublication(interaction, customId) {
    const [, , action, target, value] = customId.split(':');
    if (action === 'page') {
      const payload = salesPanels.render(instance, 'panel', target, Number(value) || 0);
      return interactionCallback(interaction, token, 4, { ...payload, flags: FLAGS_EPHEMERAL });
    }
    if (action === 'select' || action === 'buy') {
      const productId = action === 'select' ? interaction.data?.values?.[0] : target;
      if (action === 'select') {
        const panel = (instance.salesPanels || []).find((p) => p.id === target);
        if (!panel?.productIds?.includes(productId)) return interactionCallback(interaction, token, 4, { content: 'Produto não vinculado ao painel.', flags: FLAGS_EPHEMERAL });
      }
      return openPrivateCart(interaction, productId);
    }
    if (action === 'check') {
      const order = (store.getState().orders || []).find(o => o.id === target && o.botInstanceId === instance.id && o.customerDiscordId === userIdOf(interaction));
      if (!order) return interactionCallback(interaction, token, 4, { content: 'Pedido não encontrado.', flags: FLAGS_EPHEMERAL });
      await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
      await syncOrderStatus(order);
      return editOriginal(interaction, token, { content: order.status === 'approved' ? '✅ Pagamento confirmado.' : order.status === 'pending' ? '⏳ Pagamento pendente.' : '❌ Pagamento não concluído.', embeds: [], components: [] });
    }
    if (action === 'copy') {
      const order = (store.getState().orders || []).find(o => o.id === target && o.botInstanceId === instance.id && o.customerDiscordId === userIdOf(interaction));
      if (!order?.walletPaymentId) return interactionCallback(interaction, token, 4, { content: 'Pedido não encontrado.', flags: FLAGS_EPHEMERAL });
      await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
      try {
        const payment = await stormWallet.getPayment(order.walletPaymentId);
        const code = String(payment?.pixCode || '');
        if (String(payment?.status).toUpperCase() !== 'PENDENTE' || !/^000201[\x20-\x5f\x61-\x7e]{14,1500}$/.test(code)) {
          return editOriginal(interaction, token, { content: '⚠️ O código Pix não está mais disponível para esta cobrança.' });
        }
        return editOriginal(interaction, token, { content: '📋 Copie o código abaixo e cole no aplicativo do seu banco.\n```\n' + code + '\n```', allowed_mentions: { parse: [] } });
      } catch {
        return editOriginal(interaction, token, { content: '⚠️ Não foi possível consultar o Pix agora. Tente novamente.' });
      }
    }
    const matchedCart = findInteractionCart(interaction, target);
    const cart = matchedCart?.[1];
    if (!cart) {
      return interactionCallback(interaction, token, 4, { content: 'Este carrinho não pertence a você ou foi encerrado.', flags: FLAGS_EPHEMERAL });
    }
    if (cart.closing) return interactionCallback(interaction, token, 4, { content: 'Este carrinho está sendo encerrado.', flags: FLAGS_EPHEMERAL });
    if (action === 'cancel') {
      const key = matchedCart[0];
      if (cart.orderId || checkoutInFlight.has(key)) return interactionCallback(interaction, token, 4, {
        content: 'Este carrinho já possui uma cobrança ou está sendo processado.', flags: FLAGS_EPHEMERAL
      });
      checkoutInFlight.add(key);
      try {
        await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
        await discord.apiRequest(token, 'DELETE', '/channels/' + cart.channelId);
        delete instance.salesCarts[key];
        store.save();
      } catch (error) {
        if (!interaction.acknowledged) throw error;
        await editOriginal(interaction, token, { content: 'Não foi possível fechar o carrinho. Confira a permissão do bot para gerenciar canais.' });
      } finally { checkoutInFlight.delete(key); }
      return;
    }
    if (action === 'qty') return interactionCallback(interaction, token, 7, cartView(interaction, target, Number(value)));
    if (action === 'coupon') return interactionCallback(interaction, token, 9, {
      custom_id: `nexpay:ps:couponform:${target}:${value}`, title: 'Aplicar cupom', components: [{ type: 1, components: [{ type: 4, custom_id: 'code', label: 'Código do cupom', style: 1, required: false, max_length: 40 }] }]
    });
    if (action === 'couponform') {
      const code = interaction.data?.components?.[0]?.components?.[0]?.value || '';
      return interactionCallback(interaction, token, interaction.message ? 7 : 4, { ...cartView(interaction, target, Number(value), code), ...(!interaction.message ? { flags: FLAGS_EPHEMERAL } : {}) });
    }
    if (action === 'pay') {
      if (!salesPanels.usable(productById(target))) return interactionCallback(interaction, token, 4, { content: 'Produto indisponível.', flags: FLAGS_EPHEMERAL });
      if (!sellerPixConfigured()) return interactionCallback(interaction, token, 4, { content: 'A loja ainda não configurou o Pix do vendedor.', flags: FLAGS_EPHEMERAL });
      if (cart.orderId) return interactionCallback(interaction, token, 4, { content: 'Este carrinho já possui uma cobrança.', flags: FLAGS_EPHEMERAL });
      return interactionCallback(interaction, token, 9, {
        custom_id: `nexpay:ps:payform:${target}:${value}`, title: 'Dados de quem paga',
        components: [
          row({ type: 4, custom_id: 'payerName', label: 'Nome do pagador', style: 1, min_length: 3, max_length: 100, required: true }),
          row({ type: 4, custom_id: 'payerDocument', label: 'CPF do pagador', style: 1, min_length: 11, max_length: 14, required: true })
        ]
      });
    }
    if (action === 'payform') {
      if (interaction.type !== 5) return;
      const fields = Object.fromEntries((interaction.data?.components || []).flatMap(r => r.components || []).map(c => [c.custom_id, String(c.value || '').trim()]));
      if (String(fields.payerName || '').length < 3 || !isValidCpf(fields.payerDocument)) {
        return interactionCallback(interaction, token, 4, { content: 'Informe nome e CPF válidos de quem paga. Tente gerar o Pix novamente.', flags: FLAGS_EPHEMERAL });
      }
      if (!createCheckout) return interactionCallback(interaction, token, 4, { content: 'Checkout indisponível.', flags: FLAGS_EPHEMERAL });
      if (!sellerPixConfigured()) return interactionCallback(interaction, token, 4, { content: 'A loja ainda não configurou o Pix do vendedor.', flags: FLAGS_EPHEMERAL });
      const lock = matchedCart[0];
      if (cart.orderId || checkoutInFlight.has(lock)) return interactionCallback(interaction, token, 4, { content: 'Este carrinho já possui uma cobrança ou está sendo processado.', flags: FLAGS_EPHEMERAL });
      checkoutInFlight.add(lock);
      cart.checkoutStartedAt = new Date().toISOString();
      store.save();
      const discordUser = interaction.member?.user || interaction.user || {};
      try {
        await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
        const { status, result } = await createCheckout({ id: userIdOf(interaction), name: discordUser.global_name || discordUser.username || '', payer: { name: fields.payerName, document: fields.payerDocument } },
          { botInstanceId: instance.id, botProductId: target, quantity: cart.quantity, coupon: cart.coupon || '' },
          { channelId: cart.channelId, guildId: cart.guildId, cartMessageId: cart.messageId });
        if (status === 400 && /valida|cpf|document|pagador|nome/i.test(result?.error || '')) {
          return await editOriginal(interaction, token, { content: 'A StorM recusou a cobrança por validação. O responsável pela loja precisa verificar os requisitos da integração.',
            embeds: [], components: [] });
        }
        if (status >= 400) return editOriginal(interaction, token, { content: '❌ ' + txt(result?.error || 'Não foi possível gerar o Pix.', 500), embeds: [], components: [] });
        cart.orderId = result.orderId; store.save();
        const pixMessage = { embeds: [{ title: '💠 Pagamento via Pix',
          description: '🛍️ **' + txt(result.productName, 100) + '**\n💰 Total: **' + money(result.amount) + '**\n\n📱 Escaneie o QR Code ou use o botão **Copiar Pix** para obter o código no aplicativo do banco.\n\n⏳ Aguardando pagamento.',
          color: 0x20d990, footer: { text: 'Nex Pay · Pedido ' + result.orderId } }],
          components: [row(button('nexpay:ps:copy:' + result.orderId, 'Copiar Pix', '📋', 3),
            button('nexpay:ps:check:' + result.orderId, 'Consultar pagamento', '🔎', 1))], allowed_mentions: { parse: [] } };
        const qr = pixQrAttachment(result.qrCodeBase64);
        if (qr) {
          pixMessage.embeds[0].image = { url: 'attachment://' + qr.filename };
          pixMessage.attachments = [{ id: 0, filename: qr.filename }];
        }
        try {
          const sent = await discord.apiRequest(token, 'POST', '/channels/' + cart.channelId + '/messages', pixMessage, qr ? [qr] : []);
          cart.pixMessageId = sent.id; store.save();
          if (cart.messageId) await discord.apiRequest(token, 'DELETE', '/channels/' + cart.channelId + '/messages/' + cart.messageId).catch(() => {});
          return editOriginal(interaction, token, { content: '✅ Pix enviado ao canal privado.', embeds: [], components: [] });
        } catch (error) {
          console.error('[pix canal] ' + error.message);
          delete pixMessage.attachments;
          delete pixMessage.embeds[0].image;
          return editOriginal(interaction, token, { ...pixMessage, content: 'O Pix não pôde ser enviado ao canal.\n' + (txt(result.pixCopyPaste, 1500) || 'Código indisponível.') });
        }
      } catch (error) {
        console.error('[checkout discord] ' + error.message);
        if (!interaction.acknowledged) throw error;
        return await editOriginal(interaction, token, { content: 'Não foi possível gerar o Pix agora.', embeds: [], components: [] }).catch(() => {});
      } finally { delete cart.checkoutStartedAt; checkoutInFlight.delete(lock); store.save(); }
    }
    if (action === 'check') {
      const order = (store.getState().orders || []).find(o => o.id === target && o.botInstanceId === instance.id && o.customerDiscordId === userIdOf(interaction));
      if (!order) return interactionCallback(interaction, token, 4, { content: 'Pedido não encontrado.', flags: FLAGS_EPHEMERAL });
      await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
      await syncOrderStatus(order);
      return editOriginal(interaction, token, { content: order.status === 'approved' ? '✅ Pagamento confirmado.' : order.status === 'pending' ? '⏳ Pagamento pendente.' : '❌ Pagamento não concluído.', embeds: [], components: [] });
    }
  }
  function productLog(action, product) {
    instance.activityLogs ||= [];
    instance.activityLogs.unshift({ id: `product_${crypto.randomBytes(6).toString('hex')}`, action, detail: product.name, at: new Date().toISOString() });
    instance.activityLogs = instance.activityLogs.slice(0, 500);
    store.save();
    void sendDiscordLog(token, instance, 'system', instance.settings?.logGuildId, action, [{ name: 'Produto', value: product.name }]);
  }
  function productList(page = 0) {
    const products = instance.products || [];
    const pages = Math.max(1, Math.ceil(products.length / 25));
    page = Math.max(0, Math.min(pages - 1, page));
    const visible = products.slice(page * 25, (page + 1) * 25);
    const components = [text('# 🛒 Produtos'), text(`📦 ${products.length} produto(s) · Página ${page + 1}/${pages}`)];
    if (visible.length) components.push(row({ type: 3, custom_id: `nexpay:pm:select:${page}`, placeholder: 'Selecionar produto', options: visible.map((p) => ({ label: txt(p.name, 100), value: p.id, emoji: salesPanels.emoji(p.emoji) || { name: '📦' } })) }));
    const controls = [button('nexpay:pm:create', 'Criar produto', '➕', 3)];
    if (page > 0) controls.push(button(`nexpay:pm:list:${page - 1}`, 'Anterior', '◀️'));
    if (page + 1 < pages) controls.push(button(`nexpay:pm:list:${page + 1}`, 'Próxima', '▶️'));
    components.push(row(...controls));
    return v2(container(...components));
  }
  function productDetails(product) {
    return { productCard: product };
  }
  function productForm(product) {
    const input = (id, label, value, style, maxLength, required) => row({ type: 4, custom_id: id, label, style, max_length: maxLength, required, ...(value ? { value: String(value).slice(0, maxLength) } : {}) });
    return { custom_id: `nexpay:pm:form:${product?.id || 'new'}`, title: product ? 'Editar produto' : 'Criar produto', components: [
      input('name', 'Nome', product?.name, 1, 100, true),
      input('price', 'Preço em reais', product?.price, 1, 20, true),
      input('description', 'Descrição', product?.description, 2, 1000, false),
      input('category', 'Categoria', product?.category, 1, 64, false)
    ] };
  }
  function productOptionsForm(action, product) {
    const input = (id, label, value, style = 1, max_length = 100, required = false) => ({ type: 1, components: [{ type: 4, custom_id: id, label, style, max_length, required, ...(value ? { value: String(value).slice(0, max_length) } : {}) }] });
    let components, title;
    if (action === 'appearance') {
      title = 'Aparência do produto';
      components = [input('imageUrl', 'Imagem principal (URL)', product.imageUrl, 1, 1000), input('thumbnailUrl', 'Thumbnail (URL)', product.thumbnailUrl, 1, 1000), input('bannerUrl', 'Banner (URL)', product.bannerUrl, 1, 1000), input('embedColor', 'Cor hexadecimal', product.embedColor || '#20d990', 1, 7), input('emoji', 'Emoji Unicode ou personalizado', product.emoji, 1, 40)];
    } else if (action === 'fulfillment') {
      title = 'Entrega e preços';
      components = [input('stockMode', 'Estoque: infinite ou finite', product.stockMode || 'infinite', 1, 8, true), input('deliveryType', 'Entrega: manual ou automatic', product.deliveryType || 'manual', 1, 9, true), input('deliveryRoleId', 'Cargo Discord após compra', product.deliveryRoleId, 1, 20), input('quantityRange', 'Quantidade mínima e máxima (1, 10)', `${product.minQuantity || 1}, ${product.maxQuantity || 1}`, 1, 12, true), input('compareAtPrice', 'Preço original antes da promoção', product.compareAtPrice || '', 1, 20)];
    } else {
      title = 'Adicionar estoque';
      components = [input('stockText', 'Um item por linha', '', 2, 4000, true)];
    }
    return { custom_id: `nexpay:pm:${action}form:${product.id}`, title, components };
  }
  async function manageProduct(interaction, customId) {
    if (!productOwner(interaction)) return productDenied(interaction);
    const [, , action, id] = customId.split(':');
    const editableFields = { fieldname: ['name', 'Nome', 100, 1], fieldprice: ['price', 'Preço em reais', 20, 1], fielddescription: ['description', 'Descrição', 1000, 2] };
    if (editableFields[action]) {
      const product = productById(id);
      if (!product) return productReply(interaction, v2(container(text('📦 Produto não encontrado.'))));
      const [field, label, max, style] = editableFields[action];
      if (interaction.type === 5) {
        let value = String(interaction.data?.components?.[0]?.components?.[0]?.value || '').trim();
        if (field === 'price' && value.includes(',')) value = value.replace(/\./g, '').replace(',', '.');
        if (field === 'price' && (!value || !Number.isFinite(Number(value)) || Number(value) <= 0)) return productReply(interaction, v2(container(text('⚠️ Preço inválido. Tente novamente.'))));
        const input = botProductInput({ [field]: value }, product);
        if (input.error) return productReply(interaction, v2(container(text('⚠️ ' + input.error))));
        Object.assign(product, input); productLog('Produto atualizado', product);
        return productReply(interaction, productDetails(product));
      }
      return interactionCallback(interaction, token, 9, { custom_id: customId, title: 'Editar ' + label, components: [
        row({ type: 4, custom_id: field, label, style, max_length: max, required: field !== 'description', ...(product[field] ? { value: String(product[field]).slice(0, max) } : {}) })
      ] });
    }
    if (interaction.type === 5 && ['appearanceform', 'fulfillmentform', 'stockform'].includes(action)) {
      const product = productById(id);
      if (!product) return productReply(interaction, v2(container(text('📦 Produto não encontrado.'))));
      const fields = Object.fromEntries((interaction.data?.components || []).flatMap(r => r.components || []).map(c => [c.custom_id, c.value]));
      if (action === 'stockform') {
        const values = [...new Set(String(fields.stockText || '').split(/\r?\n/).map(v => v.trim()).filter(Boolean))];
        product.stockItems ||= [];
        const existing = new Set(product.stockItems.map(s => s.value));
        const fresh = values.filter(v => !existing.has(v));
        for (const value of fresh) product.stockItems.push({ id: `stk_${crypto.randomBytes(5).toString('hex')}`, value, status: 'available', createdAt: new Date().toISOString() });
        product.stockMode = 'finite'; productLog('Estoque importado', product);
      } else {
        if (action === 'fulfillmentform') {
          if (fields.compareAtPrice?.includes(',')) fields.compareAtPrice = fields.compareAtPrice.replace(/\./g, '').replace(',', '.');
          const range = String(fields.quantityRange || '').split(/\s*,\s*/).map(Number);
          if (range.length !== 2 || !range.every(n => Number.isInteger(n) && n >= 1 && n <= 100) || range[0] > range[1]) return productReply(interaction, v2(container(text('⚠️ Informe quantidades válidas, como 1, 10.'))));
          fields.minQuantity = range[0]; fields.maxQuantity = range[1];
          delete fields.quantityRange;
        }
        const input = botProductInput(fields, product);
        if (input.error) return productReply(interaction, v2(container(text(`⚠️ ${input.error}`))));
        Object.assign(product, input); productLog('Produto atualizado', product);
      }
      return productReply(interaction, productDetails(product));
    }
    if (interaction.type === 5 && action === 'form') {
      const existing = id === 'new' ? null : productById(id);
      if (id !== 'new' && !existing) return productReply(interaction, v2(container(text('📦 Produto não encontrado.'))));
      const fields = Object.fromEntries((interaction.data?.components || []).flatMap((r) => r.components || []).map((c) => [c.custom_id, c.value]));
      const rawPrice = String(fields.price || '').trim();
      const price = Number(rawPrice.includes(',') ? rawPrice.replace(/\./g, '').replace(',', '.') : rawPrice);
      if (!Number.isFinite(price) || price <= 0) return productReply(interaction, v2(container(text('⚠️ Preço inválido. Abra o formulário novamente e informe um valor como 19,90.'), row(button(`nexpay:pm:${existing ? 'edit' : 'create'}${existing ? `:${existing.id}` : ''}`, 'Abrir formulário', '✏️')))));
      const input = botProductInput({ name: fields.name, price, description: fields.description || '', category: fields.category || '', active: existing ? existing.active : false }, existing || {});
      if (input.error) return productReply(interaction, v2(container(text(`⚠️ ${input.error}`), row(button(`nexpay:pm:${existing ? 'edit' : 'create'}${existing ? `:${existing.id}` : ''}`, 'Abrir formulário', '✏️')))));
      let product = existing;
      if (product) Object.assign(product, input);
      else {
        product = { ...input, id: `bprd_${crypto.randomBytes(5).toString('hex')}`, sales: 0, revenue: 0, stockItems: [], createdAt: new Date().toISOString() };
        instance.products ||= [];
        instance.products.unshift(product);
      }
      productLog(existing ? 'Produto atualizado' : 'Produto criado', product);
      return productReply(interaction, productDetails(product));
    }
    if (action === 'list') return productReply(interaction, productList(Number(id) || 0), 7);
    if (action === 'select') {
      const product = productById(interaction.data?.values?.[0]);
      return product ? productReply(interaction, productDetails(product), 7) : productReply(interaction, v2(container(text('📦 Produto não encontrado.'))));
    }
    const product = id ? productById(id) : null;
    if (action !== 'create' && !product) return productReply(interaction, v2(container(text('📦 Produto não encontrado.'))));
    if (action === 'create' || action === 'edit') return interactionCallback(interaction, token, 9, productForm(product));
    if (['appearance', 'fulfillment', 'stock'].includes(action)) return interactionCallback(interaction, token, 9, productOptionsForm(action, product));
    if (action === 'toggle') {
      product.active = product.active === false;
      productLog(product.active ? 'Produto ativado' : 'Produto pausado', product);
      return productReply(interaction, productDetails(product), 7);
    }
    if (action === 'publish') {
      if (!interaction.guild_id || (instance.settings?.guildId && instance.settings.guildId !== interaction.guild_id)) return productReply(interaction, v2(container(text('🔒 Abra este comando no servidor onde deseja postar.'))));
      if (product.active === false) return productReply(interaction, v2(container(text('⏸️ Ative o produto antes de publicar.'), row(button(`nexpay:pm:toggle:${product.id}`, 'Ativar produto', '✅', 3)))));
      return productReply(interaction, v2(container(text(`📢 **Postar ${txt(product.name, 100)}**`), text('Selecione o canal de texto para publicar este produto.'),
        row({ type: 8, custom_id: `nexpay:pm:channel:${product.id}`, placeholder: 'Escolher canal', channel_types: [0, 5], min_values: 1, max_values: 1 }))));
    }
    if (action === 'channel') {
      const channelId = String(interaction.data?.values?.[0] || '');
      if (!interaction.guild_id || !/^\d{17,20}$/.test(channelId) || (instance.settings?.guildId && instance.settings.guildId !== interaction.guild_id)) return productReply(interaction, v2(container(text('🔒 Selecione um canal no servidor permitido.'))));
      if (product.active === false) return productReply(interaction, v2(container(text('⏸️ Ative o produto antes de publicar.'))));
      await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
      try {
        await salesPanels.publish(instance, token, 'product', product.id, interaction.guild_id, channelId);
        productLog('Produto publicado', product);
        return editOriginal(interaction, token, v2(container(text(`✅ Produto publicado em <#${channelId}>.`))));
      } catch (error) {
        return editOriginal(interaction, token, v2(container(text(`❌ Não foi possível publicar. Confira as permissões do bot. ${txt(error.message, 250)}`))));
      }
    }
  }

  async function openTicket(interaction, ticketType = null) {
    const userId = userIdOf(interaction);
    if (!interaction.guild_id || !interaction.channel_id) {
      return interactionCallback(interaction, token, 4, { ...v2(container(text('🎫 Abra o comando `/ticket` dentro de um servidor para criar seu atendimento.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
    }
    const configuredGuild = String(instance.settings?.guildId || '');
    if (configuredGuild && configuredGuild !== interaction.guild_id) {
      return interactionCallback(interaction, token, 4, { ...v2(container(text('🔒 Este bot está configurado para outro servidor.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
    }
    const state = store.getState();
    state.tickets ||= [];
    const existing = state.tickets.find((ticket) => ticket.botInstanceId === instance.id && ticket.guildId === interaction.guild_id && ticket.userId === userId && ticket.status === 'open');
    if (existing) {
      return interactionCallback(interaction, token, 4, { ...v2(container(
        text('🎫 Você já tem um atendimento aberto.'),
        row(linkButton(`https://discord.com/channels/${interaction.guild_id}/${existing.channelId}`, '↗️ Ir para meu ticket', '🎫'))
      )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
    }
    const categoryIndex = Number(interaction.data?.custom_id?.split(':').at(-1));
    const category = ticketType ? { name: ticketType.title } : Array.isArray(instance.settings?.ticketCategories) && Number.isInteger(categoryIndex) && categoryIndex >= 0
      ? instance.settings.ticketCategories[categoryIndex]
      : null;
    if (!ticketType && Array.isArray(instance.settings?.ticketCategories) && instance.settings.ticketCategories.length && !category) {
      return interactionCallback(interaction, token, 4, { ...v2(container(text('🎫 Essa categoria não está mais disponível. Use `/ticket` e selecione uma opção atualizada.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
    }
    await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
    try {
      const overwrites = [
        { id: interaction.guild_id, type: 0, deny: String(PERMISSION_VIEW_CHANNEL) },
        { id: userId, type: 1, allow: CUSTOMER_CHANNEL_PERMS },
        { id: String(instance.settings?.discordBotId || interaction.application_id), type: 1, allow: CUSTOMER_CHANNEL_PERMS }
      ];
      if (/^\d{17,20}$/.test(String(instance.settings?.supportRoleId || ''))) {
        overwrites.push({ id: String(instance.settings.supportRoleId), type: 0, allow: CUSTOMER_CHANNEL_PERMS });
      }
      const payload = { name: safeChannelName(interaction.member?.user || interaction.user), type: 0, permission_overwrites: overwrites };
      const parentCategoryId = category?.categoryId || instance.settings?.ticketCategoryId;
      if (/^\d{17,20}$/.test(String(parentCategoryId || ''))) payload.parent_id = String(parentCategoryId);
      const channel = await discord.apiRequest(token, 'POST', `/guilds/${interaction.guild_id}/channels`, payload);
      let assignee = null;
      const supportRole = String(instance.settings?.supportRoleId || '');
      if (/^\d{17,20}$/.test(supportRole)) {
        const candidates = require('../src/operations').availableAssignees(instance.settings?.ticketAssigneeIds || [],
          state.tickets.filter(t => t.botInstanceId === instance.id));
        for (const candidate of candidates) {
          try {
            const member = await discord.apiRequest(token, 'GET', '/guilds/' + interaction.guild_id + '/members/' + candidate);
            if ((member.roles || []).includes(supportRole)) { assignee = candidate; break; }
          } catch { /* Tentar o próximo atendente. */ }
        }
      }
      const ticket = {
        id: `tkt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        botInstanceId: instance.id, ownerDiscordId: instance.ownerDiscordId,
        guildId: interaction.guild_id, channelId: channel.id, userId,
        username: txt(interaction.member?.user?.global_name || interaction.member?.user?.username || interaction.user?.username || 'Cliente', 80),
        category: category?.name || 'Geral', priority: 'normal', assignedUserId: assignee, additionalUserIds: [], rating: null,
        status: 'open', createdAt: new Date().toISOString(), closedAt: null, reopenedAt: null
      };
      state.tickets.unshift(ticket);
      if (!Array.isArray(instance.activityLogs)) instance.activityLogs = [];
      instance.activityLogs.unshift({ id: ticket.id, action: 'Ticket aberto', detail: `${ticket.username} · #${channel.name}`, at: ticket.createdAt });
      instance.activityLogs = instance.activityLogs.slice(0, 500);
      store.save();
      void sendTicketLog(ticket, 'Ticket aberto', userId);
      const ticketPost = ticketMessage(instance, ticket);
      ticketPost.allowed_mentions = { parse: [], roles: /^\d{17,20}$/.test(String(instance.settings?.supportRoleId || '')) ? [String(instance.settings.supportRoleId)] : [] };
      const sent = await discord.apiRequest(token, 'POST', `/channels/${channel.id}/messages`, ticketPost);
      ticket.messageId = sent.id; store.save();
      await editOriginal(interaction, token, v2(container(
        text('✅ Seu atendimento foi criado!'),
        text(`🎫 Acesse <#${channel.id}> para conversar com a equipe.\n🔒 O canal é privado e visível somente para você e a equipe de suporte.`),
        separator(),
        row(linkButton(`https://discord.com/channels/${interaction.guild_id}/${channel.id}`, '↗️ Abrir ticket', '🎫'))
      )));
    } catch (error) {
      console.error(`[ticket:${instance.id}] ${error.message}`);
      await editOriginal(interaction, token, v2(container(
        text('❌ Não foi possível abrir o ticket.'),
        text(`🛠️ ${txt(error.message, 700)}\n\n🔐 Confira se o bot tem as permissões de **Gerenciar canais**, **Gerenciar cargos**, **Ver canais**, **Enviar mensagens** e **Ler histórico**.`)
      ))).catch(() => {});
    }
  }

  async function chooseTicketCategory(interaction) {
    const categories = Array.isArray(instance.settings?.ticketCategories) && instance.settings.ticketCategories.length
      ? instance.settings.ticketCategories.slice(0, 25)
      : [{ name: 'Atendimento geral', categoryId: String(instance.settings?.ticketCategoryId || '') }];
    return interactionCallback(interaction, token, 4, { ...v2(container(
      text('🎫 **Escolha o assunto do atendimento**'),
      text('📂 Selecione uma categoria. O bot abrirá um canal privado para você e a equipe.'),
      row({
        type: 3, custom_id: `nexpay:ticket-category:${instance.id}`, placeholder: '📂 Escolher categoria',
        options: categories.map((category, index) => ({ label: txt(category.name, 100), value: String(index), emoji: { name: '🎫' } }))
      })
    )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
  }

  function ticketPanelPayload(panel) {
    return ticketPayload(instance, 'panel', panel);
  }

  async function ticketTypeAction(interaction, customId) {
    const [, , action, id] = customId.split(':');
    instance.ticketTypes ||= [];
    const type = instance.ticketTypes.find(t => t.id === id);
    if (action === 'open' || action === 'select') {
      const panel = action === 'select' && (instance.ticketPanels || []).find(p => p.id === id && p.guildId === interaction.guild_id);
      const selected = action === 'open' ? type : instance.ticketTypes.find(t => t.id === interaction.data?.values?.[0] && panel?.ticketTypeIds?.includes(t.id));
      if (!selected || !interaction.guild_id || (action === 'open' && selected.guildId !== interaction.guild_id) ||
          (instance.settings?.guildId && instance.settings.guildId !== interaction.guild_id)) return interactionCallback(interaction, token, 4, { content: 'Ticket indisponível.', flags: FLAGS_EPHEMERAL });
      return openTicket(interaction, selected);
    }
    if (!productOwner(interaction)) return productDenied(interaction);
    if (action === 'list') {
      const page = Math.max(0, Math.min(Math.ceil(instance.ticketTypes.length / 25) - 1, Number(id) || 0));
      const types = instance.ticketTypes.slice(page * 25, page * 25 + 25);
      return interactionCallback(interaction, token, 4, { content: types.length ? 'Selecione um tipo de ticket.' : 'Nenhum tipo criado.', flags: FLAGS_EPHEMERAL,
        ...(types.length ? { components: [row({ type: 3, custom_id: 'nexpay:tt:pick', placeholder: 'Escolher ticket', options: types.map(t => ({ label: t.title, value: t.id })) }),
          ...(instance.ticketTypes.length > 25 ? [row({ ...button('nexpay:tt:list:' + Math.max(0, page - 1), 'Anterior', '◀️'), disabled: page === 0 },
            { ...button('nexpay:tt:list:' + (page + 1), 'Próxima', '▶️'), disabled: (page + 1) * 25 >= instance.ticketTypes.length })] : [])] } : {}) });
    }
    if (action === 'pick') {
      const selected = instance.ticketTypes.find(t => t.id === interaction.data?.values?.[0]);
      if (!selected) return interactionCallback(interaction, token, 4, { content: 'Ticket não encontrado.', flags: FLAGS_EPHEMERAL });
      return interactionCallback(interaction, token, 4, { content: selected.title, flags: FLAGS_EPHEMERAL, components: [row(
        button('nexpay:tt:post:' + selected.id, 'Publicar sozinho', '📢', 3), button('nexpay:tt:attach:' + selected.id, 'Adicionar ao painel', '➕', 1)
      )] });
    }
    if (action === 'new') return interactionCallback(interaction, token, 9, { custom_id: 'nexpay:tt:save', title: 'Criar tipo de ticket',
      components: [row({ type: 4, custom_id: 'title', label: 'Nome do ticket', style: 1, max_length: 100, required: true }),
        row({ type: 4, custom_id: 'description', label: 'Descrição', style: 2, max_length: 1000, required: true })] });
    if (action === 'save' && interaction.type === 5) {
      const fields = Object.fromEntries((interaction.data.components || []).flatMap(r => r.components || []).map(c => [c.custom_id, String(c.value || '').trim()]));
      if (fields.title?.length < 2 || !fields.title || !fields.description) return interactionCallback(interaction, token, 4, { content: 'Informe nome e descrição.', flags: FLAGS_EPHEMERAL });
      const created = { id: 'tt_' + crypto.randomBytes(8).toString('hex'), title: fields.title.slice(0, 100), description: fields.description.slice(0, 1000) };
      instance.ticketTypes.push(created); store.save();
      return interactionCallback(interaction, token, 4, { content: '✅ Tipo de ticket criado.', flags: FLAGS_EPHEMERAL, components: [row(
        button('nexpay:tt:post:' + created.id, 'Publicar sozinho', '📢', 3), button('nexpay:tt:attach:' + created.id, 'Adicionar ao painel', '➕', 1)
      )] });
    }
    if (action === 'attach' && type) {
      const panels = (instance.ticketPanels || []).slice(0, 25);
      if (!panels.length) return interactionCallback(interaction, token, 4, { content: 'Crie primeiro um painel em Tickets → Criar painel de tickets.', flags: FLAGS_EPHEMERAL });
      return interactionCallback(interaction, token, 4, { content: 'Escolha o painel.', flags: FLAGS_EPHEMERAL, components: [row({ type: 3,
        custom_id: 'nexpay:tt:attachpanel:' + id, placeholder: 'Selecionar painel', options: panels.map(p => ({ label: p.title, value: p.id })) })] });
    }
    if (action === 'attachpanel' && type) {
      const panel = (instance.ticketPanels || []).find(p => p.id === interaction.data?.values?.[0]);
      if (!panel) return interactionCallback(interaction, token, 4, { content: 'Painel não encontrado.', flags: FLAGS_EPHEMERAL });
      panel.ticketTypeIds ||= [];
      if (!panel.ticketTypeIds.includes(id) && panel.ticketTypeIds.length >= 25) return interactionCallback(interaction, token, 4, { content: 'O painel já tem 25 tipos.', flags: FLAGS_EPHEMERAL });
      await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
      if (!panel.ticketTypeIds.includes(id)) panel.ticketTypeIds.push(id);
      store.save();
      if (panel.messageId && panel.channelId) {
        try { await discord.apiRequest(token, 'PATCH', `/channels/${panel.channelId}/messages/${panel.messageId}`, ticketPanelPayload(panel)); }
        catch { return editOriginal(interaction, token, { content: 'Tipo adicionado. Publique o painel novamente para atualizar no Discord.' }); }
      }
      return editOriginal(interaction, token, { content: '✅ Ticket adicionado ao painel.' });
    }
    if (action === 'post' && type) {
      if (!interaction.guild_id || (instance.settings?.guildId && instance.settings.guildId !== interaction.guild_id)) return interactionCallback(interaction, token, 4, { content: 'Abra no servidor configurado.', flags: FLAGS_EPHEMERAL });
      return interactionCallback(interaction, token, 4, { content: 'Escolha o canal.', flags: FLAGS_EPHEMERAL, components: [row({ type: 8,
        custom_id: 'nexpay:tt:channel:' + id, channel_types: [0, 5], placeholder: 'Escolher canal' })] });
    }
    if (action === 'channel' && type) {
      const channelId = String(interaction.data?.values?.[0] || '');
      if (!interaction.guild_id || !/^\d{17,20}$/.test(channelId) || (instance.settings?.guildId && instance.settings.guildId !== interaction.guild_id)) return interactionCallback(interaction, token, 4, { content: 'Canal inválido.', flags: FLAGS_EPHEMERAL });
      await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
      try {
        const channel = await discord.apiRequest(token, 'GET', '/channels/' + channelId);
        if (channel.guild_id !== interaction.guild_id || ![0, 5].includes(channel.type)) throw Error('Canal inválido.');
        await discord.apiRequest(token, 'POST', '/channels/' + channelId + '/messages', { embeds: [{ title: '🎫 ' + type.title, description: type.description, color: 0x20d990 }],
          components: [row(button('nexpay:tt:open:' + id, 'Abrir ticket', '🎫', 1))], allowed_mentions: { parse: [] } });
        type.guildId = interaction.guild_id; store.save();
        return editOriginal(interaction, token, { content: '✅ Ticket publicado em <#' + channelId + '>.' });
      } catch (error) { return editOriginal(interaction, token, { content: '❌ ' + txt(error.message, 300) }); }
    }
    return interactionCallback(interaction, token, 4, { content: 'Tipo de ticket não encontrado.', flags: FLAGS_EPHEMERAL });
  }

  async function ticketPanelAction(interaction, customId) {
    const [, , action, id] = customId.split(':');
    instance.ticketPanels ||= [];
    const panel = instance.ticketPanels.find(p => p.id === id);
    if (action === 'open') {
      if (!panel || !interaction.guild_id || panel.guildId !== interaction.guild_id ||
          (instance.settings?.guildId && instance.settings.guildId !== interaction.guild_id)) {
        return interactionCallback(interaction, token, 4, { content: 'Painel de ticket indisponível.', flags: FLAGS_EPHEMERAL });
      }
      return chooseTicketCategory(interaction);
    }
    if (!productOwner(interaction)) return productDenied(interaction);
    if (action === 'pick') {
      const selected = instance.ticketPanels.find(p => p.id === interaction.data?.values?.[0]);
      if (!selected) return interactionCallback(interaction, token, 4, { content: 'Painel não encontrado.', flags: FLAGS_EPHEMERAL });
      return interactionCallback(interaction, token, 4, { content: '🎫 ' + selected.title, flags: FLAGS_EPHEMERAL, components: [row(
        button('nexpay:tp:types:' + selected.id, 'Selecionar tickets', '🎫', 1), button('nexpay:tp:edit:' + selected.id, 'Editar', '⚙️'), button('nexpay:tp:post:' + selected.id, 'Publicar', '📢', 3)
      )] });
    }
    if (action === 'types' && panel) {
      const types = (instance.ticketTypes || []).slice(0, 25);
      if (!types.length) return interactionCallback(interaction, token, 4, { content: 'Crie um ticket em /painel → Criar ticket primeiro.', flags: FLAGS_EPHEMERAL });
      return interactionCallback(interaction, token, 4, { content: 'Selecione os tickets do painel.', flags: FLAGS_EPHEMERAL,
        components: [row({ type: 3, custom_id: 'nexpay:tp:settypes:' + id, placeholder: 'Selecionar tickets', min_values: 1, max_values: types.length,
          options: types.map(t => ({ label: t.title, value: t.id, default: (panel.ticketTypeIds || []).includes(t.id) })) })] });
    }
    if (action === 'settypes' && panel) {
      const ids = [...new Set(interaction.data?.values || [])];
      if (!ids.length || ids.some(typeId => !instance.ticketTypes?.some(t => t.id === typeId))) return interactionCallback(interaction, token, 4, { content: 'Seleção inválida.', flags: FLAGS_EPHEMERAL });
      await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
      panel.ticketTypeIds = ids; store.save();
      if (panel.messageId && panel.channelId) {
        try { await discord.apiRequest(token, 'PATCH', `/channels/${panel.channelId}/messages/${panel.messageId}`, ticketPanelPayload(panel)); }
        catch { return editOriginal(interaction, token, { content: 'Tickets salvos. Não foi possível atualizar a publicação.' }); }
      }
      return editOriginal(interaction, token, { content: '✅ Tickets do painel atualizados.' });
    }
    if (action === 'new' || (action === 'edit' && panel)) {
      const input = (key, label, value, style, max, required) => row({ type: 4, custom_id: key, label, style, max_length: max, required, ...(value ? { value } : {}) });
      return interactionCallback(interaction, token, 9, { custom_id: 'nexpay:tp:save:' + (panel?.id || 'new'), title: 'Painel de tickets', components: [
        input('title', 'Nome do painel', panel?.title, 1, 100, true),
        input('description', 'Descrição', panel?.description, 2, 1000, true),
        input('image', 'URL da imagem', panel?.image, 1, 1000, false)
      ] });
    }
    if (action === 'save' && interaction.type === 5 && (id === 'new' || panel)) {
      const fields = Object.fromEntries((interaction.data.components || []).flatMap(r => r.components || []).map(c => [c.custom_id, String(c.value || '').trim()]));
      if (!fields.title || !fields.description || (fields.image && !/^https:\/\//i.test(fields.image))) return interactionCallback(interaction, token, 4, { content: 'Informe nome, descrição e uma URL HTTPS válida para a imagem.', flags: FLAGS_EPHEMERAL });
      const target = panel || { id: 'tp_' + crypto.randomBytes(8).toString('hex') };
      Object.assign(target, { title: fields.title.slice(0, 100), description: fields.description.slice(0, 1000), image: fields.image || '' });
      if (!panel) instance.ticketPanels.push(target);
      store.save();
      if (panel?.messageId && panel.channelId) {
        await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
        try {
          await discord.apiRequest(token, 'PATCH', `/channels/${panel.channelId}/messages/${panel.messageId}`, ticketPanelPayload(panel));
          return editOriginal(interaction, token, { content: '✅ Painel salvo e publicação atualizada.' });
        } catch { return editOriginal(interaction, token, { content: 'Painel salvo. Não foi possível atualizar a publicação anterior.' }); }
      }
      return interactionCallback(interaction, token, 4, { content: '✅ Painel salvo.', flags: FLAGS_EPHEMERAL, components: [row(
        button('nexpay:tp:types:' + target.id, 'Selecionar tickets', '🎫', 1), button('nexpay:tp:post:' + target.id, 'Publicar painel', '📢', 3), button('nexpay:tp:edit:' + target.id, 'Editar', '⚙️')
      )] });
    }
    if (action === 'post' && panel) {
      if (!panel.ticketTypeIds?.length) return ticketPanelAction(interaction, 'nexpay:tp:types:' + id);
      if (!interaction.guild_id || (instance.settings?.guildId && instance.settings.guildId !== interaction.guild_id)) return interactionCallback(interaction, token, 4, { content: 'Abra no servidor configurado.', flags: FLAGS_EPHEMERAL });
      return interactionCallback(interaction, token, 4, { flags: FLAGS_EPHEMERAL, content: 'Escolha o canal para publicar.', components: [row({ type: 8, custom_id: 'nexpay:tp:channel:' + id, channel_types: [0, 5], placeholder: 'Escolher canal', min_values: 1, max_values: 1 })] });
    }
    if (action === 'channel' && panel) {
      if (!panel.ticketTypeIds?.length) return interactionCallback(interaction, token, 4, { content: 'Selecione tickets antes de publicar o painel.', flags: FLAGS_EPHEMERAL });
      const channelId = String(interaction.data?.values?.[0] || '');
      if (!interaction.guild_id || !/^\d{17,20}$/.test(channelId) || (instance.settings?.guildId && instance.settings.guildId !== interaction.guild_id)) return interactionCallback(interaction, token, 4, { content: 'Canal inválido.', flags: FLAGS_EPHEMERAL });
      await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
      try {
        const channel = await discord.apiRequest(token, 'GET', '/channels/' + channelId);
        if (channel.guild_id !== interaction.guild_id || ![0, 5].includes(channel.type)) throw Error('Selecione um canal de texto do servidor.');
        const message = await discord.apiRequest(token, 'POST', '/channels/' + channelId + '/messages', ticketPanelPayload(panel));
        panel.guildId = interaction.guild_id; panel.channelId = channelId; panel.messageId = message.id; store.save();
        return editOriginal(interaction, token, { content: '✅ Painel publicado em <#' + channelId + '>.' });
      } catch (error) { return editOriginal(interaction, token, { content: '❌ ' + txt(error.message, 300) }); }
    }
    return interactionCallback(interaction, token, 4, { content: 'Painel não encontrado.', flags: FLAGS_EPHEMERAL });
  }

  async function ticketTranscript(ticket) {
    const messages = await discord.apiRequest(token, 'GET', `/channels/${ticket.channelId}/messages?limit=100`);
    const lines = (Array.isArray(messages) ? messages : []).reverse().map((message) => {
      const blocks = [];
      if (message.content) blocks.push(message.content);
      const collect = (components) => (components || []).forEach((component) => {
        if (component.content) blocks.push(component.content);
        if (Array.isArray(component.components)) collect(component.components);
      });
      collect(message.components);
      for (const attachment of message.attachments || []) blocks.push(`[Anexo: ${attachment.filename || attachment.url}]`);
      const author = message.author?.global_name || message.author?.username || 'Discord';
      return `[${message.timestamp || 'sem data'}] ${author}: ${blocks.join('\n').trim() || '[mensagem sem texto]'}`;
    });
    const transcript = [
      `Nex Pay · Ticket ${ticket.id}`,
      `Categoria: ${ticket.category || 'Geral'}`,
      `Aberto por: ${ticket.username} (${ticket.userId})`,
      `Canal: ${ticket.channelId}`,
      '',
      ...lines
    ].join('\n').slice(0, 500000);
    return { transcript, sha256: crypto.createHash('sha256').update(transcript).digest('hex'), messageCount: lines.length };
  }

  function logTicket(ticket, action, actorId, at = new Date().toISOString()) {
    if (!Array.isArray(instance.activityLogs)) instance.activityLogs = [];
    instance.activityLogs.unshift({ id: `${ticket.id}_${action.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, action, detail: `${ticket.username} · ${actorId}`, at });
    instance.activityLogs = instance.activityLogs.slice(0, 500);
    void sendTicketLog(ticket, action, actorId);
  }

  const ticketCloseTimers = new Map();
  const ticketDeleteRetries = new Map();
  async function deleteClosedTicketChannel(ticket) {
    try {
      await discord.apiRequest(token, 'DELETE', `/channels/${ticket.channelId}`);
    } catch (error) {
      if (error.status !== 404) {
        console.error(`[ticket-delete:${instance.id}] ${error.message}`);
        void sendTicketLog(ticket, 'Falha ao excluir canal do ticket', ticket.closedBy || ticket.userId);
        if (!ticketDeleteRetries.has(ticket.id)) {
          const retry = setTimeout(() => { ticketDeleteRetries.delete(ticket.id); void deleteClosedTicketChannel(ticket); }, 60000);
          retry.unref(); ticketDeleteRetries.set(ticket.id, retry);
        }
        return;
      }
    }
    ticket.channelDeletedAt = new Date().toISOString();
    delete ticket.channelDeletePending;
    store.save();
  }
  function scheduleTicketClose(ticket) {
    if (ticketCloseTimers.has(ticket.id)) return;
    const timer = setTimeout(async () => {
      ticketCloseTimers.delete(ticket.id);
      if (ticket.status !== 'closing') return;
      try {
        try {
          const transcript = await ticketTranscript(ticket);
          Object.assign(ticket, { transcript: transcript.transcript, transcriptSha256: transcript.sha256, transcriptMessageCount: transcript.messageCount });
        } catch (error) { ticket.transcriptError = txt(error.message, 240); }
        ticket.status = 'closed'; ticket.closedAt = new Date().toISOString();
        ticket.channelDeletePending = true;
        logTicket(ticket, 'Ticket encerrado', ticket.closedBy || ticket.userId, ticket.closedAt);
        store.save();
        try {
          const dm = await discord.apiRequest(token, 'POST', '/users/@me/channels', { recipient_id: ticket.userId });
          const sent = await discord.apiRequest(token, 'POST', `/channels/${dm.id}/messages`, ticketClosedDm(instance, ticket));
          ticket.feedbackDmChannelId = dm.id; ticket.feedbackDmMessageId = sent.id;
          delete ticket.feedbackDmError;
        } catch (error) {
          ticket.feedbackDmError = txt(error.message, 240);
          console.warn(`[ticket-dm:${instance.id}] ${error.message}`);
        }
        store.save();
        await deleteClosedTicketChannel(ticket);
      } catch (error) {
        console.error(`[ticket:${instance.id}] ${error.message}`);
        if (ticket.status === 'closing') { ticket.status = 'open'; store.save(); }
        void sendTicketLog(ticket, 'Falha ao finalizar ticket', ticket.closedBy || ticket.userId);
      }
    }, Math.max(0, Date.parse(ticket.closeAt || '') - Date.now()) || 0);
    timer.unref(); ticketCloseTimers.set(ticket.id, timer);
  }

  async function ticketComponent(interaction, customId) {
    const parts = customId.split(':');
    const action = parts[1];
    const ticketId = action === 'rate-ticket' ? parts[2] : parts.at(-1);
    const state = store.getState();
    const ticket = (state.tickets || []).find((entry) => entry.id === ticketId && entry.botInstanceId === instance.id &&
      (entry.channelId === interaction.channel_id || (action === 'rate-ticket' && !interaction.guild_id &&
        entry.feedbackDmChannelId === interaction.channel_id && entry.feedbackDmMessageId === interaction.message?.id)));
    if (!ticket) return interactionCallback(interaction, token, 4, { ...v2(container(text('🔒 Ticket não encontrado nesta instância.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
    const actorId = userIdOf(interaction);
    if (ticket.status === 'closing') return interactionCallback(interaction, token, 4, { content: '⏳ Este ticket está sendo encerrado.', flags: FLAGS_EPHEMERAL });
    const staffOnly = ['assume-ticket', 'assign-ticket', 'add-ticket-user', 'remove-ticket-user', 'priority-ticket'].includes(action);
    if (staffOnly && !isTicketStaff(interaction, instance)) {
      return interactionCallback(interaction, token, 4, { ...v2(container(text('⛔ Esta ação é exclusiva da equipe de suporte.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
    }
    if (action === 'rate-ticket') {
      const rating = Number(customId.split(':').at(-1));
      if (instance.settings?.ticketFeedbackEnabled === false || actorId !== ticket.userId || ticket.status !== 'closed' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
        return interactionCallback(interaction, token, 4, { ...v2(container(text('⭐ Só quem abriu o ticket pode avaliá-lo depois de encerrado.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
      }
      if (ticket.rating) return interactionCallback(interaction, token, 4, { content: 'Você já avaliou este atendimento.', flags: FLAGS_EPHEMERAL });
      ticket.rating = rating;
      ticket.ratedAt = new Date().toISOString();
      logTicket(ticket, 'Ticket avaliado', actorId, ticket.ratedAt);
      store.save();
      return interactionCallback(interaction, token, 4, { ...v2(container(text(`🙏 Obrigado pela avaliação de **${rating}/5 ⭐**.`))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
    }
    if (action === 'close-ticket') {
      if (ticket.status !== 'open' || !canManageTicket(interaction, ticket, instance)) {
        return interactionCallback(interaction, token, 4, { content: '🔒 Você não pode encerrar este ticket.', flags: FLAGS_EPHEMERAL });
      }
      ticket.status = 'closing';
      ticket.closedBy = actorId;
      ticket.closeAt = new Date(Date.now() + 10000).toISOString();
      ticket.closeMessageId = interaction.message?.id || ticket.messageId || null;
      store.save();
      scheduleTicketClose(ticket);
      return interactionCallback(interaction, token, 4, { content: '⏳ O ticket será encerrado em 10 segundos.', flags: FLAGS_EPHEMERAL });
    }
    if (action === 'reopen-ticket') {
      if (ticket.status !== 'closed' || !canManageTicket(interaction, ticket, instance)) return interactionCallback(interaction, token, 4, { ...v2(container(text('🔒 Só quem abriu o ticket ou a equipe pode reabri-lo.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
      await interactionCallback(interaction, token, 6);
      try {
        await discord.apiRequest(token, 'PUT', `/channels/${ticket.channelId}/permissions/${ticket.userId}`, { type: 1, allow: CUSTOMER_CHANNEL_PERMS, deny: '0' });
        for (const participantId of ticket.additionalUserIds || []) await discord.apiRequest(token, 'PUT', `/channels/${ticket.channelId}/permissions/${participantId}`, { type: 1, allow: CUSTOMER_CHANNEL_PERMS, deny: '0' }).catch(() => {});
        ticket.status = 'open';
        delete ticket.rating; delete ticket.ratedAt; delete ticket.closeAt;
        delete ticket.feedbackDmChannelId; delete ticket.feedbackDmMessageId; delete ticket.feedbackDmError;
        ticket.reopenedAt = new Date().toISOString();
        logTicket(ticket, 'Ticket reaberto', actorId, ticket.reopenedAt);
        store.save();
        const reopened = ticketMessage(instance, ticket, false);
        reopened.allowed_mentions = { parse: [], users: [ticket.userId], roles: /^\d{17,20}$/.test(String(instance.settings?.supportRoleId || '')) ? [String(instance.settings.supportRoleId)] : [] };
        return editOriginal(interaction, token, reopened);
      } catch (error) {
        return editOriginal(interaction, token, v2(container(text(`❌ Não consegui reabrir este ticket. (${txt(error.message, 300)})`))));
      }
    }
    if (action === 'assume-ticket') {
      if (ticket.status !== 'open') return interactionCallback(interaction, token, 4, { ...v2(container(text('🔒 Este ticket está encerrado.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
      ticket.assignedUserId = actorId;
      ticket.assignedAt = new Date().toISOString();
    } else if (action === 'assign-ticket') {
      const selectedId = String(interaction.data?.values?.[0] || '');
      if (!/^\d{17,20}$/.test(selectedId)) return interactionCallback(interaction, token, 4, { ...v2(container(text('👤 Selecione uma pessoa válida do servidor.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
      ticket.assignedUserId = selectedId;
      ticket.assignedAt = new Date().toISOString();
    } else if (action === 'add-ticket-user') {
      const selectedId = String(interaction.data?.values?.[0] || '');
      if (!/^\d{17,20}$/.test(selectedId) || selectedId === ticket.userId) return interactionCallback(interaction, token, 4, { ...v2(container(text('👥 Selecione outro participante válido.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
      await discord.apiRequest(token, 'PUT', `/channels/${ticket.channelId}/permissions/${selectedId}`, { type: 1, allow: CUSTOMER_CHANNEL_PERMS, deny: '0' });
      ticket.additionalUserIds ||= [];
      if (!ticket.additionalUserIds.includes(selectedId)) ticket.additionalUserIds.push(selectedId);
      ticket.additionalUserIds = ticket.additionalUserIds.slice(0, 20);
    } else if (action === 'remove-ticket-user') {
      const selectedId = String(interaction.data?.values?.[0] || '');
      if (!ticket.additionalUserIds?.includes(selectedId)) return interactionCallback(interaction, token, 4, { ...v2(container(text('👥 Essa pessoa não está na lista de participantes adicionais.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
      await discord.apiRequest(token, 'DELETE', `/channels/${ticket.channelId}/permissions/${selectedId}`);
      ticket.additionalUserIds = ticket.additionalUserIds.filter((id) => id !== selectedId);
    } else if (action === 'priority-ticket') {
      const value = String(interaction.data?.values?.[0] || '');
      if (!['low', 'normal', 'high', 'urgent'].includes(value)) return interactionCallback(interaction, token, 4, { ...v2(container(text('⚡ Prioridade inválida.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
      ticket.priority = value;
    }
    const labels = { 'assume-ticket': 'Ticket assumido', 'assign-ticket': 'Ticket atribuído', 'add-ticket-user': 'Participante adicionado', 'remove-ticket-user': 'Participante removido', 'priority-ticket': 'Prioridade do ticket atualizada' };
    logTicket(ticket, labels[action] || 'Ticket atualizado', actorId);
    store.save();
    const updated = ticketMessage(instance, ticket, false);
    updated.allowed_mentions = { parse: [], users: [ticket.userId], roles: /^\d{17,20}$/.test(String(instance.settings?.supportRoleId || '')) ? [String(instance.settings.supportRoleId)] : [] };
    return interactionCallback(interaction, token, 7, updated);
  }

  async function handleInteraction(interaction) {
    const receivedAt = Date.now();
    try {
      const localId = String(interaction.data?.custom_id || '');
      if (localId.startsWith('nexpay:local:')) return localPanel.handle(interaction, localId);
      if (interaction.type === 5 && String(interaction.data?.custom_id || '').startsWith('nexpay:pm:')) {
        return manageProduct(interaction, interaction.data.custom_id);
      }
      if (interaction.type === 5 && String(interaction.data?.custom_id || '').startsWith('nexpay:ps:')) {
        return handleSalesPublication(interaction, interaction.data.custom_id);
      }
      if (interaction.type === 5 && String(interaction.data?.custom_id || '').startsWith('nexpay:pd:')) {
        return panelCommands.handle(interaction, interaction.data.custom_id);
      }
      if (interaction.type === 5 && String(interaction.data?.custom_id || '').startsWith('nexpay:tp:')) {
        return ticketPanelAction(interaction, interaction.data.custom_id);
      }
      if (interaction.type === 5 && String(interaction.data?.custom_id || '').startsWith('nexpay:tt:')) {
        return ticketTypeAction(interaction, interaction.data.custom_id);
      }
      if (interaction.type === 5 && interaction.data?.custom_id === 'nexpay:hub:ticketsettings') {
        if (!productOwner(interaction)) return productDenied(interaction);
        const fields = Object.fromEntries((interaction.data.components || []).flatMap(r => r.components || []).map(c => [c.custom_id, String(c.value || '').trim()]));
        const feedback = String(fields.feedback || 'sim').toLowerCase();
        if ((fields.logChannel && !/^\d{17,20}$/.test(fields.logChannel)) || !['sim', 'não', 'nao'].includes(feedback)) {
          return interactionCallback(interaction, token, 4, { content: 'Informe um ID de canal válido e sim ou não para feedback.', flags: FLAGS_EPHEMERAL });
        }
        instance.settings ||= {};
        Object.assign(instance.settings, { ticketLogChannelId: fields.logChannel || '', ticketFeedbackEnabled: feedback === 'sim', ticketFeedbackMessage: fields.feedbackMessage || '' });
        store.save();
        return interactionCallback(interaction, token, 4, { content: '✅ Configurações de tickets salvas.', flags: FLAGS_EPHEMERAL });
      }
      if (interaction.type === 5 && interaction.data?.custom_id === 'nexpay:hub:settings') {
        if (!productOwner(interaction)) return productDenied(interaction);
        const fields = Object.fromEntries((interaction.data.components || []).flatMap(r => r.components || []).map(c => [c.custom_id, String(c.value || '').trim()]));
        if (!isInstanceOwner(interaction)) fields.guildId = String(instance.settings?.guildId || '');
        if (!fields.displayName || ['guildId', 'ticketCategoryId', 'supportRoleId'].some(k => fields[k] && !/^\d{17,20}$/.test(fields[k]))) {
          return productReply(interaction, v2(container(text('⚠️ Informe um nome e IDs válidos do Discord. Abra /painel para tentar novamente.'))));
        }
        const previousGuild = instance.settings?.guildId;
        instance.settings = { ...(instance.settings || {}), displayName: fields.displayName, guildId: fields.guildId, ticketCategoryId: fields.ticketCategoryId, supportRoleId: fields.supportRoleId, welcomeMessage: fields.welcomeMessage };
        if (previousGuild && previousGuild !== fields.guildId) {
          for (const key of ['ticketLogChannelId', 'salesLogChannelId', 'systemLogChannelId', 'welcomeChannelId', 'logGuildId']) delete instance.settings[key];
        }
        instance.activityLogs ||= [];
        instance.activityLogs.unshift({ id: crypto.randomBytes(8).toString('hex'), action: 'Configurações atualizadas', detail: fields.displayName, at: new Date().toISOString() });
        instance.activityLogs = instance.activityLogs.slice(0, 500);
        store.save();
        void sendDiscordLog(token, instance, 'system', instance.settings?.logGuildId, 'Configurações atualizadas', [
          { name: 'Loja', value: fields.displayName }, { name: 'Autor', value: '<@' + userIdOf(interaction) + '>' }
        ]);
        return productReply(interaction, v2(container(text('✅ Configurações da loja salvas.'))));
      }
      if (interaction.type === 2) {
        const command = interaction.data?.name;
        if (command === 'conectar') {
          if (!productOwner(interaction)) return productDenied(interaction);
          const channelId = String(interaction.data?.options?.find(o => o.name === 'canal')?.value || '');
          if (!/^\d{17,20}$/.test(channelId)) return interactionCallback(interaction, token, 4, { content: 'Selecione um canal de voz válido.', flags: FLAGS_EPHEMERAL });
          await interactionCallback(interaction, token, 5, { flags: FLAGS_EPHEMERAL });
          try {
            const channel = await discord.apiRequest(token, 'GET', '/channels/' + channelId);
            if (channel.type !== 2 || String(channel.guild_id) !== String(interaction.guild_id)) throw new Error('Canal inválido para este servidor.');
            await client.connectVoice(interaction.guild_id, channelId);
            return editOriginal(interaction, token, { content: '🔊 Bot conectado a <#' + channelId + '>.' });
          } catch (error) {
            return editOriginal(interaction, token, { content: '⚠️ Não foi possível conectar. Verifique as permissões de acesso e conexão do bot. ' + txt(error.message, 150) });
          }
        }
        if (command === 'criarpainel' || command === 'setpainel') return panelCommands.command(interaction, command);
        if (command === 'setproduto') return productOwner(interaction) ? productReply(interaction, productList()) : productDenied(interaction);
        if (command === 'ticket') return chooseTicketCategory(interaction);
        if (command === 'produto') return productOwner(interaction) ? productReply(interaction, productList()) : productDenied(interaction);
        if (command === 'ajuda') return interactionCallback(interaction, token, 4, { ...helpMessage(instance), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
        if (command === 'painel') {
          const areas = delegatedAreas(interaction, instance);
          if (!guildAccess.canManage(interaction) && areas.length) {
            const links = {
              products: ['setproduto', 'Produtos', '🛒'], panels: ['setpainel', 'Painéis', '🎛️'],
              tickets: ['tickets', 'Tickets', '🎫'], sales: ['pedidos', 'Pedidos', '🧾'], logs: ['logs', 'Logs', '📜']
            };
            return productReply(interaction, v2(container(text('# Central do servidor'),
              row(...areas.map(a => button('nexpay:hub:' + links[a][0], links[a][1], links[a][2], 1))))));
          }
          if (!guildAccess.canManage(interaction)) {
            return interactionCallback(interaction, token, 4, { ...v2(container(text('🔒 O painel desta instância só pode ser aberto pela conta proprietária.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
          }
          try {
            return await openManagement(interaction);
          } catch (error) {
            if (interaction.acknowledged || error.code === 10062 || error.code === 40060) throw error;
            console.error(`[central:${instance.id}] ${error.message}`);
            return interactionCallback(interaction, token, 4, { ...centralFallback(instance), flags: FLAGS_EPHEMERAL });
          }
        }
        const panelPages = {
          config: ['settings', '⚙️ Configurações', 'Ajuste o nome, servidor, tickets e preferências desta instância.'],
          estoque: ['stock', '📦 Estoque', 'Importe e acompanhe o estoque dos produtos.'],
          cupom: ['coupons', '🏷️ Cupons', 'Crie e gerencie os descontos disponíveis no checkout.'],
          pedidos: ['orders', '🧾 Pedidos', 'Consulte pedidos, pagamentos e estado das entregas.'],
          pagamentos: ['orders', '💳 Pagamentos', 'Consulte o estado dos pagamentos e pedidos desta loja.'],
          personalizar: ['settings', '🎨 Personalização', 'Altere o nome do bot e as configurações disponíveis.'],
          logs: ['activity', '📜 Logs', 'Consulte eventos de vendas, tickets e alterações da instância.']
        };
        if (panelPages[command]) {
          if (!productOwner(interaction)) {
            return interactionCallback(interaction, token, 4, { ...v2(container(text('🔒 Esta área é exclusiva do proprietário desta instância.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
          }
          const [page, label, description] = panelPages[command];
          const local = { stock: 'stock', coupons: 'coupons', orders: command === 'pagamentos' ? 'payments' : 'orders', activity: 'logs' }[page];
          if (local) return localPanel.handle(interaction, 'nexpay:local:' + local);
          if (page === 'settings') return interactionCallback(interaction, token, 9, centralSettingsForm(interaction));
        }
        if (command === 'vendas') {
          if (userIdOf(interaction) !== String(instance.ownerDiscordId)) {
            return interactionCallback(interaction, token, 4, { ...v2(container(text('🔒 Este resumo está disponível apenas para o proprietário da instância.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
          }
          const orders = (store.getState().orders || []).filter((order) => order.botInstanceId === instance.id && order.ownerDiscordId === instance.ownerDiscordId && !order.botPlan);
          const approved = orders.filter((order) => order.status === 'approved');
          const revenue = approved.reduce((sum, order) => sum + Number(order.amount || 0), 0);
          return productReply(interaction, v2(container(
            text('📊 **Resumo das vendas**'), separator(),
            text(`💰 Faturamento aprovado: **${money(revenue)}**\n✅ Vendas aprovadas: **${approved.length}**\n⏳ Pagamentos pendentes: **${orders.filter((order) => order.status === 'pending').length}**\n📦 Produtos cadastrados: **${activeProducts(instance).length}**`),
            row(button('nexpay:local:reports', 'Estatísticas', '📊'), button('nexpay:local:orders', 'Pedidos', '🧾'))
          )));
        }
        if (command === 'compras' || command === 'perfil') {
          const mine = userOrders(instance, userIdOf(interaction), store);
          const paid = mine.filter((order) => order.status === 'approved');
          const spent = paid.reduce((total, order) => total + Number(order.amount || 0), 0);
          if (command === 'perfil') {
            return interactionCallback(interaction, token, 4, { ...v2(container(
              text('👤 **Seu perfil nesta loja**'), separator(),
              text(`🛍️ Compras aprovadas: **${paid.length}**\n💰 Total gasto: **${money(spent)}**\n⏳ Pedidos pendentes: **${mine.filter((order) => order.status === 'pending').length}**`)
            )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
          }
          const recent = mine.slice(0, 8);
          return interactionCallback(interaction, token, 4, { ...v2(container(
            text('🛍️ **Suas compras nesta loja**'), separator(),
            text(recent.length ? recent.map((order) => `${order.status === 'approved' ? '✅' : order.status === 'pending' ? '⏳' : '📄'} **${txt(order.productName, 80)}** · ${money(order.amount)} · pedido ${txt(order.id, 45)}`).join('\n') : '📭 Você ainda não tem compras registradas nesta loja.')
          )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
        }
        if (command === 'pedido') {
          const orderId = String(interaction.data?.options?.find((option) => option.name === 'id')?.value || '');
          const order = (store.getState().orders || []).find((item) => item.id === orderId && item.botInstanceId === instance.id && item.ownerDiscordId === instance.ownerDiscordId && !item.botPlan);
          if (!order || (userIdOf(interaction) !== String(instance.ownerDiscordId) && String(order.customerDiscordId || '') !== userIdOf(interaction))) {
            return interactionCallback(interaction, token, 4, { ...v2(container(text('🔎 Não encontrei esse pedido na sua conta. Confira o ID e tente novamente.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
          }
          return interactionCallback(interaction, token, 4, { ...v2(container(
            text(`🧾 **Pedido ${txt(order.id, 80)}**`), separator(),
            text(`📦 Produto: **${txt(order.productName, 100)}**\n💵 Valor: **${money(order.amount)}**\n💳 Pagamento: **${order.status === 'approved' ? 'Aprovado' : order.status === 'pending' ? 'Pendente' : txt(order.status, 40)}**\n🚚 Entrega: **${txt(order.deliveryStatus || 'Aguardando pagamento', 50)}**\n🕒 Criado em: ${new Date(order.createdAt).toLocaleString('pt-BR')}`)
          )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
        }
        if (command === 'ranking') {
          const groups = new Map();
          for (const order of (store.getState().orders || [])) {
            if (order.botInstanceId !== instance.id || order.ownerDiscordId !== instance.ownerDiscordId || order.botPlan || order.status !== 'approved') continue;
            const key = String(order.customerDiscordId || order.customerEmail || order.id);
            const current = groups.get(key) || { name: txt(order.customerName || 'Cliente', 80), count: 0, total: 0 };
            current.count += 1;
            current.total += Number(order.amount || 0);
            groups.set(key, current);
          }
          const leaders = [...groups.values()].sort((a, b) => b.total - a.total).slice(0, 10);
          return interactionCallback(interaction, token, 4, { ...v2(container(
            text('🏆 **Clientes que mais compraram**'), separator(),
            text(leaders.length ? leaders.map((leader, index) => `${['🥇', '🥈', '🥉'][index] || '🏅'} **${index + 1}. ${leader.name}** · ${leader.count} compra(s) · ${money(leader.total)}`).join('\n') : '📭 O ranking aparece quando houver pagamentos confirmados.')
          )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
        }
        if (command === 'botinfo') {
          return interactionCallback(interaction, token, 4, { ...v2(container(
            text(`🤖 **${txt(instance.settings?.displayName || instance.planName || 'Bot de vendas', 80)}**`), separator(),
            text(`🔌 Conexão: **${instance.status === 'online' ? 'Online' : instance.status === 'starting' ? 'Conectando' : 'Offline'}**\n📦 Produtos ativos: **${activeProducts(instance).length}**\n🎫 Tickets: **${(store.getState().tickets || []).filter((ticket) => ticket.botInstanceId === instance.id).length}**\n💳 Plano: **${txt(instance.planName, 80)}**`)
          )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
        }
        if (command === 'ping') {
          return interactionCallback(interaction, token, 4, { ...v2(container(
            text('🏓 **Bot respondendo**'),
            text(`⚡ Evento processado em **${Date.now() - receivedAt} ms**.`)
          )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
        }
      }

      if (interaction.type === 3) {
        const customId = String(interaction.data?.custom_id || '');
        if (customId.startsWith('nexpay:tp:')) return ticketPanelAction(interaction, customId);
        if (customId.startsWith('nexpay:tt:')) return ticketTypeAction(interaction, customId);
        if (customId.startsWith('nexpay:recovery:')) {
          const [, , action, id] = customId.split(':');
          const records = store.getState().cartRecoveries || [];
          const record = records.find(r => r.id === id && r.botId === instance.id && r.buyerId === userIdOf(interaction));
          if (!record || action !== 'stop') return interactionCallback(interaction, token, 4, { content: 'Lembrete não encontrado.', flags: FLAGS_EPHEMERAL });
          for (const r of records) if (r.botId === instance.id && r.buyerId === record.buyerId) r.status = 'stopped';
          store.save();
          return interactionCallback(interaction, token, 4, { content: '🔕 Lembretes desativados.', flags: FLAGS_EPHEMERAL });
        }
        if (customId.startsWith('nexpay:hub:')) {
          if (!productOwner(interaction)) return productDenied(interaction);
          if (!isInstanceOwner(interaction) && !['home', 'setproduto', 'criarpainel', 'setpainel', 'tickets', 'createticket', 'ticketlist', 'ticketconfig', 'cupom', 'logs', 'estoque', 'pedidos', 'pagamentos', 'config', 'personalizar', 'voiceoff', 'health'].includes(customId.slice('nexpay:hub:'.length)))
            return productDenied(interaction);
          if (customId === 'nexpay:hub:home') {
            try { return await openManagement(interaction); }
            catch (error) {
              if (interaction.acknowledged || error.code === 10062 || error.code === 40060) throw error;
              console.error(`[central:${instance.id}] ${error.message}`);
              return interactionCallback(interaction, token, 4, { ...centralFallback(instance), flags: FLAGS_EPHEMERAL });
            }
          }
          const command = customId.slice('nexpay:hub:'.length);
          if (command === 'voiceoff') {
            const disconnected = client.disconnectVoice(String(interaction.guild_id));
            return interactionCallback(interaction, token, 4, { content: disconnected ? '🔇 Bot desconectado da voz.' : 'O bot não está em um canal de voz.', flags: FLAGS_EPHEMERAL });
          }
          if (command === 'health') {
            const health = require('../src/operations').botHealth(instance,
              (store.getState().tickets || []).filter(t => t.botInstanceId === instance.id),
              (store.getState().orders || []).filter(o => o.botInstanceId === instance.id && o.ownerDiscordId === instance.ownerDiscordId));
            const runtime = client.status();
            return interactionCallback(interaction, token, 4, { embeds: [{ title: 'Diagnóstico da instância', color: 0x20d990,
              description: 'Gateway: ' + (runtime.connected ? 'online' : 'offline') + '\nLatência: ' + (runtime.latencyMs == null ? 'indisponível' : runtime.latencyMs + ' ms') +
                '\n' + (health.alerts.map(a => '⚠️ ' + a.message).join('\n') || 'Nenhum alerta ativo.') }], flags: FLAGS_EPHEMERAL });
          }
          if (command === 'createticket') return ticketTypeAction(interaction, 'nexpay:tt:new');
          if (command === 'tickets') {
            const s = instance.settings || {};
            const tickets = (store.getState().tickets || []).filter(t => t.botInstanceId === instance.id);
            return productReply(interaction, v2(container(
              text('# 🎫 Central de tickets'),
              text(`📂 Categoria: ${s.ticketCategoryId ? '<#' + s.ticketCategoryId + '>' : 'Não definida'}\n👥 Cargo de suporte: ${s.supportRoleId ? '<@&' + s.supportRoleId + '>' : 'Não definido'}\n🟢 Abertos: **${tickets.filter(t => t.status === 'open').length}**\n🔒 Encerrados: **${tickets.filter(t => t.status === 'closed').length}**`),
              row(button('nexpay:tp:new', 'Criar painel de tickets', '➕', 3), button('nexpay:hub:ticketlist', 'Meus painéis', '🎫', 1), button('nexpay:tt:list:0', 'Meus tickets', '🎟️')),
              row(button('nexpay:hub:ticketconfig', 'Logs e feedback', '📋', 1))
            )));
          }
          if (command === 'ticketconfig') return interactionCallback(interaction, token, 9, ticketSettingsForm());
          if (command === 'ticketlist') {
            const panels = (instance.ticketPanels || []).slice(0, 25);
            return productReply(interaction, v2(container(text('# 🎫 Painéis de tickets'),
              text(panels.length ? 'Selecione um painel para editar ou publicar.' : 'Nenhum painel criado.'),
              ...(panels.length ? [row({ type: 3, custom_id: 'nexpay:tp:pick', placeholder: 'Selecionar painel', options: panels.map(p => ({ label: txt(p.title, 100), value: p.id })) })] : []),
              row(button('nexpay:tp:new', 'Criar painel', '➕', 3))
            )));
          }
          if (command === 'config') return interactionCallback(interaction, token, 9, centralSettingsForm(interaction));
          const allowed = ['setproduto', 'criarpainel', 'setpainel', 'vendas', 'estoque', 'pedidos', 'pagamentos', 'cupom', 'config', 'personalizar', 'logs'];
          if (!allowed.includes(command)) return productReply(interaction, v2(container(text('⚠️ Área inválida.'))));
          return handleInteraction({ ...interaction, type: 2, data: { name: command } });
        }
        if (customId.startsWith('nexpay:pd:')) return panelCommands.handle(interaction, customId);
        if (customId.startsWith('nexpay:ps:')) return handleSalesPublication(interaction, customId);
        if (customId.startsWith('nexpay:pm:')) return manageProduct(interaction, customId);
        if (customId === `nexpay:product:${instance.id}`) {
          const productId = interaction.data?.values?.[0];
          const product = activeProducts(instance).find((item) => item.id === productId);
          if (!product) return interactionCallback(interaction, token, 4, { ...v2(container(text('📦 Este produto não está mais disponível. Atualize a loja e tente novamente.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
          return interactionCallback(interaction, token, 4, { ...selectedProductResponse(instance, product), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
        }
        if (customId === `nexpay:help:${instance.id}`) return chooseTicketCategory(interaction);
        if (customId.startsWith(`nexpay:ticket-category:${instance.id}`)) {
          const index = Number(interaction.data?.values?.[0]);
          const categories = Array.isArray(instance.settings?.ticketCategories) && instance.settings.ticketCategories.length
            ? instance.settings.ticketCategories.slice(0, 25)
            : [{ name: 'Atendimento geral', categoryId: String(instance.settings?.ticketCategoryId || '') }];
          if (!Number.isInteger(index) || !categories[index]) return interactionCallback(interaction, token, 4, { ...v2(container(text('📂 Categoria inválida. Abra o atendimento novamente.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
          return interactionCallback(interaction, token, 7, { ...v2(container(
            text(`🎫 **${txt(categories[index].name, 100)}**`),
            text('🔒 O canal será privado para você e a equipe de suporte.'),
            row(button(`nexpay:create-ticket:${instance.id}:${index}`, '✅ Criar atendimento', '🎫', 3))
          )), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL });
        }
        if (customId.startsWith(`nexpay:create-ticket:${instance.id}:`)) return openTicket(interaction);
        if (customId.startsWith('nexpay:close-ticket:') || customId.startsWith('nexpay:reopen-ticket:') ||
            customId.startsWith('nexpay:assume-ticket:') || customId.startsWith('nexpay:assign-ticket:') ||
            customId.startsWith('nexpay:add-ticket-user:') || customId.startsWith('nexpay:remove-ticket-user:') ||
            customId.startsWith('nexpay:priority-ticket:') || customId.startsWith('nexpay:rate-ticket:')) {
          return ticketComponent(interaction, customId);
        }
      }
    } catch (error) {
      if (error.code === 10062 || error.code === 40060) return;
      console.error(`[interacao:${instance.id}] ${error.message}`);
      if (!interaction.acknowledged) {
        await interactionCallback(interaction, token, 4, { ...v2(container(text('❌ Ocorreu um erro ao processar esta ação. Tente novamente em instantes.'))), flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL }).catch(() => {});
      }
    }
  }

  const client = discord.createBot({
    token,
    memberEvents: Boolean(instance.settings?.welcomeChannelId),
    onMemberAdd: (member) => {
      const s = instance.settings || {};
      if (!s.welcomeChannelId || !s.welcomeMessage || String(member.guild_id) !== String(s.guildId) || member.user?.bot) return;
      const userId = String(member.user?.id || '');
      if (!/^\d{17,20}$/.test(userId)) return;
      const content = String(s.welcomeMessage).replaceAll('{usuario}', '<@' + userId + '>');
      void discord.apiRequest(token, 'POST', '/channels/' + s.welcomeChannelId + '/messages', {
        content, allowed_mentions: { parse: [], users: [userId] }
      }).catch(error => console.warn('[boas-vindas:' + instance.id + '] ' + error.message));
    },
    activityName: instance.settings?.displayName || '🛍️ Vendas pelo Discord',
    onReady: async (ready) => {
      instance.settings ||= {};
      const guilds = (ready.guilds || []).filter(g => /^\d{17,20}$/.test(String(g.id || '')));
      if (!instance.settings.guildId && guilds.length === 1) {
        instance.settings.guildId = String(guilds[0].id);
        store.save();
      }
      void guildAccess.refresh();
      for (const ticket of store.getState().tickets || []) {
        if (ticket.botInstanceId === instance.id && ticket.status === 'closing') scheduleTicketClose(ticket);
        if (ticket.botInstanceId === instance.id && ticket.channelDeletePending) void deleteClosedTicketChannel(ticket);
      }
      void customEmoji.syncApplicationEmojis(token, ready.user.id, instance, store.save)
        .then(() => console.log(`[bot:${instance.id}] Emojis personalizados sincronizados.`))
        .catch(error => console.error(`[bot:${instance.id}] Emojis: ${error.message}`));
      try {
        await syncCommands(token, ready.user.id, instance.settings?.guildId);
        console.log(`[bot:${instance.id}] 🛍️ Comandos de venda e tickets sincronizados.`);
      } catch (error) {
        console.error(`[bot:${instance.id}] Falha ao sincronizar comandos: ${error.message}`);
      }
      if (typeof onReady === 'function') onReady(ready);
    },
    onInteraction: (interaction) => {
      const allowedGuild = String(instance.settings?.guildId || '');
      if (!/^\d{17,20}$/.test(allowedGuild) || String(interaction.guild_id || '') !== allowedGuild) {
        void interactionCallback(interaction, token, 4, {
          content: 'Este bot funciona somente no servidor configurado pelo proprietário.',
          flags: FLAGS_EPHEMERAL
        }).catch(() => {});
        return;
      }
      void handleInteraction(interaction).catch(async error => {
        if (error.code === 10062 || error.code === 40060) {
          console.warn(`[interacao:${instance.id}] Interação expirada ou já respondida.`);
          return;
        }
        console.error(`[interacao:${instance.id}] ${error.message}`);
        if (interaction.acknowledged) return;
        await interactionCallback(interaction, token, 4, {
          ...v2(container(text('❌ Não foi possível abrir esta opção. Tente novamente.'))),
          flags: FLAGS_COMPONENTS_V2 | FLAGS_EPHEMERAL
        }).catch(() => {});
      });
    }
  });
  return client;
}

module.exports = { createSalesInstance };
