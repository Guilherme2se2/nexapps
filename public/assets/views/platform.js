/* Nex Pay — Integrações, API, Webhooks, Cupons e Links de pagamento */
import { API, fmt, h, icon, esc, toast, openModal, confirmDialog, openMenu, refreshIcons } from '../core.js';
import { pageHead, btn, card, table, badge, emptyState, tabs, field, note, switchControl } from '../ui.js';

/* ============================= INTEGRAÇÕES ============================= */
export async function integrations(el) {
  let tab = 'integrations';
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  function integrationCard(it) {
    const connected = it.status === 'connected';
    const fixed = ['storm_wallet', 'discord_oauth', 'discord_bot', 'discord_webhook'].includes(it.id);
    const el = h('article', { class: 'card card-pad', style: 'display:flex;align-items:flex-start;gap:14px' },
      h('span', { class: 'kpi-ic', style: 'width:38px;height:38px', html: icon(ic(it.id)) }),
      h('div', { style: 'flex:1;min-width:0' },
        h('div', { class: 'flex between' }, h('b', { text: it.name }), badge(connected ? 'connected' : 'disconnected')),
        h('div', { class: 'muted tiny', style: 'margin-top:3px', text: it.category }),
        h('p', { class: 'muted', style: 'margin:8px 0 0;font-size:12.9px', text: it.description }),
        fixed ? h('div', { class: 'tiny', style: 'margin-top:10px', html: `<span class="chip">${icon('lock')}Gerenciada por .env</span>` }) : null
      ),
      !fixed ? switchControl({
        checked: connected,
        onChange: async (next) => {
          try { await API.post(`/api/integrations/${it.id}/${next ? 'connect' : 'disconnect'}`); toast('success', `${it.name} ${next ? 'conectada' : 'desconectada'}`); load(); }
          catch (e) { toast('error', 'Erro', e.message); load(); }
        }
      }) : null
    );
    return el;
  }

  function ic(id) {
    return { storm_wallet: 'credit-card', discord_oauth: 'message-circle', discord_bot: 'bot', discord_webhook: 'webhook', meta_ads: 'megaphone', google_analytics: 'bar-chart-3', zapier: 'zap' }[id] || 'plug';
  }

  async function renderIntegrations(host) {
    let data;
    try { data = await API.get('/api/integrations'); } catch (e) { host.appendChild(note(e.message, { warn: true })); return; }
    const grid = h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fill,minmax(340px,1fr))' });
    data.integrations.forEach((it) => grid.appendChild(integrationCard(it)));
    host.appendChild(grid);
  }

  async function renderApi(host) {
    let keys;
    try { keys = await API.get('/api/keys'); } catch (e) { host.appendChild(note(e.message, { warn: true })); return; }
    let revealed = null;
    const secretBox = h('div', { class: 'key-box' },
      h('span', { class: 'k', text: keys.secretMasked }),
      btn({ text: 'Ver', icon: 'eye', size: 'sm', onClick: async () => {
        if (revealed) return;
        try { const r = await API.post('/api/keys/reveal'); revealed = r.secretKey; secretBox.querySelector('.k').textContent = r.secretKey; toast('info', 'Chave secreta revelada', 'Registrado no log de auditoria.'); }
        catch (e) { toast('error', 'Erro', e.message); }
      } }),
      btn({ text: 'Copiar', icon: 'copy', size: 'sm', onClick: () => { navigator.clipboard?.writeText(revealed || keys.secretMasked); toast('success', 'Copiado'); } })
    );
    host.append(
      note('Use as chaves abaixo para integrar a Nex Pay ao seu backend. Nunca exponha a chave secreta no front-end.', {}),
      h('div', { class: 'mt' }, card({
        title: 'Chaves de API', subtitle: 'Autenticação server-side',
        body: h('div', {},
          h('div', { class: 'field' }, h('label', { text: 'Chave pública' }),
            h('div', { class: 'key-box' }, h('span', { class: 'k', text: keys.publicKey }), btn({ text: 'Copiar', icon: 'copy', size: 'sm', onClick: () => { navigator.clipboard?.writeText(keys.publicKey); toast('success', 'Copiado'); } }))),
          h('div', { class: 'field' }, h('label', { text: 'Chave secreta' }), secretBox),
          h('div', { class: 'flex between wrap', style: 'margin-top:6px' },
            h('div', { class: 'muted tiny', html: `Criada em ${fmt.dt(keys.createdAt)} · Último uso ${keys.lastUsedAt ? fmt.rel(keys.lastUsedAt) : 'nunca'}` }),
            btn({ text: 'Regenerar chaves', icon: 'refresh-cw', variant: 'danger', onClick: async () => {
              if (!(await confirmDialog({ title: 'Regenerar chaves', message: 'As chaves atuais deixarão de funcionar imediatamente. Continuar?', confirmText: 'Regenerar', danger: true }))) return;
              try { await API.post('/api/keys/regenerate'); toast('success', 'Chaves regeneradas'); load(); } catch (e) { toast('error', 'Erro', e.message); }
            } })
          )
        )
      })),
      h('div', { class: 'mt' }, card({
        title: 'Base da API', subtitle: 'Endpoints principais',
        body: h('div', { class: 'list', style: 'border:1px solid var(--border-soft);border-radius:12px;overflow:hidden' },
          endpoint('POST', '/api/checkout', 'Cria uma cobrança Pix'),
          endpoint('GET', '/api/sales', 'Lista vendas'),
          endpoint('POST', '/webhook', 'Recebe eventos da StorM Wallet'))
      }))
    );
  }

  function endpoint(method, path, desc) {
    return h('div', { class: 'list-row' },
      h('span', { class: 'li-ic', html: icon('code') }),
      h('div', { class: 'li-main' }, h('b', { style: 'font-family:var(--mono)', text: `${method} ${path}` }), h('span', { text: desc })),
      h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('copy'), onclick: () => { navigator.clipboard?.writeText(path); toast('success', 'Copiado'); } })
    );
  }

  async function renderWebhooks(host) {
    let data;
    try { data = await API.get('/api/webhooks'); } catch (e) { host.appendChild(note(e.message, { warn: true })); return; }
    host.appendChild(h('div', { class: 'flex between wrap', style: 'margin-bottom:16px' },
      h('p', { class: 'muted', style: 'margin:0;font-size:13px', text: 'Envie eventos da Nex Pay em tempo real para o seu servidor.' }),
      btn({ text: 'Novo webhook', icon: 'plus', variant: 'primary', onClick: () => newWebhook(data.events) })
    ));
    if (!data.rows.length) { host.appendChild(emptyState({ icon: 'webhook', title: 'Nenhum webhook', text: 'Crie um endpoint para receber eventos.' })); return; }
    data.rows.forEach((hook) => host.appendChild(hookCard(hook, data.events)));
  }

  function hookCard(hook, allEvents) {
    const deliveries = hook.deliveries || [];
    const ok = deliveries.filter((d) => d.status === 'success').length;
    const rate = deliveries.length ? Math.round((ok / deliveries.length) * 100) : 100;
    const listBox = h('div', { style: 'display:none' });
    const toggleDeliveries = () => {
      const show = listBox.style.display === 'none';
      listBox.style.display = show ? '' : 'none';
      if (show && !listBox.dataset.built) {
        listBox.dataset.built = '1';
        listBox.appendChild(h('div', { class: 'list', style: 'border:1px solid var(--border-soft);border-radius:12px;overflow:hidden;margin-top:12px' },
          deliveries.length ? deliveries.map((d) => h('div', { class: 'list-row' },
            h('span', { class: 'li-ic', html: icon(d.status === 'success' ? 'check' : 'x') }),
            h('div', { class: 'li-main' }, h('b', { text: d.event }), h('span', { text: `${fmt.dt(d.at)} · HTTP ${d.code}${d.durationMs != null ? ` · ${d.durationMs}ms` : ''}` })),
            d.status === 'success' ? null : btn({ text: 'Reenviar', size: 'sm', icon: 'rotate-ccw', onClick: async () => { try { await API.post(`/api/webhooks/${hook.id}/deliveries/${d.id}/resend`); toast('success', 'Entrega reenviada'); load(); } catch (e) { toast('error', 'Erro', e.message); } } })
          )) : [h('div', { class: 'list-row' }, h('span', { class: 'muted', text: 'Nenhuma entrega registrada.' }))]));
      }
    };
    return h('div', { class: 'card card-pad', style: 'margin-bottom:14px' },
      h('div', { class: 'flex between wrap' },
        h('div', { style: 'min-width:0;flex:1' },
          h('div', { class: 'flex', style: 'gap:8px' }, badge(hook.active ? 'active' : 'canceled'), h('span', { class: 'mono', style: 'font-size:12.5px;color:var(--text-2);word-break:break-all', text: hook.url }))
        ),
        h('div', { class: 'flex' },
          btn({ text: 'Testar', icon: 'send', size: 'sm', onClick: async () => { try { const r = await API.post(`/api/webhooks/${hook.id}/test`); toast(r.delivery.status === 'success' ? 'success' : 'error', `Entrega ${r.delivery.status === 'success' ? 'bem-sucedida' : 'falhou'}`, `HTTP ${r.delivery.code}`); load(); } catch (e) { toast('error', 'Erro', e.message); } } }),
          btn({ text: 'Entregas', icon: 'list', size: 'sm', onClick: toggleDeliveries }),
          h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal'), onclick: (ev) => openMenu(ev.currentTarget, [
            { text: hook.active ? 'Pausar' : 'Ativar', icon: hook.active ? 'pause' : 'play', onClick: async () => { await API.patch(`/api/webhooks/${hook.id}`, { active: !hook.active }); load(); } },
            { sep: true },
            { text: 'Excluir webhook', icon: 'trash-2', danger: true, onClick: async () => { if (!(await confirmDialog({ title: 'Excluir webhook', message: 'Remover este endpoint?', confirmText: 'Excluir', danger: true }))) return; await API.del(`/api/webhooks/${hook.id}`); toast('success', 'Webhook removido'); load(); } }
          ]) })
        )
      ),
      h('div', { class: 'flex wrap', style: 'gap:6px;margin-top:12px' }, (hook.events || []).map((e) => h('span', { class: 'chip', text: e }))),
      h('div', { class: 'muted tiny', style: 'margin-top:10px', text: `${deliveries.length} entrega(s) · ${rate}% de sucesso` }),
      listBox
    );
  }

  function newWebhook(allEvents) {
    const url = h('input', { class: 'input', placeholder: 'https://meuservidor.com/hooks/purincash' });
    const selected = new Set(['payment.paid']);
    const chipsBox = h('div', { class: 'flex wrap', style: 'gap:6px;margin-top:8px' });
    const renderChips = () => {
      chipsBox.innerHTML = '';
      allEvents.forEach((e) => chipsBox.appendChild(h('button', {
        type: 'button', class: `chip${selected.has(e) ? '' : ''}`, style: `cursor:pointer;${selected.has(e) ? 'border-color:var(--green);color:var(--green)' : ''}`,
        text: e, onclick: () => { if (selected.has(e)) selected.delete(e); else selected.add(e); renderChips(); }
      })));
    };
    renderChips();
    const errBox = h('div', {});
    let modal;
    modal = openModal({
      title: 'Novo webhook',
      body: h('div', {}, field({ label: 'URL do endpoint', input: url }), h('div', { class: 'field' }, h('label', { text: 'Eventos assinados' }), chipsBox), errBox),
      footer: [
        btn({ text: 'Cancelar', onClick: () => modal.close() }),
        btn({ text: 'Criar webhook', variant: 'primary', onClick: async () => {
          errBox.innerHTML = '';
          try { await API.post('/api/webhooks', { url: url.value, events: [...selected] }); toast('success', 'Webhook criado'); modal.close(); load(); }
          catch (e) { errBox.appendChild(note(e.message, { warn: true })); }
        } })
      ]
    });
    refreshIcons();
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Integrações', subtitle: 'Pagamentos, Discord, API e webhooks' }));
    const host = h('div', { class: 'card' });
    view.appendChild(host);
    host.appendChild(tabs({
      value: tab,
      items: [
        { value: 'integrations', label: 'Integrações' },
        { value: 'api', label: 'API & Chaves' },
        { value: 'webhooks', label: 'Webhooks' }
      ],
      onChange: (v) => { tab = v; load(); }
    }));
    const body = h('div', { style: 'padding:20px' });
    host.appendChild(body);
    if (tab === 'integrations') await renderIntegrations(body);
    else if (tab === 'api') await renderApi(body);
    else await renderWebhooks(body);
    refreshIcons();
  }
  await load();
}

/* ================================ CUPONS ================================ */
export async function coupons(el) {
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  function form() {
    const code = h('input', { class: 'input', placeholder: 'BEMVINDO10', style: 'text-transform:uppercase' });
    const type = h('select', { class: 'input' }, h('option', { value: 'percent', text: 'Percentual (%)' }), h('option', { value: 'fixed', text: 'Valor fixo (R$)' }));
    const value = h('input', { class: 'input', type: 'number', step: '0.01', min: '0', placeholder: '10' });
    const limit = h('input', { class: 'input', type: 'number', min: '0', placeholder: '0 (ilimitado)' });
    const expires = h('input', { class: 'input', type: 'date' });
    const errBox = h('div', {});
    let modal;
    modal = openModal({
      title: 'Novo cupom',
      body: h('div', {},
        h('div', { class: 'row row-2' }, field({ label: 'Código', input: code }), field({ label: 'Tipo', input: type })),
        h('div', { class: 'row row-2' }, field({ label: 'Desconto', input: value }), field({ label: 'Limite de uso', input: limit, hint: '0 = ilimitado' })),
        field({ label: 'Validade', input: expires, hint: 'Deixe vazio para não expirar' }),
        errBox
      ),
      footer: [
        btn({ text: 'Cancelar', onClick: () => modal.close() }),
        btn({ text: 'Criar cupom', variant: 'primary', onClick: async () => {
          errBox.innerHTML = '';
          code.classList.remove('invalid'); value.classList.remove('invalid');
          try {
            await API.post('/api/coupons', { code: code.value.toUpperCase(), type: type.value, value: Number(value.value), usageLimit: Number(limit.value) || 0, expiresAt: expires.value ? new Date(expires.value).toISOString() : null });
            toast('success', 'Cupom criado'); modal.close(); load();
          } catch (e) {
            if (e.data?.errors?.code) code.classList.add('invalid');
            if (e.data?.errors?.value) value.classList.add('invalid');
            errBox.appendChild(note(e.data?.errors ? Object.values(e.data.errors).join(' ') : e.message, { warn: true }));
          }
        } })
      ]
    });
    refreshIcons();
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Cupons', subtitle: 'Descontos aplicáveis no checkout', actions: [btn({ text: 'Novo cupom', icon: 'plus', variant: 'primary', onClick: form })] }));
    const host = h('div', { class: 'card' });
    view.appendChild(host);
    try {
      const { rows } = await API.get('/api/coupons');
      const expired = (c) => c.expiresAt && Date.parse(c.expiresAt) < Date.now();
      host.appendChild(table({
        columns: [
          { key: 'code', label: 'Código', render: (r) => `<span class="mono" style="color:var(--green);font-weight:700">${esc(r.code)}</span>` },
          { key: 'value', label: 'Desconto', render: (r) => r.type === 'percent' ? `${fmt.num(r.value)}%` : fmt.money(r.value) },
          { key: 'used', label: 'Utilização', align: 'right', render: (r) => `${fmt.num(r.used)}${r.usageLimit ? ` / ${fmt.num(r.usageLimit)}` : ' / ∞'}` },
          { key: 'expiresAt', label: 'Validade', render: (r) => r.expiresAt ? (expired(r) ? `<span class="neg tiny">${fmt.date(r.expiresAt)}</span>` : fmt.date(r.expiresAt)) : '<span class="muted">Sem validade</span>' },
          { key: 'status', label: 'Status', render: (r) => r.active && !expired(r) ? '<span class="badge ok"><i></i>Ativo</span>' : expired(r) ? '<span class="badge bad"><i></i>Expirado</span>' : '<span class="badge neutral"><i></i>Inativo</span>' },
          {
            key: 'actions', label: '', align: 'right', render: (r) => {
              const more = h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal') });
              more.addEventListener('click', (ev) => { ev.stopPropagation(); openMenu(more, [
                { text: 'Copiar código', icon: 'copy', onClick: () => { navigator.clipboard?.writeText(r.code); toast('success', 'Código copiado'); } },
                { text: r.active ? 'Desativar' : 'Ativar', icon: r.active ? 'eye-off' : 'eye', onClick: async () => { await API.patch(`/api/coupons/${r.id}/toggle`); load(); } },
                { sep: true },
                { text: 'Excluir cupom', icon: 'trash-2', danger: true, onClick: async () => { if (!(await confirmDialog({ title: 'Excluir cupom', message: `Excluir "${r.code}"?`, confirmText: 'Excluir', danger: true }))) return; await API.del(`/api/coupons/${r.id}`); toast('success', 'Cupom excluído'); load(); } }
              ]); });
              return h('div', { class: 'flex', style: 'justify-content:flex-end' }, more);
            }
          }
        ],
        rows,
        empty: emptyState({ icon: 'ticket-percent', title: 'Nenhum cupom', text: 'Crie um cupom para impulsionar suas vendas.', action: btn({ text: 'Criar cupom', icon: 'plus', variant: 'primary', onClick: form }) })
      }));
    } catch (e) { host.appendChild(h('div', { style: 'padding:20px' }, note(e.message, { warn: true }))); }
    refreshIcons();
  }
  await load();
}

/* ========================== LINKS DE PAGAMENTO ========================== */
export async function paymentLinks(el) {
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  async function form() {
    const product = h('select', { class: 'input' });
    const amount = h('input', { class: 'input', type: 'number', step: '0.01', min: '0' });
    const desc = h('input', { class: 'input', placeholder: 'Descrição exibida no checkout' });
    const errBox = h('div', {});
    let products = [];
    let modal;
    modal = openModal({
      title: 'Novo link de pagamento',
      body: h('div', {}, field({ label: 'Produto', input: product }), field({ label: 'Valor (R$)', input: amount }), field({ label: 'Descrição', input: desc }), errBox),
      footer: [
        btn({ text: 'Cancelar', onClick: () => modal.close() }),
        btn({ text: 'Criar link', variant: 'primary', onClick: async () => {
          errBox.innerHTML = '';
          try {
            const { link } = await API.post('/api/payment-links', { productId: product.value, amount: Number(amount.value), description: desc.value });
            navigator.clipboard?.writeText(link.url);
            toast('success', 'Link criado', 'URL copiada para a área de transferência.');
            modal.close(); load();
          } catch (e) { errBox.appendChild(note(e.message, { warn: true })); }
        } })
      ]
    });
    try {
      const { rows } = await API.get('/api/products');
      products = rows.filter((p) => p.active);
      products.forEach((p) => product.appendChild(h('option', { value: p.id, text: `${p.name} — ${fmt.money(p.price)}` })));
      if (products[0]) amount.value = products[0].price.toFixed(2);
      product.addEventListener('change', () => { const p = products.find((x) => x.id === product.value); if (p) amount.value = p.price.toFixed(2); });
    } catch { product.outerHTML = '<div class="input">Erro ao carregar produtos</div>'; }
    refreshIcons();
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Links de pagamento', subtitle: 'Checkouts prontos para compartilhar', actions: [btn({ text: 'Novo link', icon: 'plus', variant: 'primary', onClick: form })] }));
    const host = h('div', { class: 'card' });
    view.appendChild(host);
    try {
      const { rows } = await API.get('/api/payment-links');
      host.appendChild(table({
        columns: [
          { key: 'productName', label: 'Produto', render: (r) => `<div class="cell-who"><span class="avatar" style="border-radius:9px">${icon('link')}</span><div class="who-meta"><b>${esc(r.productName)}</b><span class="mono">${esc(r.url.replace('https://', ''))}</span></div></div>` },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b>${fmt.money(r.amount)}</b>` },
          { key: 'views', label: 'Visualizações', align: 'right', render: (r) => fmt.num(r.views) },
          { key: 'conversions', label: 'Conversões', align: 'right', render: (r) => fmt.num(r.conversions) },
          { key: 'rate', label: 'Conversão', align: 'right', render: (r) => fmt.pct(r.views ? (r.conversions / r.views) * 100 : 0) },
          {
            key: 'actions', label: '', align: 'right', render: (r) => {
              const more = h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal') });
              more.addEventListener('click', (ev) => { ev.stopPropagation(); openMenu(more, [
                { text: 'Copiar link', icon: 'copy', onClick: () => { navigator.clipboard?.writeText(r.url); toast('success', 'Link copiado'); } },
                { text: 'Abrir link', icon: 'external-link', onClick: () => window.open(r.url, '_blank') },
                { sep: true },
                { text: 'Excluir link', icon: 'trash-2', danger: true, onClick: async () => { if (!(await confirmDialog({ title: 'Excluir link', message: 'Remover este link de pagamento?', confirmText: 'Excluir', danger: true }))) return; await API.del(`/api/payment-links/${r.id}`); toast('success', 'Link excluído'); load(); } }
              ]); });
              return h('div', { class: 'flex', style: 'justify-content:flex-end' }, more);
            }
          }
        ],
        rows,
        empty: emptyState({ icon: 'link', title: 'Nenhum link', text: 'Gere um link de pagamento para vender sem site.', action: btn({ text: 'Criar link', icon: 'plus', variant: 'primary', onClick: form }) })
      }));
    } catch (e) { host.appendChild(h('div', { style: 'padding:20px' }, note(e.message, { warn: true }))); }
    refreshIcons();
  }
  await load();
}
