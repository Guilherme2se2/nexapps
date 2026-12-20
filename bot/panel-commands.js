'use strict';

const crypto = require('crypto');
const panels = require('../src/discord-sales-panels');

function createPanelCommands({ instance, token, store, callback, reply, v2, container, text, row, button, editOriginal, canManage }) {
  const owner = canManage || (i => String(i.member?.user?.id || i.user?.id || '') === String(instance.ownerDiscordId));
  const denied = i => reply(i, v2(container(text('🔒 Apenas o proprietário pode gerenciar painéis.'))));
  const input = (id, label, value, style = 1, max_length = 100, required = false) => ({
    type: 1, components: [{ type: 4, custom_id: id, label, style, max_length, required, ...(value ? { value: String(value).slice(0, max_length) } : {}) }]
  });
  const fieldsOf = i => Object.fromEntries((i.data?.components || []).flatMap(r => r.components || []).map(c => [c.custom_id, c.value]));
  const truncate = (s, n) => String(s || '').slice(0, n);
  function form(draft, appearance = false) {
    return {
      custom_id: 'nexpay:pd:' + (appearance ? 'appearance' : 'form') + ':' + (draft?.id || 'new'),
      title: appearance ? 'Aparência do painel' : draft ? 'Editar painel' : 'Criar painel',
      components: appearance ? [
        input('color', 'Cor hexadecimal', draft?.color || '#20d990', 1, 7, true),
        input('banner', 'Banner URL', draft?.banner, 1, 1000),
        input('thumbnail', 'Thumbnail URL', draft?.thumbnail, 1, 1000),
        input('footer', 'Rodapé', draft?.footer, 1, 200),
        input('placeholder', 'Texto do menu', draft?.placeholder, 1, 100, true)
      ] : [
        input('name', 'Nome do painel', draft?.name, 1, 100, true),
        input('title', 'Título da embed', draft?.title, 1, 100),
        input('description', 'Descrição', draft?.description, 2, 1000)
      ]
    };
  }
  function detailsForm(draft) {
    return {
      custom_id: 'nexpay:pd:detailsform:' + draft.id,
      title: 'Dados do painel',
      components: [
        input('name', 'Nome do painel', draft.name, 1, 100, true),
        input('description', 'Descrição do painel', draft.description, 2, 1000, true),
        input('banner', 'URL da foto do painel', draft.banner, 1, 1000)
      ]
    };
  }
  function drafts() {
    instance.panelDrafts ||= {};
    for (const [id, d] of Object.entries(instance.panelDrafts)) {
      if (!d.panelId && Date.now() - Date.parse(d.updatedAt || '') > 86400000) delete instance.panelDrafts[id];
    }
    return instance.panelDrafts;
  }
  function newDraft(panel) {
    const id = 'd' + crypto.randomBytes(6).toString('hex');
    const draft = { ...(panel || {}), id, panelId: panel?.id || null, productIds: [...(panel?.productIds || [])],
      detailsConfigured: Boolean(panel), updatedAt: new Date().toISOString() };
    drafts()[id] = draft; store.save(); return draft;
  }
  function view(draft, page = 0) {
    const products = instance.products || [];
    const pages = Math.max(1, Math.ceil(products.length / 25));
    page = Math.max(0, Math.min(pages - 1, page));
    const components = [
      text('# 🛒 ' + truncate(draft.name || 'Painel de vendas', 100)),
      text('📦 **' + new Set(draft.productIds).size + ' produto(s) selecionado(s)** · Mínimo de 2 · Página ' + (page + 1) + '/' + pages),
      text(draft.productIds.length ? truncate(draft.productIds.map(id => products.find(p => p.id === id)?.name || 'Produto removido').join(' · '), 1600) : 'Selecione pelo menos dois produtos.')
    ];
    if (draft.recovered) components.push(text('⚠️ Rascunho recuperado. Confira os produtos e os dados antes de salvar.'));
    if (draft.notice) components.push(text('⚠️ ' + draft.notice));
    const visible = products.slice(page * 25, (page + 1) * 25);
    const visibleIds = new Set(visible.map(p => p.id));
    const selectedOutsidePage = new Set(draft.productIds.filter(id => !visibleIds.has(id) && products.some(p => p.id === id))).size;
    const minimumOnPage = Math.min(visible.length, Math.max(0, 2 - selectedOutsidePage));
    if (visible.length) components.push(row({
      type: 3, custom_id: 'nexpay:pd:select:' + draft.id + ':' + page,
      placeholder: 'Selecionar produtos · mínimo de 2 no painel', min_values: minimumOnPage, max_values: visible.length,
      options: visible.map(p => ({ label: truncate(p.name, 100), value: p.id, default: draft.productIds.includes(p.id), emoji: panels.emoji(p.emoji) || { name: '📦' } }))
    }));
    const actions = [
      { label: 'Nome, descrição e foto', value: 'details', emoji: { name: '✏️' } },
      { label: 'Aparência', value: 'style', emoji: { name: '🎨' } }
    ];
    if (new Set(draft.productIds.filter(id => products.some(p => p.id === id))).size >= 2 && draft.detailsConfigured) {
      actions.push({ label: 'Salvar painel', value: 'save', emoji: { name: '💾' } });
    }
    if (draft.panelId) actions.push({ label: 'Escolher canal para postar', value: 'publish', emoji: { name: '📢' } });
    if (page > 0) actions.push({ label: 'Página anterior', value: 'prev', emoji: { name: '◀️' } });
    if (page + 1 < pages) actions.push({ label: 'Próxima página', value: 'next', emoji: { name: '▶️' } });
    components.push(row({ type: 3, custom_id: 'nexpay:pd:actions:' + draft.id + ':' + page,
      placeholder: 'Ações do painel', options: actions }));
    return { ...v2(container(...components)), panelPreview: draft };
  }
  function list(page = 0) {
    const all = instance.salesPanels || [];
    const pages = Math.max(1, Math.ceil(all.length / 25));
    page = Math.max(0, Math.min(pages - 1, page));
    const parts = [text('# 📋 Painéis de vendas'), text('Página ' + (page + 1) + '/' + pages)];
    const visible = all.slice(page * 25, (page + 1) * 25);
    if (visible.length) parts.push(row({ type: 3, custom_id: 'nexpay:pd:panels:' + page, placeholder: 'Escolher painel', options: visible.map(p => ({ label: truncate(p.name, 100), value: p.id })) }));
    else parts.push(text('Nenhum painel criado. Abra /painel e escolha Criar painel de vendas.'));
    const controls = [];
    if (page > 0) controls.push(button('nexpay:pd:list:' + (page - 1), 'Anterior', '◀️'));
    if (page + 1 < pages) controls.push(button('nexpay:pd:list:' + (page + 1), 'Próxima', '▶️'));
    if (controls.length) parts.push(row(...controls));
    return v2(container(...parts));
  }
  function saveDraft(draft) {
    const validIds = new Set((instance.products || []).map(p => p.id));
    if (new Set(draft.productIds.filter(id => validIds.has(id))).size < 2) {
      return 'Selecione pelo menos dois produtos válidos.';
    }
    const existing = (instance.salesPanels || []).find(p => p.id === draft.panelId || p.draftId === draft.id);
    const input = panels.panelInput(draft, instance, existing || {});
    if (input.error) return input.error;
    delete draft.notice;
    if (existing) {
      Object.assign(existing, input, { id: existing.id, draftId: draft.id });
      draft.panelId = existing.id;
    } else {
      const panelId = 'pnl_' + crypto.randomBytes(5).toString('hex');
      const { id: _draftId, panelId: _panelId, ...data } = input;
      (instance.salesPanels ||= []).push({ ...data, id: panelId, draftId: draft.id, createdAt: new Date().toISOString() });
      draft.panelId = panelId;
    }
    delete draft.recovered;
    store.save();
    return null;
  }
  async function command(i, name) {
    if (!owner(i)) return denied(i);
    if (name === 'criarpainel') {
      const draft = newDraft();
      Object.assign(draft, { name: 'Painel de vendas', title: 'Painel de vendas', color: '#20d990', placeholder: 'Selecione um produto para comprar' });
      store.save();
      return reply(i, view(draft));
    }
    if (name === 'setpainel') return reply(i, list());
    return null;
  }
  async function handle(i, customId) {
    if (!owner(i)) return denied(i);
    const [, , action, id, pageValue] = customId.split(':');
    if (action === 'list') return reply(i, list(Number(id) || 0), 7);
    if (action === 'panels') {
      const panel = (instance.salesPanels || []).find(p => p.id === i.data?.values?.[0]);
      return panel ? reply(i, view(newDraft(panel)), 7) : reply(i, list());
    }
    if (action === 'form' && id === 'new') {
      const fields = fieldsOf(i);
      if (String(fields.name || '').trim().length < 2) return reply(i, v2(container(text('⚠️ Informe um nome válido. Abra /painel novamente.'))));
      const draft = newDraft();
      Object.assign(draft, fields, { title: fields.title || fields.name, color: '#20d990', placeholder: 'Selecione um produto para comprar' });
      store.save(); return reply(i, view(draft));
    }
    let draft = drafts()[id];
    if (!draft) {
      if (!/^d[a-f0-9]{12}$/.test(id || '')) return reply(i, v2(container(text('⚠️ Painel inválido. Abra a central novamente.'))));
      const saved = (instance.salesPanels || []).find(p => p.draftId === id);
      draft = saved
        ? { ...saved, id, panelId: saved.id, productIds: [...(saved.productIds || [])] }
        : { id, panelId: null, name: 'Painel de vendas', title: 'Painel de vendas', color: '#20d990',
          placeholder: 'Selecione um produto para comprar', productIds: [], recovered: true };
      draft.updatedAt = new Date().toISOString();
      instance.panelDrafts[id] = draft;
      store.save();
    }
    draft.updatedAt = new Date().toISOString();
    if (action === 'actions' && i.type === 3) {
      const choice = String(i.data?.values?.[0] || '');
      const page = Number(pageValue) || 0;
      if (choice === 'prev' || choice === 'next') return reply(i, view(draft, page + (choice === 'next' ? 1 : -1)), 7);
      if (['details', 'style', 'save', 'publish'].includes(choice)) return handle(i, 'nexpay:pd:' + choice + ':' + id);
      return reply(i, view(draft, page), 7);
    }
    if (action === 'page') return reply(i, view(draft, Number(pageValue) || 0), 7);
    if (action === 'select') {
      const page = Number(pageValue) || 0;
      const visible = (instance.products || []).slice(page * 25, (page + 1) * 25).map(p => p.id);
      const selected = (i.data?.values || []).filter(pid => visible.includes(pid));
      draft.productIds = [...draft.productIds.filter(pid => !visible.includes(pid)), ...selected];
      store.save();
      if (new Set(draft.productIds).size >= 2 && !draft.detailsConfigured) {
        draft.selectionPage = page;
        store.save();
        return callback(i, token, 9, detailsForm(draft));
      }
      return reply(i, view(draft, page), 7);
    }
    if (action === 'details') return callback(i, token, 9, detailsForm(draft));
    if (action === 'detailsform' && i.type === 5) {
      const fields = fieldsOf(i);
      const name = String(fields.name || '').trim();
      const description = String(fields.description || '').trim();
      const banner = String(fields.banner || '').trim();
      let validBanner = true;
      if (banner) {
        try { validBanner = ['http:', 'https:'].includes(new URL(banner).protocol); }
        catch { validBanner = false; }
      }
      if (name.length < 2 || !description || !validBanner) {
        draft.notice = 'Confira o nome, a descrição e a URL da foto.';
        store.save(); return reply(i, view(draft, draft.selectionPage || 0), i.message ? 7 : 4);
      }
      Object.assign(draft, { name, title: name, description, banner, detailsConfigured: true });
      delete draft.notice;
      const error = saveDraft(draft);
      if (error) draft.notice = error;
      store.save();
      return reply(i, view(draft, draft.selectionPage || 0), i.message ? 7 : 4);
    }
    if (action === 'edit' || action === 'style') return callback(i, token, 9, form(draft, action === 'style'));
    if (action === 'name' || action === 'description') {
      const isName = action === 'name';
      return callback(i, token, 9, { custom_id: 'nexpay:pd:fieldform:' + id + ':' + action,
        title: isName ? 'Nome do painel' : 'Descrição do painel',
        components: [input(action, isName ? 'Nome do painel' : 'Descrição', draft[action], isName ? 1 : 2, isName ? 100 : 1000, isName)] });
    }
    if (action === 'fieldform' && i.type === 5 && ['name', 'description'].includes(pageValue)) {
      const value = String(fieldsOf(i)[pageValue] || '').trim();
      if (pageValue === 'name' && value.length < 2) return reply(i, view(draft));
      draft[pageValue] = value;
      if (pageValue === 'name' && (!draft.title || draft.title === 'Painel de vendas')) draft.title = value;
      store.save(); return reply(i, view(draft));
    }
    if (action === 'photo') return callback(i, token, 9, {
      custom_id: 'nexpay:pd:photoform:' + id, title: 'Foto do painel',
      components: [input('banner', 'URL da foto', draft.banner, 1, 1000)]
    });
    if (action === 'photoform' && i.type === 5) {
      const banner = String(fieldsOf(i).banner || '').trim();
      if (banner) {
        try { if (!['https:', 'http:'].includes(new URL(banner).protocol)) throw Error(); }
        catch { return reply(i, v2(container(text('⚠️ Informe uma URL de imagem HTTP ou HTTPS válida.')))); }
      }
      draft.banner = banner; store.save(); return reply(i, view(draft));
    }
    if (action === 'form' || action === 'appearance') {
      Object.assign(draft, fieldsOf(i)); store.save(); return reply(i, view(draft));
    }
    if (action === 'save') {
      if (!draft.detailsConfigured) return callback(i, token, 9, detailsForm(draft));
      const error = saveDraft(draft);
      if (error) { draft.notice = error; store.save(); }
      return reply(i, view(draft), 7);
    }
    if (action === 'back') return reply(i, view(draft), 7);
    if (action === 'publish') {
      if (!i.guild_id || (instance.settings?.guildId && instance.settings.guildId !== i.guild_id)) return reply(i, v2(container(text('🔒 Abra no servidor permitido.'))));
      return reply(i, v2(container(text('📢 Escolha o canal para postar o painel.'), row({ type: 8, custom_id: 'nexpay:pd:channel:' + id, placeholder: 'Escolher canal', channel_types: [0, 5], min_values: 1, max_values: 1 }))));
    }
    if (action === 'channel') {
      const channel = String(i.data?.values?.[0] || '');
      if (!draft.panelId || !i.guild_id || !/^\d{17,20}$/.test(channel)) return reply(i, v2(container(text('⚠️ Canal inválido.'))));
      await callback(i, token, 5, { flags: 64 });
      try {
        await panels.publish(instance, token, 'panel', draft.panelId, i.guild_id, channel);
        store.save(); return editOriginal(i, token, v2(container(text('✅ Painel publicado em <#' + channel + '>.' ))));
      } catch (error) { return editOriginal(i, token, v2(container(text('❌ ' + truncate(error.message, 300))))); }
    }
  }
  return { command, handle };
}
module.exports = { createPanelCommands };
