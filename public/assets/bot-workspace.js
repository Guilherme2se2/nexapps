(() => {
  'use strict';
  const botId = new URLSearchParams(location.search).get('id');
  if (!botId) return;
  const base = '/api/my-bots/' + encodeURIComponent(botId);
  const make = (tag, value, className) => {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    if (className) node.className = className;
    return node;
  };
  async function api(path, method = 'GET', body) {
    const response = await fetch(base + path, { method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || 'Falha na solicitação.');
    return data;
  }
  function button(label, fn, primary = false) {
    const b = make('button', label, 'button' + (primary ? ' primary' : ''));
    b.type = 'button';
    b.addEventListener('click', async () => {
      b.disabled = true;
      try { await fn(); } catch (error) { showError(error.message); } finally { b.disabled = false; }
    });
    return b;
  }
  const dialog = make('dialog', null, 'editor salesEditor');
  document.body.append(dialog);
  const alert = make('p', '', 'statusText');
  alert.setAttribute('role', 'status');
  function showError(message) {
    alert.textContent = message;
    const notice = document.querySelector('#workspaceSettingsNotice');
    if (notice) notice.textContent = message;
  }
  function field(form, label, value = '', multiline = false) {
    const wrap = make('label', label, 'field');
    const input = make(multiline ? 'textarea' : 'input', null, 'control');
    input.value = value; wrap.append(input); form.append(wrap); return input;
  }
  function openForm(title) {
    const form = make('form', null, 'editorBody panelEditor');
    form.append(make('h2', title));
    const error = make('p', '', 'statusText');
    const footer = make('div', null, 'panelEditorFooter');
    const save = make('button', 'Salvar', 'button primary'); save.type = 'submit';
    footer.append(error, button('Cancelar', () => dialog.close()), save);
    dialog.replaceChildren(form);
    return { form, error, footer, save, show() { form.append(footer); dialog.showModal(); } };
  }
  let state = { ticketTypes: [], ticketPanels: [] };
  const page = document.querySelector('[data-view="tickets"]');
  if (!page) return;
  const list = make('div', null, 'surface cardPad');
  list.style.marginTop = '16px';
  page.append(alert, list);
  const settingsPage = document.querySelector('[data-view="settings"]');
  const settingsBox = make('section', null, 'surface cardPad');
  settingsBox.style.marginTop = '16px';
  settingsPage.append(settingsBox);
  async function reload() {
    state = await api('/workspace');
    render(); renderSettings();
  }
  function edit(kind, item = {}) {
    const editor = openForm((item.id ? 'Editar ' : 'Criar ') + (kind === 'type' ? 'tipo de ticket' : 'painel de tickets'));
    const title = field(editor.form, 'Nome', item.title);
    title.maxLength = 100; title.required = true;
    const description = field(editor.form, 'Descrição', item.description, true);
    description.maxLength = 1000; description.required = true;
    let image, checks = [];
    if (kind === 'panel') {
      image = field(editor.form, 'URL HTTPS da imagem', item.image);
      const group = make('fieldset'); group.append(make('legend', 'Tipos de ticket'));
      state.ticketTypes.forEach(type => {
        const label = make('label', null, 'selectAll');
        const check = make('input', null, 'checkbox'); check.type = 'checkbox';
        check.checked = (item.ticketTypeIds || []).includes(type.id);
        label.append(check, make('span', type.title)); group.append(label); checks.push([check, type.id]);
      });
      if (!checks.length) group.append(make('p', 'Crie um tipo de ticket primeiro.'));
      editor.form.append(group);
    }
    editor.form.addEventListener('submit', async e => {
      e.preventDefault(); editor.save.disabled = true;
      const body = { title: title.value, description: description.value,
        ...(image ? { image: image.value, ticketTypeIds: checks.filter(([check]) => check.checked).map(([, id]) => id) } : {}) };
      try {
        const result = await api('/workspace/ticket-' + (kind === 'type' ? 'types' : 'panels') + (item.id ? '/' + encodeURIComponent(item.id) : ''), item.id ? 'PUT' : 'POST', body);
        dialog.close(); await reload(); showError(result.warning || 'Salvo.');
      } catch (err) { editor.error.textContent = err.message; } finally { editor.save.disabled = false; }
    });
    editor.show();
  }
  async function publish(kind, item) {
    const editor = openForm('Publicar no Discord');
    editor.save.textContent = 'Publicar';
    const select = make('select', null, 'control'); select.required = true;
    const label = make('label', 'Canal de publicação', 'field'); label.append(select); editor.form.append(label);
    select.append(new Option('Carregando canais…', ''));
    editor.show();
    try {
      if (!state.settings.guildId) throw Error('Configure o servidor padrão antes de publicar.');
      const info = await api('/discord-channels');
      if (!info.guilds?.length) throw Error('Configure o servidor e o token do bot primeiro.');
      const channels = await api('/discord-channels?guildId=' + encodeURIComponent(state.settings.guildId));
      select.replaceChildren(new Option('Selecione o canal', ''));
      channels.channels.forEach(c => select.append(new Option('#' + c.name, c.id)));
    } catch (err) { editor.error.textContent = err.message; }
    editor.form.addEventListener('submit', async e => {
      e.preventDefault(); if (!select.value) return;
      editor.save.disabled = true;
      try {
        await api('/workspace/ticket-' + (kind === 'type' ? 'types' : 'panels') + '/' + encodeURIComponent(item.id) + '/publish', 'POST', { channelId: select.value });
        dialog.close(); await reload(); showError('Publicado no Discord.');
      } catch (err) { editor.error.textContent = err.message; } finally { editor.save.disabled = false; }
    });
  }
  function render() {
    list.replaceChildren();
    for (const [kind, title, items] of [['type', 'Tipos de ticket', state.ticketTypes], ['panel', 'Painéis de tickets', state.ticketPanels]]) {
      const section = make('section');
      const top = make('div', null, 'pageHeader');
      top.append(make('h3', title), button(kind === 'type' ? 'Criar tipo' : 'Criar painel', () => edit(kind), true));
      section.append(top);
      if (!items.length) section.append(make('p', 'Nenhum registro criado.', 'statusText'));
      items.forEach(item => {
        const row = make('div', null, 'listRow');
        const info = make('div'); info.append(make('b', item.title), make('small', item.description));
        const actions = make('div', null, 'headerActions');
        actions.append(button('Editar', () => edit(kind, item)), button('Publicar', () => publish(kind, item)),
          button('Excluir', async () => {
            if (!await window.uiConfirm('Excluir este registro? Publicações existentes no Discord não serão removidas.')) return;
            await api('/workspace/ticket-' + (kind === 'type' ? 'types' : 'panels') + '/' + encodeURIComponent(item.id), 'DELETE');
            await reload(); showError('Registro excluído.');
          }));
        row.append(info, actions); section.append(row);
      });
      list.append(section);
    }
  }
  function renderSettings() {
    const s = state.settings;
    settingsBox.replaceChildren(make('h2', 'Integração com Discord', 'sectionTitle'));
    const runtime = make('div', null, 'headerActions');
    runtime.append(make('span', 'Execução: ' + (state.runtime?.status || 'offline'), 'statusText'));
    for (const [action, label] of [['start', 'Iniciar'], ['restart', 'Reiniciar'], ['stop', 'Desligar']]) {
      runtime.append(button(label, async () => {
        await api('/workspace/runtime', 'POST', { action }); await reload();
      }));
    }
    settingsBox.append(runtime);
    const form = make('form', null, 'panelFieldGrid');
    const keys = [['ticketLogChannelId', 'Canal de logs de tickets'], ['salesLogChannelId', 'Canal de logs de vendas'], ['systemLogChannelId', 'Canal de logs do sistema'], ['welcomeChannelId', 'Canal de boas-vindas']];
    const inputs = {};
    keys.forEach(([key, label]) => {
      const wrap = make('label', label, 'field');
      const select = make('select', null, 'control');
      select.append(new Option(s[key] ? 'Canal atual · ' + s[key] : 'Não configurado', s[key] || ''));
      select.value = s[key] || ''; inputs[key] = select; wrap.append(select); form.append(wrap);
    });
    const enabled = make('input'); enabled.type = 'checkbox'; enabled.checked = s.ticketFeedbackEnabled;
    const label = make('label', null, 'selectAll'); label.append(enabled, make('span', 'Solicitar avaliação ao fechar ticket'));
    form.append(label);
    form.append(make('p', 'Para boas-vindas, habilite Server Members Intent no Discord Developer Portal e configure a mensagem em Geral. Use {usuario} para mencionar o membro.', 'statusText'));
    const feedback = field(form, 'Mensagem de avaliação', s.ticketFeedbackMessage, true); feedback.maxLength = 500;
    const status = make('p', '', 'statusText');
    const save = make('button', 'Salvar configurações', 'button primary'); save.type = 'submit';
    form.append(save, status);
    form.addEventListener('submit', async e => {
      e.preventDefault(); save.disabled = true;
      const body = Object.fromEntries(keys.map(([key]) => [key, inputs[key].value]));
      try {
        await api('/workspace/settings', 'PUT', { ...body, ticketFeedbackEnabled: enabled.checked, ticketFeedbackMessage: feedback.value });
        status.textContent = 'Configurações salvas.';
      } catch (err) { status.textContent = err.message; } finally { save.disabled = false; }
    });
    settingsBox.append(form);
    const notice = make('p', '', 'statusText');
    notice.id = 'workspaceSettingsNotice'; notice.setAttribute('role', 'status');
    settingsBox.append(notice);
    void Promise.resolve().then(() => s.guildId ? api('/discord-channels?guildId=' + encodeURIComponent(s.guildId)) : null)
      .then(data => {
        if (!data) return;
        keys.forEach(([key]) => {
          const select = inputs[key], selected = select.value;
          select.replaceChildren(new Option('Não configurado', ''));
          data.channels.forEach(c => select.append(new Option('#' + c.name, c.id)));
          if (selected && ![...select.options].some(o => o.value === selected)) select.append(new Option('Canal atual · ' + selected, selected));
          select.value = selected;
        });
      }).catch(() => { status.textContent = 'Configure a conexão Discord para listar os canais.'; });
  }
  void reload().catch(err => showError(err.message));
  document.querySelector('#sideNav').addEventListener('click', e => {
    if (e.target.closest('[data-page="tickets"],[data-page="settings"]')) void reload().catch(err => showError(err.message));
  });
  setInterval(async () => {
    if (document.hidden || page.hidden || dialog.open) return;
    try {
      const next = await api('/workspace');
      if (JSON.stringify(next.ticketTypes) !== JSON.stringify(state.ticketTypes) ||
          JSON.stringify(next.ticketPanels) !== JSON.stringify(state.ticketPanels)) {
        state = next; render();
      }
    } catch { /* A próxima atualização tentará novamente. */ }
  }, 15000);
})();
