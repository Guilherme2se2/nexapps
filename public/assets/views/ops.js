/* Nex Pay — Vendas, Transações, Clientes e Produtos */
import { API, fmt, h, icon, esc, toast, openDrawer, openModal, confirmDialog, openMenu, refreshIcons } from '../core.js';
import { pageHead, btn, card, table, who, badge, emptyState, pager, searchInput, select, tabs, field, dlRow, timeline, note } from '../ui.js';

const METHOD_OPTS = [
  { value: 'all', label: 'Todos os métodos' },
  { value: 'PIX', label: 'Pix' },
  { value: 'CREDIT_CARD', label: 'Cartão de crédito' },
  { value: 'DEBIT_CARD', label: 'Cartão de débito' },
  { value: 'BOLETO', label: 'Boleto' }
];
const PERIOD_OPTS = [
  { value: 'all', label: 'Todo o período' },
  { value: 'today', label: 'Hoje' },
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
  { value: '90d', label: '90 dias' },
  { value: '12m', label: '12 meses' }
];
const STATUS_OPTS = [
  { value: 'all', label: 'Todos os status' },
  { value: 'approved', label: 'Aprovadas' },
  { value: 'pending', label: 'Pendentes' },
  { value: 'refused', label: 'Recusadas' },
  { value: 'canceled', label: 'Canceladas' }
];

/* ================================ VENDAS ================================ */
export async function sales(el) {
  const pendingSearch = sessionStorage.getItem('pc_search');
  if (pendingSearch) sessionStorage.removeItem('pc_search');
  const q = { search: pendingSearch || '', period: 'all', status: 'all', method: 'all', sort: 'createdAt', dir: 'desc', page: 1, pageSize: 10 };
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  async function openSale(id) {
    let data;
    try { data = await API.get(`/api/sales/${id}`); } catch (e) { return toast('error', 'Erro', e.message); }
    const o = data.order;
    const body = h('div', {});
    body.append(
      h('div', { class: 'flex between', style: 'margin-bottom:18px' },
        h('div', {}, h('div', { style: 'font-size:22px;font-weight:700' , text: fmt.money(o.amount) }), h('span', { class: 'mono muted tiny', text: o.id })),
        badge(o.status)
      ),
      h('div', { class: 'card card-pad', style: 'margin-bottom:16px' },
        h('dl', { class: 'dl' },
          dlRow('Cliente', esc(o.customerName)),
          dlRow('E-mail', esc(o.customerEmail || '—')),
          dlRow('Produto', esc(o.productName)),
          dlRow('Método', esc(o.methodLabel)),
          o.cardBrand ? dlRow('Bandeira', esc(o.cardBrand)) : null,
          dlRow('Parcelas', `${o.installments}x`),
          dlRow('Taxa', fmt.money(o.fee)),
          dlRow('Valor líquido', `<b class="pos">${fmt.money(o.net)}</b>`),
          dlRow('ID StorM Wallet', `<span class="mono">${esc(o.walletPaymentId || '—')}</span>`),
          o.source === 'storm_wallet' ? dlRow('Origem', 'Sincronizada da StorM Wallet') : null,
          dlRow('Data', fmt.dt(o.createdAt))
        )
      ),
      h('h4', { style: 'margin:0 0 12px', text: 'Histórico do pagamento' }),
      data.history.length ? timeline(data.history) : h('p', { class: 'muted', text: 'Sem eventos registrados.' })
    );
    openDrawer({ title: 'Detalhes da venda', body });
  }

  async function openCustomer(id) {
    try { const d = await API.get(`/api/customers/${id}`); toast('info', d.customer.name, `${d.purchases.length} compras registradas`); } catch (e) { toast('error', 'Erro', e.message); }
  }

  async function load() {
    view.innerHTML = '';
    const actions = [
      btn({ text: 'Exportar CSV', icon: 'download', onClick: () => API.download(`/api/sales/export?${new URLSearchParams(q)}`) }),
      btn({ text: 'Sincronizar', icon: 'cloud-download', onClick: async () => {
        try {
          const r = await API.post('/api/storm/sync');
          toast('success', 'StorM Wallet sincronizada', `${r.created} nova(s) e ${r.updated} atualizada(s) de ${r.total}.`);
          load();
        } catch (e) { toast('error', 'Erro ao sincronizar', e.message); }
      } }),
      btn({ text: 'Atualizar', icon: 'refresh-cw', variant: 'primary', onClick: () => load() })
    ];
    view.appendChild(pageHead({ title: 'Vendas', subtitle: 'Todas as vendas processadas pela Nex Pay', actions }));

    const filters = h('div', { class: 'filters' },
      searchInput({ placeholder: 'Buscar por nome, ID ou e-mail…', value: q.search, onInput: (v) => { q.search = v; q.page = 1; schedule(); } }),
      select({ options: PERIOD_OPTS, value: q.period, onChange: (v) => { q.period = v; q.page = 1; load(); } }),
      select({ options: STATUS_OPTS, value: q.status, onChange: (v) => { q.status = v; q.page = 1; load(); } }),
      select({ options: METHOD_OPTS, value: q.method, onChange: (v) => { q.method = v; q.page = 1; load(); } }),
      select({ options: [{ value: 'createdAt', label: 'Ordenar: Data' }, { value: 'amount', label: 'Ordenar: Valor' }], value: q.sort, onChange: (v) => { q.sort = v; load(); } }),
      select({ options: [{ value: 'desc', label: '↓ Decrescente' }, { value: 'asc', label: '↑ Crescente' }], value: q.dir, onChange: (v) => { q.dir = v; load(); } })
    );
    view.appendChild(filters);

    const host = h('div', { class: 'card' });
    view.appendChild(host);

    const timer = { t: null };
    function schedule() { clearTimeout(timer.t); timer.t = setTimeout(load, 320); }

    try {
      const data = await API.get(`/api/sales?${new URLSearchParams(q)}`);
      host.appendChild(table({
        columns: [
          { key: 'id', label: 'ID', render: (r) => `<span class="mono">${r.id.slice(0, 12)}</span>` },
          { key: 'customerName', label: 'Cliente', render: (r) => who(r, r.customerName, r.customerEmail || '—') },
          { key: 'productName', label: 'Produto' },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b>${fmt.money(r.amount)}</b>` },
          { key: 'methodLabel', label: 'Método', render: (r) => `<span class="chip">${icon('credit-card')}${esc(r.methodLabel)}</span>` },
          { key: 'createdAt', label: 'Data', render: (r) => `<span class="muted tiny">${fmt.dt(r.createdAt)}</span>` },
          { key: 'status', label: 'Status', render: (r) => badge(r.status) },
          {
            key: 'actions', label: '', align: 'right', render: (r) => {
              const holder = h('div', { class: 'flex', style: 'justify-content:flex-end' });
              const more = h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal') });
              more.addEventListener('click', (ev) => { ev.stopPropagation(); openMenu(more, [
                { text: 'Ver detalhes', icon: 'eye', onClick: () => openSale(r.id) },
                { text: 'Copiar ID', icon: 'copy', onClick: () => { navigator.clipboard?.writeText(r.id); toast('success', 'ID copiado'); } },
                { text: 'Ver cliente', icon: 'user', onClick: () => openCustomer(r.customerId) }
              ]); });
              holder.appendChild(more);
              return holder;
            }
          }
        ],
        rows: data.rows,
        onRowClick: (r) => openSale(r.id),
        empty: emptyState({ icon: 'shopping-cart', title: 'Nenhuma venda encontrada', text: 'Ajuste os filtros ou pesquise por outro termo.' })
      }));
      host.appendChild(pager({ page: data.page, pages: data.pages, total: data.total, pageSize: data.pageSize, onPage: (p) => { q.page = p; load(); } }));
      host.insertBefore(h('div', { class: 'card-head', style: 'border-bottom:0;padding-bottom:0' },
        h('div', {}, h('h3', { text: `${fmt.num(data.total)} venda(s)` }), h('p', { text: `Total no filtro: ${fmt.money(data.totalAmount)}` }))
      ), host.firstChild);
    } catch (error) { host.appendChild(note(error.message, { warn: true })); }
    refreshIcons();
  }
  await load();
}

/* ============================= TRANSAÇÕES ============================= */
export async function transactions(el) {
  const q = { status: 'all', search: '', page: 1 };
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  async function openTx(id) {
    try {
      const { transaction: t } = await API.get(`/api/transactions/${id}`);
      const body = h('div', {});
      body.append(
        h('div', { class: 'flex between', style: 'margin-bottom:18px' },
          h('div', {}, h('div', { style: 'font-size:22px;font-weight:700', text: fmt.money(t.amount) }), h('span', { class: 'mono muted tiny', text: t.id })),
          badge(t.status)
        ),
        h('div', { class: 'card card-pad', style: 'margin-bottom:16px' },
          h('dl', { class: 'dl' },
            dlRow('Cliente', esc(t.customerName)),
            dlRow('Método', esc(t.methodLabel)),
            t.brand ? dlRow('Bandeira', esc(t.brand)) : null,
            t.reason ? dlRow('Motivo da recusa', `<span class="neg">${esc(t.reason)}</span>`) : null,
            dlRow('Venda', `<span class="mono">${esc(t.orderId)}</span>`),
            dlRow('Data', fmt.dt(t.createdAt))
          )),
        h('h4', { style: 'margin:0 0 12px', text: 'Histórico de processamento' }),
        timeline(t.history)
      );
      openDrawer({ title: 'Detalhes da transação', body });
    } catch (e) { toast('error', 'Erro', e.message); }
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Transações', subtitle: 'Acompanhe cada tentativa de pagamento', actions: [btn({ text: 'Atualizar', icon: 'refresh-cw', variant: 'primary', onClick: () => load() })] }));

    const host = h('div', { class: 'card' });
    view.appendChild(host);
    try {
      const data = await API.get(`/api/transactions?${new URLSearchParams(q)}`);
      host.appendChild(tabs({
        value: q.status,
        items: [
          { value: 'all', label: 'Todas', count: data.counts.all },
          { value: 'approved', label: 'Aprovadas', count: data.counts.approved },
          { value: 'pending', label: 'Pendentes', count: data.counts.pending },
          { value: 'refused', label: 'Recusadas', count: data.counts.refused },
          { value: 'canceled', label: 'Canceladas', count: data.counts.canceled }
        ],
        onChange: (v) => { q.status = v; q.page = 1; load(); }
      }));
      host.appendChild(h('div', { style: 'padding:16px 20px 0' }, searchInput({ placeholder: 'Buscar por ID, cliente ou método…', value: q.search, onInput: (v) => { q.search = v; q.page = 1; schedule(); } })));
      const timer = host.dataset;
      host.appendChild(table({
        columns: [
          { key: 'id', label: 'Transação', render: (r) => `<span class="mono">${r.id.slice(0, 12)}</span>` },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b>${fmt.money(r.amount)}</b>` },
          { key: 'customerName', label: 'Cliente' },
          { key: 'methodLabel', label: 'Método', render: (r) => `<span class="chip">${icon('credit-card')}${esc(r.methodLabel)}</span>` },
          { key: 'brand', label: 'Bandeira', render: (r) => r.brand ? esc(r.brand) : '<span class="muted">—</span>' },
          { key: 'reason', label: 'Motivo', render: (r) => r.reason ? `<span class="neg tiny">${esc(r.reason)}</span>` : '<span class="muted">—</span>' },
          { key: 'createdAt', label: 'Data e hora', render: (r) => `<span class="muted tiny">${fmt.dt(r.createdAt)}</span>` },
          { key: 'status', label: 'Status', render: (r) => badge(r.status) }
        ],
        rows: data.rows,
        onRowClick: (r) => openTx(r.id),
        empty: emptyState({ icon: 'arrow-left-right', title: 'Nenhuma transação', text: 'Nada corresponde a esse filtro.' })
      }));
      host.appendChild(pager({ page: data.page, pages: data.pages, total: data.total, pageSize: 12, onPage: (p) => { q.page = p; load(); } }));
      void timer;
    } catch (error) { host.appendChild(note(error.message, { warn: true })); }
    refreshIcons();
  }
  let sched;
  function schedule() { clearTimeout(sched); sched = setTimeout(load, 320); }
  await load();
}

/* =============================== CLIENTES =============================== */
export async function customers(el) {
  const pendingSearch = sessionStorage.getItem('pc_search');
  if (pendingSearch) sessionStorage.removeItem('pc_search');
  let search = pendingSearch || ''; let page = 1;
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  function newCustomer() {
    const name = h('input', { class: 'input', placeholder: 'Nome completo' });
    const email = h('input', { class: 'input', type: 'email', placeholder: 'cliente@email.com' });
    const phone = h('input', { class: 'input', placeholder: '+55 (11) 90000-0000' });
    const errBox = h('div', {});
    const m = openModal({
      title: 'Novo cliente',
      body: h('div', {}, field({ label: 'Nome', input: name }), field({ label: 'E-mail', input: email }), field({ label: 'Telefone', input: phone }), errBox),
      footer: [
        btn({ text: 'Cancelar', onClick: () => m.close() }),
        btn({
          text: 'Cadastrar', variant: 'primary', onClick: async () => {
            errBox.innerHTML = '';
            try { await API.post('/api/customers', { name: name.value, email: email.value, phone: phone.value }); toast('success', 'Cliente cadastrado'); m.close(); load(); }
            catch (e) { errBox.appendChild(note(e.message, { warn: true })); }
          }
        })
      ]
    });
  }

  async function openCustomer(id) {
    try {
      const d = await API.get(`/api/customers/${id}`);
      const c = d.customer;
      const body = h('div', {});
      body.append(
        h('div', { class: 'flex', style: 'gap:14px;margin-bottom:18px' },
          h('span', { class: 'avatar', style: 'width:52px;height:52px;font-size:18px', text: fmt.initials(c.name) }),
          h('div', {}, h('div', { style: 'font-size:17px;font-weight:600', text: c.name }), h('div', { class: 'muted tiny', text: c.email }))
        ),
        h('div', { class: 'card card-pad', style: 'margin-bottom:16px' },
          h('dl', { class: 'dl' },
            dlRow('Telefone', esc(c.phone || '—')),
            dlRow('Documento', esc(c.document || '—')),
            c.discord ? dlRow('Discord', esc(c.discord)) : null,
            dlRow('Total gasto', `<b class="pos">${fmt.money(c.totalSpent)}</b>`),
            dlRow('Pedidos', fmt.num(c.orders)),
            dlRow('Última compra', c.lastPurchaseAt ? fmt.dt(c.lastPurchaseAt) : '—'),
            dlRow('Cadastro', fmt.date(c.createdAt))
          )),
        h('h4', { style: 'margin:0 0 12px', text: 'Histórico de compras' }),
        d.purchases.length ? h('div', { class: 'list', style: 'border:1px solid var(--border-soft);border-radius:12px;overflow:hidden' },
          d.purchases.map((p) => h('div', { class: 'list-row' },
            h('span', { class: 'li-ic', html: icon('shopping-bag') }),
            h('div', { class: 'li-main' }, h('b', { text: p.productName }), h('span', { text: fmt.dt(p.createdAt) })),
            h('span', { class: 'li-amt', text: fmt.money(p.amount) })
          ))) : emptyState({ icon: 'shopping-bag', title: 'Sem compras ainda' }),
        d.subscriptions.length ? h('div', { style: 'margin-top:18px' }, h('h4', { style: 'margin:0 0 12px', text: 'Assinaturas' }),
          h('div', { class: 'list', style: 'border:1px solid var(--border-soft);border-radius:12px;overflow:hidden' },
            d.subscriptions.map((s) => h('div', { class: 'list-row' },
              h('span', { class: 'li-ic', html: icon('repeat') }),
              h('div', { class: 'li-main' }, h('b', { text: s.productName }), h('span', { text: `${fmt.money(s.amount)} / mês` })),
              h('span', { html: badge(s.status) })
            )))) : null
      );
      openDrawer({ title: 'Perfil do cliente', body });
    } catch (e) { toast('error', 'Erro', e.message); }
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Clientes', subtitle: 'CRM integrado da Nex Pay', actions: [btn({ text: 'Novo cliente', icon: 'user-plus', variant: 'primary', onClick: newCustomer })] }));
    const host = h('div', { class: 'card' });
    view.appendChild(host);
    try {
      const data = await API.get(`/api/customers?search=${encodeURIComponent(search)}&page=${page}`);
      host.appendChild(h('div', { style: 'padding:16px 20px 0' }, searchInput({ placeholder: 'Buscar por nome ou e-mail…', value: search, onInput: (v) => { search = v; page = 1; schedule(); } })));
      host.appendChild(table({
        columns: [
          { key: 'name', label: 'Cliente', render: (r) => who(r, r.name, r.email) },
          { key: 'totalSpent', label: 'Total gasto', align: 'right', render: (r) => `<b>${fmt.money(r.totalSpent)}</b>` },
          { key: 'orders', label: 'Pedidos', align: 'right', render: (r) => fmt.num(r.orders) },
          { key: 'lastPurchaseAt', label: 'Última compra', render: (r) => r.lastPurchaseAt ? fmt.dt(r.lastPurchaseAt) : '<span class="muted">—</span>' },
          { key: 'createdAt', label: 'Cadastro', render: (r) => `<span class="muted tiny">${fmt.date(r.createdAt)}</span>` },
          {
            key: 'actions', label: '', align: 'right', render: (r) => {
              const holder = h('div', { class: 'flex', style: 'justify-content:flex-end' });
              const more = h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal') });
              more.addEventListener('click', (ev) => { ev.stopPropagation(); openMenu(more, [
                { text: 'Ver perfil', icon: 'eye', onClick: () => openCustomer(r.id) },
                { text: 'Copiar e-mail', icon: 'copy', onClick: () => { navigator.clipboard?.writeText(r.email); toast('success', 'E-mail copiado'); } },
                { sep: true },
                {
                  text: 'Remover cliente', icon: 'trash-2', danger: true, onClick: async () => {
                    if (!(await confirmDialog({ title: 'Remover cliente', message: `Remover ${r.name}? Esta ação não pode ser desfeita.`, confirmText: 'Remover', danger: true }))) return;
                    try { await API.del(`/api/customers/${r.id}`); toast('success', 'Cliente removido'); load(); } catch (e) { toast('error', 'Erro', e.message); }
                  }
                }
              ]); });
              holder.appendChild(more);
              return holder;
            }
          }
        ],
        rows: data.rows,
        onRowClick: (r) => openCustomer(r.id),
        empty: emptyState({ icon: 'users', title: 'Nenhum cliente', text: 'Cadastre o primeiro cliente da sua base.' })
      }));
      host.appendChild(pager({ page: data.page, pages: data.pages, total: data.total, pageSize: 12, onPage: (p) => { page = p; load(); } }));
    } catch (error) { host.appendChild(note(error.message, { warn: true })); }
    refreshIcons();
  }
  let sched;
  function schedule() { clearTimeout(sched); sched = setTimeout(load, 320); }
  await load();
}

/* =============================== PRODUTOS =============================== */
export async function products(el) {
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  function form(product = null) {
    const name = h('input', { class: 'input', value: product?.name || '', placeholder: 'Ex.: Curso Premium' });
    const price = h('input', { class: 'input', type: 'number', step: '0.01', min: '0', value: product?.price ?? '', placeholder: '0,00' });
    const desc = h('textarea', { class: 'input', rows: '3', placeholder: 'Descrição do produto' });
    desc.value = product?.description || '';
    const active = h('button', { class: `switch${product ? (product.active ? ' on' : '') : ' on'}`, type: 'button' });
    active.addEventListener('click', () => active.classList.toggle('on'));
    const errBox = h('div', {});
    const m = openModal({
      title: product ? 'Editar produto' : 'Novo produto',
      body: h('div', {},
        h('div', { class: 'row row-2' }, field({ label: 'Nome', input: name }), field({ label: 'Preço (R$)', input: price })),
        field({ label: 'Descrição', input: desc }),
        h('div', { class: 'flex between', style: 'margin-top:4px' }, h('span', { class: 'muted tiny', text: 'Produto ativo' }), active),
        errBox
      ),
      footer: [
        btn({ text: 'Cancelar', onClick: () => m.close() }),
        btn({
          text: product ? 'Salvar' : 'Criar produto', variant: 'primary', onClick: async () => {
            errBox.innerHTML = '';
            name.classList.remove('invalid'); price.classList.remove('invalid');
            const payload = { name: name.value, price: Number(price.value), description: desc.value, active: active.classList.contains('on') };
            try {
              if (product) await API.put(`/api/products/${product.id}`, payload);
              else await API.post('/api/products', payload);
              toast('success', product ? 'Produto atualizado' : 'Produto criado');
              m.close(); load();
            } catch (e) {
              if (e.data?.errors?.name) name.classList.add('invalid');
              if (e.data?.errors?.price) price.classList.add('invalid');
              errBox.appendChild(note(e.data?.errors ? Object.values(e.data.errors).join(' ') : e.message, { warn: true }));
            }
          }
        })
      ]
    });
    refreshIcons();
  }

  async function generateLink(p) {
    try { const { link } = await API.post('/api/payment-links', { productId: p.id }); navigator.clipboard?.writeText(link.url); toast('success', 'Link de pagamento criado', link.url); }
    catch (e) { toast('error', 'Erro', e.message); }
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Produtos', subtitle: 'Catálogo e links de pagamento', actions: [btn({ text: 'Novo produto', icon: 'plus', variant: 'primary', onClick: () => form() })] }));
    const host = h('div', { class: 'card' });
    view.appendChild(host);
    try {
      const { rows } = await API.get('/api/products');
      host.appendChild(table({
        columns: [
          {
            key: 'name', label: 'Produto', render: (r) => `<div class="cell-who"><span class="avatar" style="border-radius:9px">${icon('package')}</span><div class="who-meta"><b>${esc(r.name)}</b><span>${esc((r.description || '').slice(0, 46) || '—')}</span></div></div>`
          },
          { key: 'price', label: 'Preço', align: 'right', render: (r) => `<b>${fmt.money(r.price)}</b>` },
          { key: 'sales', label: 'Vendas', align: 'right', render: (r) => fmt.num(r.sales) },
          { key: 'revenue', label: 'Receita', align: 'right', render: (r) => fmt.money(r.revenue) },
          { key: 'active', label: 'Status', render: (r) => r.active ? '<span class="badge ok"><i></i>Ativo</span>' : '<span class="badge neutral"><i></i>Inativo</span>' },
          {
            key: 'actions', label: '', align: 'right', render: (r) => {
              const holder = h('div', { class: 'flex', style: 'justify-content:flex-end' });
              const more = h('button', { class: 'icon-btn', style: 'width:30px;height:30px', html: icon('more-horizontal') });
              more.addEventListener('click', (ev) => { ev.stopPropagation(); openMenu(more, [
                { text: 'Editar', icon: 'pencil', onClick: () => form(r) },
                { text: r.active ? 'Desativar' : 'Ativar', icon: r.active ? 'eye-off' : 'eye', onClick: async () => { try { await API.patch(`/api/products/${r.id}/toggle`); toast('success', 'Status atualizado'); load(); } catch (e) { toast('error', 'Erro', e.message); } } },
                { text: 'Gerar link de pagamento', icon: 'link', onClick: () => generateLink(r) },
                { sep: true },
                {
                  text: 'Excluir produto', icon: 'trash-2', danger: true, onClick: async () => {
                    if (!(await confirmDialog({ title: 'Excluir produto', message: `Excluir "${r.name}"? Esta ação não pode ser desfeita.`, confirmText: 'Excluir', danger: true }))) return;
                    try { await API.del(`/api/products/${r.id}`); toast('success', 'Produto excluído'); load(); } catch (e) { toast('error', 'Erro', e.message); }
                  }
                }
              ]); });
              holder.appendChild(more);
              return holder;
            }
          }
        ],
        rows,
        empty: emptyState({ icon: 'package', title: 'Nenhum produto', text: 'Crie seu primeiro produto para começar a vender.', action: btn({ text: 'Criar produto', icon: 'plus', variant: 'primary', onClick: () => form() }) })
      }));
    } catch (error) { host.appendChild(note(error.message, { warn: true })); }
    refreshIcons();
  }
  await load();
}
