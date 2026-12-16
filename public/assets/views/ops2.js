/* Nex Pay — Assinaturas, Reembolsos e Chargebacks */
import { API, fmt, h, icon, esc, toast, openDrawer, openModal, confirmDialog, openMenu, refreshIcons } from '../core.js';
import { pageHead, btn, card, table, who, badge, emptyState, pager, searchInput, select, tabs, field, dlRow, timeline, note, switchControl } from '../ui.js';

/* ============================= ASSINATURAS ============================= */
export async function subscriptions(el) {
  let status = 'all';
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  async function cancel(sub) {
    if (!(await confirmDialog({ title: 'Cancelar assinatura', message: `Cancelar a assinatura de ${sub.customerName} (${sub.productName})? Novas cobranças serão interrompidas.`, confirmText: 'Cancelar assinatura', danger: true }))) return;
    try { await API.post(`/api/subscriptions/${sub.id}/cancel`); toast('success', 'Assinatura cancelada'); load(); }
    catch (e) { toast('error', 'Erro', e.message); }
  }

  function details(sub) {
    const body = h('div', {});
    body.append(
      h('div', { class: 'flex between', style: 'margin-bottom:18px' },
        h('div', {}, h('div', { style: 'font-size:22px;font-weight:700', text: fmt.money(sub.amount) }), h('span', { class: 'muted tiny', text: `cobrança ${sub.interval === 'monthly' ? 'mensal' : sub.interval}` })),
        badge(sub.status)
      ),
      h('div', { class: 'card card-pad', style: 'margin-bottom:16px' },
        h('dl', { class: 'dl' },
          dlRow('Cliente', esc(sub.customerName)),
          dlRow('E-mail', esc(sub.customerEmail || '—')),
          dlRow('Produto', esc(sub.productName)),
          dlRow('Cobranças pagas', fmt.num(sub.payments)),
          dlRow('Início', fmt.date(sub.createdAt)),
          sub.nextChargeAt ? dlRow('Próxima cobrança', fmt.date(sub.nextChargeAt)) : null,
          sub.canceledAt ? dlRow('Cancelada em', fmt.date(sub.canceledAt)) : null
        )),
      h('h4', { style: 'margin:0 0 12px', text: 'Histórico de cobranças' }),
      sub.history?.length ? h('div', { class: 'list', style: 'border:1px solid var(--border-soft);border-radius:12px;overflow:hidden' },
        sub.history.slice().reverse().map((p) => h('div', { class: 'list-row' },
          h('span', { class: 'li-ic', html: icon(p.status === 'paid' ? 'check' : 'x') }),
          h('div', { class: 'li-main' }, h('b', { text: p.status === 'paid' ? 'Cobrança paga' : 'Falha na cobrança' }), h('span', { text: fmt.dt(p.at) })),
          h('span', { class: `li-amt ${p.status === 'paid' ? 'pos' : 'neg'}`, text: fmt.money(p.amount) })
        ))) : h('p', { class: 'muted', text: 'Sem cobranças registradas.' })
    );
    const footer = sub.status === 'active' ? [btn({ text: 'Cancelar assinatura', variant: 'danger', onClick: () => { d.close(); cancel(sub); } })] : [];
    const d = openDrawer({ title: 'Detalhes da assinatura', body, footer });
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Assinaturas', subtitle: 'Receita recorrente e cobranças automáticas', actions: [btn({ text: 'Atualizar', icon: 'refresh-cw', variant: 'primary', onClick: () => load() })] }));
    const host = h('div', { class: 'card' });
    view.appendChild(host);
    try {
      const data = await API.get(`/api/subscriptions?status=${status}`);
      const mrr = data.mrr;
      const arr = mrr * 12;
      host.appendChild(h('div', { class: 'kpis', style: 'padding:20px' },
        kpi('MRR', fmt.money(mrr), 'Receita recorrente mensal'),
        kpi('ARR', fmt.money(arr), 'Projeção anual'),
        kpi('Ativas', fmt.num(data.counts.active), 'Assinaturas em dia')
      ));
      host.appendChild(tabs({
        value: status,
        items: [
          { value: 'all', label: 'Todas', count: data.counts.all },
          { value: 'active', label: 'Ativas', count: data.counts.active },
          { value: 'pending', label: 'Pendentes', count: data.counts.pending },
          { value: 'canceled', label: 'Canceladas', count: data.counts.canceled }
        ],
        onChange: (v) => { status = v; load(); }
      }));
      host.appendChild(table({
        columns: [
          { key: 'customerName', label: 'Cliente', render: (r) => who(r, r.customerName, r.customerEmail || '—') },
          { key: 'productName', label: 'Produto' },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b>${fmt.money(r.amount)}<span class="muted tiny">/mês</span></b>` },
          { key: 'payments', label: 'Pagas', align: 'right', render: (r) => fmt.num(r.payments) },
          { key: 'nextChargeAt', label: 'Próxima cobrança', render: (r) => r.nextChargeAt ? fmt.date(r.nextChargeAt) : '<span class="muted">—</span>' },
          { key: 'status', label: 'Status', render: (r) => badge(r.status) },
          {
            key: 'actions', label: '', align: 'right', render: (r) => {
              const holder = h('div', { class: 'flex', style: 'justify-content:flex-end' });
              const more = h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal') });
              more.addEventListener('click', (ev) => { ev.stopPropagation(); openMenu(more, [
                { text: 'Ver detalhes', icon: 'eye', onClick: () => details(r) },
                { text: 'Copiar e-mail', icon: 'copy', onClick: () => { navigator.clipboard?.writeText(r.customerEmail || ''); toast('success', 'E-mail copiado'); } },
                ...(r.status === 'active' ? [{ sep: true }, { text: 'Cancelar assinatura', icon: 'ban', danger: true, onClick: () => cancel(r) }] : [])
              ]); });
              holder.appendChild(more);
              return holder;
            }
          }
        ],
        rows: data.rows,
        onRowClick: (r) => details(r),
        empty: emptyState({ icon: 'repeat', title: 'Nenhuma assinatura', text: 'Assinaturas aparecem aqui quando um produto recorrente é vendido.' })
      }));
    } catch (error) { host.appendChild(h('div', { style: 'padding:20px' }, note(error.message, { warn: true }))); }
    refreshIcons();
  }

  function kpi(label, value, sub) {
    return h('article', { class: 'kpi' },
      h('div', { class: 'kpi-top' }, h('span', { class: 'lbl', text: label }), h('span', { class: 'kpi-ic', html: icon('repeat') })),
      h('div', { class: 'kpi-val', text: value }),
      h('div', { class: 'kpi-foot' }, h('div', { class: 'kpi-sub', text: sub }))
    );
  }

  await load();
}

/* ============================== REEMBOLSOS ============================== */
export async function refunds(el) {
  let status = 'all';
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  async function newRefund() {
    const saleSelect = h('select', { class: 'input' });
    const amount = h('input', { class: 'input', type: 'number', step: '0.01', min: '0', placeholder: '0,00' });
    const reason = h('select', { class: 'input' });
    ['Solicitação do cliente', 'Produto não entregue', 'Cobrança duplicada', 'Cliente desistiu'].forEach((r) => reason.appendChild(h('option', { value: r, text: r })));
    const errBox = h('div', {});
    let orders = [];
    saleSelect.appendChild(h('option', { value: '', text: 'Carregando vendas…' }));
    const m = openModal({
      title: 'Novo reembolso',
      body: h('div', {},
        h('div', { class: 'row row-2' }, field({ label: 'Venda de origem', input: saleSelect, hint: 'Somente vendas aprovadas' }), field({ label: 'Valor (R$)', input: amount })),
        field({ label: 'Motivo', input: reason }),
        errBox
      ),
      footer: [
        btn({ text: 'Cancelar', onClick: () => m.close() }),
        btn({
          text: 'Solicitar reembolso', variant: 'primary', onClick: async () => {
            errBox.innerHTML = '';
            try {
              await API.post('/api/refunds', { orderId: saleSelect.value, amount: Number(amount.value), reason: reason.value });
              toast('success', 'Reembolso solicitado'); m.close(); load();
            } catch (e) { errBox.appendChild(note(e.message, { warn: true })); }
          }
        })
      ]
    });
    refreshIcons();
    try {
      const data = await API.get('/api/sales?status=approved&pageSize=50');
      orders = data.rows;
      saleSelect.innerHTML = '';
      if (!orders.length) saleSelect.appendChild(h('option', { value: '', text: 'Nenhuma venda aprovada' }));
      orders.forEach((o) => saleSelect.appendChild(h('option', { value: o.id, text: `${o.customerName} · ${o.productName} · ${fmt.money(o.amount)}` })));
      saleSelect.addEventListener('change', () => { const o = orders.find((x) => x.id === saleSelect.value); if (o) amount.value = o.amount.toFixed(2); });
      if (orders[0]) amount.value = orders[0].amount.toFixed(2);
    } catch (e) { saleSelect.outerHTML = `<div class="input">${esc(e.message)}</div>`; }
  }

  async function decide(refund, action) {
    const isDeny = action === 'deny';
    if (!(await confirmDialog({
      title: isDeny ? 'Recusar reembolso' : 'Processar reembolso',
      message: isDeny ? `Recusar o reembolso de ${refund.customerName}?` : `Enviar o reembolso de ${fmt.money(refund.amount)} para processamento?`,
      confirmText: isDeny ? 'Recusar' : 'Processar', danger: isDeny
    }))) return;
    try {
      const res = await API.post(`/api/refunds/${refund.id}/process`, { action });
      toast('success', isDeny ? 'Reembolso recusado' : 'Reembolso em processamento');
      if (res.pendingIntegration) toast('info', 'Integração pendente', res.pendingIntegration);
      load();
    } catch (e) { toast('error', 'Erro', e.message); }
  }

  function details(refund) {
    const body = h('div', {});
    body.append(
      h('div', { class: 'flex between', style: 'margin-bottom:18px' },
        h('div', {}, h('div', { style: 'font-size:22px;font-weight:700', text: fmt.money(refund.amount) }), h('span', { class: 'mono muted tiny', text: refund.id })),
        badge(refund.status)
      ),
      h('div', { class: 'card card-pad', style: 'margin-bottom:16px' },
        h('dl', { class: 'dl' },
          dlRow('Cliente', esc(refund.customerName)),
          dlRow('Motivo', esc(refund.reason)),
          dlRow('Venda', `<span class="mono">${esc(refund.orderId)}</span>`),
          dlRow('Solicitado em', fmt.dt(refund.createdAt))
        )),
      h('h4', { style: 'margin:0 0 12px', text: 'Histórico' }),
      timeline(refund.history || [])
    );
    const footer = ['requested', 'processing'].includes(refund.status)
      ? [
        btn({ text: 'Recusar', variant: 'danger', onClick: () => { d.close(); decide(refund, 'deny'); } }),
        btn({ text: 'Processar', variant: 'primary', icon: 'check', onClick: () => { d.close(); decide(refund, 'process'); } })
      ]
      : [];
    const d = openDrawer({ title: 'Detalhes do reembolso', body, footer });
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Reembolsos', subtitle: 'Solicitações de estorno e devoluções', actions: [btn({ text: 'Novo reembolso', icon: 'plus', variant: 'primary', onClick: newRefund })] }));
    const host = h('div', { class: 'card' });
    view.appendChild(host);
    try {
      const data = await API.get(`/api/refunds?status=${status}`);
      host.appendChild(tabs({
        value: status,
        items: [
          { value: 'all', label: 'Todos', count: data.counts.all },
          { value: 'requested', label: 'Solicitados', count: data.counts.requested },
          { value: 'processing', label: 'Em processamento', count: data.counts.processing },
          { value: 'refunded', label: 'Reembolsados', count: data.counts.refunded },
          { value: 'denied', label: 'Recusados', count: data.counts.denied }
        ],
        onChange: (v) => { status = v; load(); }
      }));
      host.appendChild(table({
        columns: [
          { key: 'customerName', label: 'Cliente', render: (r) => who(r, r.customerName, r.id.slice(0, 12)) },
          { key: 'reason', label: 'Motivo', render: (r) => esc(r.reason) },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b class="neg">-${fmt.money(r.amount)}</b>` },
          { key: 'orderId', label: 'Venda', render: (r) => `<span class="mono">${r.orderId.slice(0, 12)}</span>` },
          { key: 'createdAt', label: 'Solicitado em', render: (r) => `<span class="muted tiny">${fmt.dt(r.createdAt)}</span>` },
          { key: 'status', label: 'Status', render: (r) => badge(r.status) },
          {
            key: 'actions', label: '', align: 'right', render: (r) => {
              const holder = h('div', { class: 'flex', style: 'justify-content:flex-end' });
              const more = h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal') });
              more.addEventListener('click', (ev) => { ev.stopPropagation(); openMenu(more, [
                { text: 'Ver detalhes', icon: 'eye', onClick: () => details(r) },
                ...(['requested', 'processing'].includes(r.status) ? [
                  { text: 'Processar', icon: 'check', onClick: () => decide(r, 'process') },
                  { sep: true },
                  { text: 'Recusar', icon: 'x', danger: true, onClick: () => decide(r, 'deny') }
                ] : [])
              ]); });
              holder.appendChild(more);
              return holder;
            }
          }
        ],
        rows: data.rows,
        onRowClick: (r) => details(r),
        empty: emptyState({ icon: 'undo-2', title: 'Nenhum reembolso', text: 'As solicitações de estorno aparecerão aqui.' })
      }));
    } catch (error) { host.appendChild(h('div', { style: 'padding:20px' }, note(error.message, { warn: true }))); }
    refreshIcons();
  }
  await load();
}

/* ============================= CHARGEBACKS ============================= */
export async function chargebacks(el) {
  let status = 'all';
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  function contest(cb) {
    const input = h('input', { class: 'input', placeholder: 'Ex.: Comprovante de entrega, log de acesso' });
    const list = h('div', { class: 'list', style: 'border:1px solid var(--border-soft);border-radius:12px;overflow:hidden;margin-bottom:14px' });
    const files = [...(cb.evidences || [])];
    const renderList = () => {
      list.innerHTML = '';
      if (!files.length) list.appendChild(h('div', { class: 'list-row' }, h('span', { class: 'muted', text: 'Nenhuma evidência anexada ainda.' })));
      files.forEach((f, i) => list.appendChild(h('div', { class: 'list-row' },
        h('span', { class: 'li-ic', html: icon('paperclip') }),
        h('div', { class: 'li-main' }, h('b', { text: f })),
        h('button', { class: 'icon-btn', style: 'width:28px;height:28px', html: icon('x'), onclick: () => { files.splice(i, 1); renderList(); refreshIcons(); } })
      )));
      refreshIcons();
    };
    renderList();
    const m = openModal({
      title: 'Contestar chargeback',
      body: h('div', {},
        note('A contestação é registrada no painel. O envio formal à adquirente depende da StorM Wallet.', {}),
        h('div', { style: 'margin:14px 0' }, field({ label: 'Adicionar evidência', input: input })),
        h('div', { class: 'flex', style: 'margin:-6px 0 14px' }, btn({ text: 'Adicionar', icon: 'plus', size: 'sm', onClick: () => { const v = input.value.trim(); if (v) { files.push(v); input.value = ''; renderList(); } } })),
        list
      ),
      footer: [
        btn({ text: 'Cancelar', onClick: () => m.close() }),
        btn({
          text: 'Enviar contestação', variant: 'primary', onClick: async () => {
            try { await API.post(`/api/chargebacks/${cb.id}/evidence`, { evidences: files, contest: true }); toast('success', 'Contestação registrada'); m.close(); load(); }
            catch (e) { toast('error', 'Erro', e.message); }
          }
        })
      ]
    });
    refreshIcons();
  }

  function details(cb) {
    const body = h('div', {});
    body.append(
      h('div', { class: 'flex between', style: 'margin-bottom:18px' },
        h('div', {}, h('div', { style: 'font-size:22px;font-weight:700', text: fmt.money(cb.amount) }), h('span', { class: 'mono muted tiny', text: cb.id })),
        badge(cb.status)
      ),
      h('div', { class: 'card card-pad', style: 'margin-bottom:16px' },
        h('dl', { class: 'dl' },
          dlRow('Cliente', esc(cb.customerName)),
          dlRow('Motivo', esc(cb.reason)),
          dlRow('Bandeira', esc(cb.brand || '—')),
          dlRow('Venda', `<span class="mono">${esc(cb.orderId)}</span>`),
          dlRow('Aberto em', fmt.dt(cb.createdAt)),
          dlRow('Prazo de resposta', `<b class="neg">${fmt.date(cb.dueAt)}</b>`)
        )),
      h('h4', { style: 'margin:0 0 12px', text: 'Evidências' }),
      cb.evidences?.length ? h('div', { class: 'list', style: 'border:1px solid var(--border-soft);border-radius:12px;overflow:hidden' },
        cb.evidences.map((f) => h('div', { class: 'list-row' }, h('span', { class: 'li-ic', html: icon('paperclip') }), h('div', { class: 'li-main' }, h('b', { text: f })))))
        : h('p', { class: 'muted', text: 'Nenhuma evidência anexada.' })
    );
    const footer = !['won', 'lost'].includes(cb.status) ? [btn({ text: 'Contestar com evidências', variant: 'primary', icon: 'shield', onClick: () => { d.close(); contest(cb); } })] : [];
    const d = openDrawer({ title: 'Detalhes do chargeback', body, footer });
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Chargebacks', subtitle: 'Contestações e disputas de pagamento', actions: [btn({ text: 'Atualizar', icon: 'refresh-cw', variant: 'primary', onClick: () => load() })] }));
    const host = h('div', { class: 'card' });
    view.appendChild(host);
    try {
      const data = await API.get('/api/chargebacks');
      const open = data.counts.received + data.counts.contested;
      host.appendChild(h('div', { style: 'padding:16px 20px 0' }, open > 0
        ? note(`<b>${open} caso(s) aguardando ação.</b> Conteste dentro do prazo para evitar perda.`, { warn: true })
        : note('Nenhum chargeback pendente. Tudo sob controle.', {})));
      host.appendChild(h('div', { style: 'padding:16px 20px 0' }, tabs({
        value: status,
        items: [
          { value: 'all', label: 'Todos', count: data.counts.all },
          { value: 'received', label: 'Recebidos', count: data.counts.received },
          { value: 'contested', label: 'Em contestação', count: data.counts.contested },
          { value: 'won', label: 'Ganhos', count: data.counts.won },
          { value: 'lost', label: 'Perdidos', count: data.counts.lost }
        ],
        onChange: (v) => { status = v; load(); }
      })));
      const rows = data.rows.filter((r) => status === 'all' || r.status === status);
      host.appendChild(table({
        columns: [
          { key: 'customerName', label: 'Cliente', render: (r) => who(r, r.customerName, r.reason) },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b>${fmt.money(r.amount)}</b>` },
          { key: 'brand', label: 'Bandeira', render: (r) => `<span class="chip">${icon('credit-card')}${esc(r.brand || '—')}</span>` },
          { key: 'dueAt', label: 'Prazo', render: (r) => `<span class="neg tiny">${fmt.date(r.dueAt)}</span>` },
          { key: 'status', label: 'Status', render: (r) => badge(r.status) },
          {
            key: 'actions', label: '', align: 'right', render: (r) => {
              const holder = h('div', { class: 'flex', style: 'justify-content:flex-end' });
              const more = h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal') });
              more.addEventListener('click', (ev) => { ev.stopPropagation(); openMenu(more, [
                { text: 'Ver detalhes', icon: 'eye', onClick: () => details(r) },
                ...(!['won', 'lost'].includes(r.status) ? [{ text: 'Contestar', icon: 'shield', onClick: () => contest(r) }] : [])
              ]); });
              holder.appendChild(more);
              return holder;
            }
          }
        ],
        rows,
        onRowClick: (r) => details(r),
        empty: emptyState({ icon: 'shield-check', title: 'Nenhum chargeback', text: 'Ótima notícia: nenhuma disputa nesta categoria.' })
      }));
    } catch (error) { host.appendChild(h('div', { style: 'padding:20px' }, note(error.message, { warn: true }))); }
    refreshIcons();
  }
  await load();
}
