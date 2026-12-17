(() => {
  'use strict';
  const botId = new URLSearchParams(location.search).get('id');
  if (!botId) return;
  const base = '/api/my-bots/' + encodeURIComponent(botId);
  const section = document.querySelector('[data-view="panels"]');
  const host = document.querySelector('#salesPanelRows');
  const productsPage = document.querySelector('[data-view="products"]');
  let panels = [], publications = [], products = [], bot = {};
  const el = (tag, text, attrs = {}) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    return node;
  };
  const button = (label, fn) => {
    const node = el('button', label, { type: 'button', class: 'button' });
    node.addEventListener('click', fn); return node;
  };
  async function api(path, method = 'GET', body) {
    const response = await fetch(base + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Falha ao salvar.');
    return data;
  }
  const money = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const stock = p => p.stockMode !== 'finite' ? 'Ilimitado' : (p.stockItems || []).filter(x => x.status === 'available').length;
  const dialog = el('dialog', null, { class: 'editor salesEditor' });
  document.body.append(dialog);
  function showDialog(content) {
    dialog.replaceChildren(content);
    if (!dialog.open) dialog.showModal();
  }
  function message(error) { window.alert(error.message || String(error)); }
  async function load() {
    try {
      const [data, catalog, info] = await Promise.all([api('/sales-panels'), api('/products'), api('')]);
      panels = data.rows; publications = data.publications; products = catalog.rows; bot = info.bot;
      render();
    } catch (error) { host.textContent = error.message; }
  }
  function publicationLinks(kind, id) {
    const list = el('div', null, { class: 'publicationLinks' });
    const groups = new Map();
    publications.filter(p => p.kind === kind && p.targetId === id).forEach(p => {
      const key = p.guildId + '/' + p.channelId;
      const group = groups.get(key) || new Map();
      group.set(p.messageId, p); groups.set(key, group);
    });
    for (const group of groups.values()) {
      const entries = [...group.values()], first = entries.find(p => !p.missing) || entries[0];
      const details = el('details', null, { class: 'publicationGroup' });
      details.append(el('summary', 'Canal ' + first.channelId + ' · ' + entries.length + ' publicação(ões)'));
      entries.forEach((p, index) => {
        const line = el('div', null, { class: 'statusText' });
        if (p.missing) line.append('Publicação ' + (index + 1) + ' · Mensagem apagada');
        else line.append(el('a', 'Abrir publicação ' + (index + 1), { href: 'https://discord.com/channels/' + p.guildId + '/' + p.channelId + '/' + p.messageId, target: '_blank', rel: 'noopener' }));
        if (p.error && !p.missing) line.append(el('span', ' · Atualização falhou', { title: String(p.error) }));
        details.append(line);
      });
      if (entries.every(p => p.missing)) details.append(button('Republicar', () => publish(kind, id)));
      list.append(details);
    }
    return list;
  }
  function publish(kind, id) {
    const form = el('form', null, { class: 'editorBody' });
    form.append(el('h2', 'Publicar no Discord'));
    const target = kind === 'panel' ? panels.find(p => p.id === id) : products.find(p => p.id === id);
    const guild = el('select', null, { class: 'control', required: '' });
    const channel = el('select', null, { class: 'control', required: '' });
    form.append(el('p', 'Servidor'), guild, el('p', 'Canal de publicação'), channel);
    const error = el('p', '', { class: 'statusText' });
    const submit = el('button', 'Publicar', { type: 'submit', class: 'button primary', disabled: '' });
    form.append(error, button('Cancelar', () => dialog.close()), submit);
    form.addEventListener('submit', async e => {
      e.preventDefault(); submit.disabled = true;
      try { await api('/sales-publications', 'POST', { kind, targetId: id, guildId: guild.value, channelId: channel.value }); dialog.close(); await load(); }
      catch (err) { error.textContent = err.message; } finally { submit.disabled = false; }
    });
    showDialog(form);
    async function loadChannels() {
      channel.replaceChildren(el('option', 'Selecione o canal', { value: '' }));
      submit.disabled = true;
      if (!guild.value) return;
      try {
        const data = await api('/discord-channels?guildId=' + encodeURIComponent(guild.value));
        data.channels.forEach(c => channel.append(el('option', '#' + c.name, { value: c.id })));
        channel.value = target?.channelId || target?.publishChannelId || '';
        submit.disabled = !channel.value;
      } catch (err) { error.textContent = err.message; }
    }
    channel.addEventListener('change', () => { submit.disabled = !channel.value; });
    guild.addEventListener('change', loadChannels);
    api('/discord-channels').then(data => {
      guild.replaceChildren(el('option', 'Selecione o servidor', { value: '' }));
      data.guilds.forEach(g => guild.append(el('option', g.name, { value: g.id })));
      guild.value = bot.settings?.guildId || (data.guilds.length === 1 ? data.guilds[0].id : '');
      return loadChannels();
    }).catch(err => { error.textContent = err.message; });
  }
  function render() {
    host.replaceChildren();
    if (!panels.length) host.append(el('p', 'Nenhum painel criado.'));
    panels.forEach(panel => {
      const item = el('article', null, { class: 'listRow' });
      const info = el('div'); info.append(el('b', panel.name), el('small', (panel.productIds || []).length + ' produtos'), publicationLinks('panel', panel.id));
      const actions = el('div', null, { class: 'headerActions' });
      actions.append(button('Editar', () => edit(panel)), button('Publicar', () => publish('panel', panel.id)), button('Duplicar', () => edit(panel, true)), button('Excluir', async () => {
        if (!confirm('Excluir este painel? Os produtos serão preservados.')) return;
        try { await api('/sales-panels/' + encodeURIComponent(panel.id), 'DELETE'); await load(); } catch (err) { message(err); }
      }));
      item.append(info, actions); host.append(item);
    });
    const individual = document.querySelector('#individualPublications');
    individual.replaceChildren(el('h3', 'Publicações individuais'));
    const select = el('select', null, { class: 'control' });
    select.append(el('option', products.length ? 'Selecione um produto' : 'Nenhum produto disponível', { value: '' }));
    products.forEach(p => select.append(el('option', p.name, { value: p.id })));
    const action = button('Publicar produto', () => publish('product', select.value)); action.disabled = !products.length;
    action.disabled = true;
    select.addEventListener('change', () => { action.disabled = !select.value; });
    const controls = el('div', null, { class: 'publicationControls' });
    controls.append(select, action); individual.append(controls);
    const groups = el('div', null, { class: 'publicationGroups' });
    products.forEach(p => {
      const links = publicationLinks('product', p.id);
      if (!links.children.length) return;
      const group = el('div', null, { class: 'publicationGroup' });
      group.append(el('b', p.name), links);
      groups.append(group);
    });
    if (groups.children.length) individual.append(groups);
  }
  function edit(panel = {}, duplicate = false) {
    const form = el('form', null, { class: 'editorBody panelEditor' });
    const heading = el('div', null, { class: 'panelEditorHeading' });
    heading.append(el('h2', duplicate ? 'Duplicar painel' : panel.id ? 'Editar painel' : 'Criar painel'),
      el('p', 'Personalize a mensagem e escolha os produtos exibidos no Discord.'));
    const layout = el('div', null, { class: 'panelEditorLayout' });
    const settings = el('div', null, { class: 'panelEditorSettings' });
    const details = el('div', null, { class: 'panelFieldGrid' });
    const media = el('div', null, { class: 'panelFieldGrid' });
    settings.append(el('h3', 'Informações do painel'), details, el('h3', 'Aparência e publicação'), media);
    layout.append(settings);
    form.append(heading, layout);
    const fields = {};
    const definitions = [['name','Nome'],['title','Título'],['description','Descrição'],['color','Cor'],['banner','Banner URL'],['thumbnail','Thumbnail URL'],['footer','Rodapé'],['placeholder','Texto do menu'],['channelId','Canal padrão (Discord ID)']];
    definitions.forEach(([key, label]) => {
      const wrap = el('label', label, { class: 'field' });
      const input = el(key === 'description' ? 'textarea' : 'input');
      input.value = panel[key] || (key === 'color' ? '#20d990' : key === 'placeholder' ? 'Selecione um produto para comprar' : '');
      input.className = 'control';
      if (key === 'color') input.type = 'color';
      if (key === 'banner' || key === 'thumbnail') input.placeholder = 'https://...';
      fields[key] = input; wrap.append(input);
      (['name','title','description','footer','placeholder'].includes(key) ? details : media).append(wrap);
    });
    if (duplicate) { fields.name.value += ' (cópia)'; fields.title.value += ' (cópia)'; }
    let ids = [...(panel.productIds || [])];
    const picker = el('select', null, { class: 'control' });
    const chosen = el('div');
    const preview = el('div', null, { class: 'panelPreview' });
    const previewColumn = el('aside', null, { class: 'panelPreviewColumn' });
    const productsArea = el('div', null, { class: 'panelProductsArea' });
    settings.append(productsArea);
    layout.append(previewColumn); previewColumn.append(preview);
    const read = () => ({ ...Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value])), productIds: ids, guildId: bot.settings?.guildId || '' });
    function refresh() {
      picker.replaceChildren(el('option', 'Escolher produto', { value: '' }));
      products.filter(p => !ids.includes(p.id)).forEach(p => picker.append(el('option', p.name, { value: p.id })));
      chosen.replaceChildren();
      ids.forEach((id, index) => {
        const line = el('div', null, { class: 'listRow' });
        line.append(el('span', products.find(p => p.id === id)?.name || 'Produto removido'));
        const actions = el('div', null, { class: 'headerActions' });
        actions.append(button('↑', () => { if (index) { [ids[index-1], ids[index]] = [ids[index], ids[index-1]]; refresh(); } }),
          button('↓', () => { if (index < ids.length-1) { [ids[index+1], ids[index]] = [ids[index], ids[index+1]]; refresh(); } }),
          button('Remover', () => { ids = ids.filter(x => x !== id); refresh(); }));
        line.append(actions); chosen.append(line);
      });
      const data = read(); preview.replaceChildren(el('h3', 'Prévia'), el('b', data.title || data.name || 'Título do painel'), el('p', data.description || ''));
      if (/^#[0-9a-f]{6}$/i.test(data.color)) preview.style.borderLeft = '4px solid ' + data.color;
      for (const url of [data.thumbnail, data.banner]) {
        try { const parsed = new URL(url); if (['https:', 'http:'].includes(parsed.protocol)) preview.append(el('img', null, { src: parsed.href, alt: 'Imagem da prévia', style: 'max-width:100%;max-height:120px;object-fit:contain' })); } catch {}
      }
      const menu = el('select', null, { class: 'control', disabled: '' });
      menu.append(el('option', data.placeholder || 'Selecione um produto para comprar'));
      ids.slice(0,25).forEach(id => { const p = products.find(x => x.id === id); if (p) menu.append(el('option', (p.emoji ? p.emoji + ' ' : '') + p.name + ' · ' + money(p.price) + ' | Estoque: ' + stock(p))); });
      preview.append(menu);
      if (ids.length > 25) preview.append(el('small', ' Página 1 de ' + Math.ceil(ids.length / 25)));
      if (data.footer) preview.append(el('small', data.footer));
    }
    form.addEventListener('input', e => { if (Object.values(fields).includes(e.target)) refresh(); });
    const pickerRow = el('div', null, { class: 'publicationControls' });
    pickerRow.append(picker, button('Adicionar', () => { if (picker.value && !ids.includes(picker.value)) { ids.push(picker.value); refresh(); } }));
    productsArea.append(el('h3', 'Produtos na ordem de exibição'), pickerRow, chosen);
    const error = el('p', '', { class: 'statusText' });
    const save = el('button', 'Salvar painel', { class: 'button primary', type: 'submit' });
    const footer = el('div', null, { class: 'panelEditorFooter' });
    footer.append(error, button('Cancelar', () => dialog.close()), save);
    form.append(footer);
    form.addEventListener('submit', async e => {
      e.preventDefault(); save.disabled = true;
      try { await api('/sales-panels' + (panel.id && !duplicate ? '/' + encodeURIComponent(panel.id) : ''), panel.id && !duplicate ? 'PUT' : 'POST', read()); dialog.close(); await load(); }
      catch (err) { error.textContent = err.message; } finally { save.disabled = false; }
    });
    refresh(); showDialog(form);
  }
  const individual = el('div', null, { id: 'individualPublications', class: 'surface cardPad' });
  productsPage.append(individual);
  document.querySelector('#newSalesPanel').addEventListener('click', () => edit());
  document.querySelector('#productsHost').addEventListener('click', e => {
    const action = e.target.closest('[data-action="publish"]');
    const product = action?.closest('[data-product]');
    if (!product) return;
    e.preventDefault(); e.stopImmediatePropagation();
    publish('product', product.dataset.product);
  }, true);
  document.querySelector('#sideNav').addEventListener('click', e => { if (e.target.closest('[data-page="panels"],[data-page="products"]')) void load(); });
  document.querySelector('#orderRows')?.addEventListener('click', async e => {
    const row = e.target.closest('[data-order]');
    if (!row) return;
    const orderId = row.dataset.order;
    try {
      const data = await api('/orders');
      const order = (data.rows || []).find(o => o.id === orderId);
      const details = document.querySelector('#orderDetails');
      if (!order || order.status !== 'approved' || ['delivered', 'sending'].includes(order.deliveryStatus) || !document.querySelector('#orderDialog')?.open || details.querySelector('[data-manual-delivery]')) return;
      const deliver = button('Enviar entrega manual', async () => {
        const messageText = prompt('Mensagem ou conteúdo a enviar ao comprador pelo Discord');
        if (!messageText?.trim()) return;
        deliver.disabled = true;
        try { await api('/orders/' + encodeURIComponent(orderId) + '/deliver', 'POST', { message: messageText }); deliver.textContent = 'Entrega enviada'; }
        catch (err) { message(err); deliver.disabled = false; }
      });
      deliver.dataset.manualDelivery = 'true'; details.append(deliver);
    } catch (err) { console.error(err); }
  });
  setInterval(async () => {
    if (document.hidden || dialog.open || document.querySelector('dialog[open]')) return;
    try {
      const [next, catalog] = await Promise.all([api('/sales-panels'), api('/products')]);
      if (JSON.stringify(catalog.rows) !== JSON.stringify(products)) {
        window.dispatchEvent(new Event('nexpay:catalog-refresh'));
        products = catalog.rows; render();
      }
      if (JSON.stringify(next.rows) !== JSON.stringify(panels) || JSON.stringify(next.publications) !== JSON.stringify(publications)) {
        panels = next.rows; publications = next.publications; render();
      }
    } catch { /* A próxima atualização tenta novamente. */ }
  }, 15000);
  void load();
})();
