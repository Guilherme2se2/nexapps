/* =========================================================
   Nex Pay — shell do painel
   Guarda de sessão, sidebar, topbar, busca global, notificações
   e roteador por hash com carregamento sob demanda das views.
   ========================================================= */
import { API, h, icon, esc, fmt, state, toast, openMenu, confirmDialog, refreshIcons } from './core.js';

/* ------------------------------- Rotas ------------------------------- */
const NAV = [
  { title: 'Gerenciamento', items: [
    { id: 'overview', label: 'Visão geral', icon: 'layout-dashboard' },
    { id: 'sales', label: 'Vendas', icon: 'shopping-cart' },
    { id: 'transactions', label: 'Transações', icon: 'arrow-left-right' },
    { id: 'customers', label: 'Clientes', icon: 'users' },
    { id: 'products', label: 'Produtos', icon: 'package' },
    { id: 'subscriptions', label: 'Assinaturas', icon: 'repeat' },
    { id: 'refunds', label: 'Reembolsos', icon: 'undo-2' },
    { id: 'chargebacks', label: 'Chargebacks', icon: 'shield-alert' }
  ] },
  { title: 'Financeiro', items: [
    { id: 'finance', label: 'Financeiro', icon: 'wallet' },
    { id: 'reports', label: 'Relatórios', icon: 'bar-chart-3' }
  ] },
  { title: 'Ferramentas', items: [
    { id: 'integrations', label: 'Integrações', icon: 'plug' },
    { id: 'coupons', label: 'Cupons', icon: 'ticket-percent' },
    { id: 'payment-links', label: 'Links de pagamento', icon: 'link' }
  ] },
  { title: 'Configurações', items: [
    { id: 'settings', label: 'Configurações', icon: 'settings' }
  ] },
  { title: 'Administração', items: [
    { id: 'admin', label: 'Painel admin', icon: 'shield-check' }
  ] }
];

const ROUTES = {
  overview: { title: 'Visão geral', load: () => import('./views/overview.js').then((m) => m.render) },
  sales: { title: 'Vendas', load: () => import('./views/ops.js').then((m) => m.sales) },
  transactions: { title: 'Transações', load: () => import('./views/ops.js').then((m) => m.transactions) },
  customers: { title: 'Clientes', load: () => import('./views/ops.js').then((m) => m.customers) },
  products: { title: 'Produtos', load: () => import('./views/ops.js').then((m) => m.products) },
  subscriptions: { title: 'Assinaturas', load: () => import('./views/ops2.js').then((m) => m.subscriptions) },
  refunds: { title: 'Reembolsos', load: () => import('./views/ops2.js').then((m) => m.refunds) },
  chargebacks: { title: 'Chargebacks', load: () => import('./views/ops2.js').then((m) => m.chargebacks) },
  finance: { title: 'Financeiro', load: () => import('./views/finance.js').then((m) => m.finance) },
  reports: { title: 'Relatórios', load: () => import('./views/finance.js').then((m) => m.reports) },
  integrations: { title: 'Integrações', load: () => import('./views/platform.js').then((m) => m.integrations) },
  coupons: { title: 'Cupons', load: () => import('./views/platform.js').then((m) => m.coupons) },
  'payment-links': { title: 'Links de pagamento', load: () => import('./views/platform.js').then((m) => m.paymentLinks) },
  settings: { title: 'Configurações', load: () => import('./views/settings.js').then((m) => m.settings) },
  admin: { title: 'Painel admin', load: () => import('./views/admin.js').then((m) => m.admin) }
};

/* ------------------------------- DOM ------------------------------- */
const app = document.getElementById('app');
const nav = document.getElementById('sbNav');
const content = document.getElementById('content');
const crumbs = document.getElementById('crumbs');
const connPill = document.getElementById('connPill');

let currentRoute = null;
let renderToken = 0;

/* --------------------------- Sidebar --------------------------- */
function renderSidebar() {
  nav.innerHTML = '';
  const active = currentRoute;
  NAV.forEach((group) => {
    const g = h('div', { class: 'sb-group' }, h('div', { class: 'sb-title', text: group.title }));
    group.items.forEach((item) => {
      const el = h('a', {
        class: `sb-item${item.id === active ? ' active' : ''}`,
        href: `#/${item.id}`,
        html: `${icon(item.icon)}<span>${esc(item.label)}</span>`
      });
      g.appendChild(el);
    });
    nav.appendChild(g);
  });
  refreshIcons();
}

/* --------------------------- Topbar --------------------------- */
function setCrumbs(title) {
  crumbs.innerHTML = `<span>Painel</span>${icon('chevron-right')}<b>${esc(title)}</b>`;
  refreshIcons();
}

function setConn(enabled, label) {
  connPill.className = `conn${enabled ? '' : ' off'}`;
  connPill.innerHTML = `<i></i><span>${esc(label)}</span>`;
}

let publicConfig = null;

async function loadConnection() {
  try {
    const cfg = await API.get('/api/public/config');
    publicConfig = cfg;
    const ok = cfg.paymentsEnabled && cfg.oauthEnabled;
    setConn(ok, ok ? 'Sistema operacional' : 'Modo limitado');
  } catch { setConn(false, 'Sem conexão'); }
}

/* --------------------------- Suporte --------------------------- */
function mountSupport() {
  const fab = h('button', {
    class: 'support-fab', type: 'button', title: 'Falar com o suporte', 'aria-label': 'Falar com o suporte',
    html: `${icon('message-circle')}<span class="ping"></span>`
  });
  const panel = h('div', { class: 'support-panel' });
  panel.append(
    h('h4', { text: 'Suporte Nex Pay' }),
    h('p', { text: 'Precisa de ajuda? Nosso time responde rapidinho pelos canais abaixo.' })
  );
  const actions = h('div', { class: 'support-actions' });
  actions.appendChild(h('button', {
    class: 'btn btn-primary btn-sm',
    html: `${icon('message-circle')}<span>Conversar no Discord</span>`,
    onclick: () => window.open(publicConfig?.supportInvite || publicConfig?.discordInvite || 'https://discord.com', '_blank')
  }));
  if (publicConfig?.supportEmail) {
    actions.appendChild(h('button', {
      class: 'btn btn-ghost btn-sm',
      html: `${icon('mail')}<span>Enviar e-mail</span>`,
      onclick: () => { window.location.href = `mailto:${publicConfig.supportEmail}?subject=Suporte%20Nex%20Pay`; }
    }));
  }
  actions.appendChild(h('button', {
    class: 'btn btn-ghost btn-sm',
    html: `${icon('book-open')}<span>Ver documentação</span>`,
    onclick: () => { panel.classList.remove('show'); location.hash = '#/integrations'; }
  }));
  panel.appendChild(actions);
  document.body.append(fab, panel);

  fab.addEventListener('click', (e) => { e.stopPropagation(); panel.classList.toggle('show'); });
  document.addEventListener('click', (e) => {
    if (panel.classList.contains('show') && !panel.contains(e.target) && !fab.contains(e.target)) panel.classList.remove('show');
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') panel.classList.remove('show'); });
  refreshIcons();
}

async function openNotifications(anchor) {
  let data;
  try { data = await API.get('/api/notifications'); } catch (e) { return toast('error', 'Erro', e.message); }
  const menu = h('div', { class: 'menu', style: 'min-width:330px;max-height:70vh;overflow:auto' });
  menu.appendChild(h('div', { class: 'lbl', text: `Notificações (${data.unread} não lidas)` }));
  if (!data.rows.length) menu.appendChild(h('div', { class: 'lbl', text: 'Nada por aqui' }));
  data.rows.forEach((n) => {
    menu.appendChild(h('button', { style: 'align-items:flex-start', html: `${icon(n.type === 'success' ? 'check-circle' : n.type === 'warning' ? 'alert-triangle' : 'info')}<span><b style="display:block;font-size:13px">${esc(n.title)}</b><span style="color:var(--muted);font-size:12px">${esc(n.message || '')}</span><br><span style="color:var(--muted-2);font-size:11px">${fmt.rel(n.at)}</span></span>` }));
  });
  menu.appendChild(h('div', { class: 'sep' }));
  menu.appendChild(h('button', { html: `${icon('check-check')}<span>Marcar todas como lidas</span>`, onclick: async () => { await API.post('/api/notifications/read', {}); updateBadge(0); toast('success', 'Notificações lidas'); } }));
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${r.bottom + 8}px`;
  menu.style.left = `${Math.max(10, r.right - menu.offsetWidth)}px`;
  requestAnimationFrame(() => menu.classList.add('show'));
  refreshIcons();
  const close = () => menu.remove();
  setTimeout(() => document.addEventListener('click', close, { once: true }), 0);
}

function updateBadge(count) {
  const btn = document.getElementById('btnNotifications');
  if (!btn) return;
  btn.querySelector('.count')?.remove();
  if (count > 0) btn.appendChild(h('span', { class: 'count', text: String(count) }));
}

async function loadBadge() {
  try { const d = await API.get('/api/notifications'); updateBadge(d.unread); } catch { /* ignora */ }
}

function openGlobalSearch(query) {
  const term = query.trim();
  if (term.length < 2) return;
  const menu = h('div', { class: 'menu', style: 'min-width:360px;max-height:70vh;overflow:auto' });
  menu.appendChild(h('div', { class: 'lbl', text: 'Buscando…' }));
  const input = document.getElementById('globalSearch');
  document.body.appendChild(menu);
  const r = input.getBoundingClientRect();
  menu.style.top = `${r.bottom + 8}px`;
  menu.style.left = `${Math.max(10, r.left)}px`;
  requestAnimationFrame(() => menu.classList.add('show'));

  Promise.allSettled([
    API.get(`/api/sales?search=${encodeURIComponent(term)}&pageSize=4`),
    API.get(`/api/customers?search=${encodeURIComponent(term)}`),
    API.get(`/api/products`)
  ]).then(([sales, customers, products]) => {
    menu.innerHTML = '';
    let total = 0;
    const group = (label, nodes) => { if (!nodes.length) return; total += nodes.length; menu.appendChild(h('div', { class: 'lbl', text: label })); nodes.forEach((n) => menu.appendChild(n)); };
    const saleRows = sales.status === 'fulfilled' ? sales.value.rows.slice(0, 4) : [];
    group('Vendas', saleRows.map((s) => h('button', {
      html: `${icon('shopping-cart')}<span><b style="display:block;font-size:13px">${esc(s.customerName)}</b><span style="color:var(--muted);font-size:12px">${esc(s.productName)} · ${fmt.money(s.amount)}</span></span>`,
      onclick: () => go('sales', term)
    })));
    const custRows = customers.status === 'fulfilled' ? customers.value.rows.slice(0, 4) : [];
    group('Clientes', custRows.map((c) => h('button', {
      html: `${icon('user')}<span><b style="display:block;font-size:13px">${esc(c.name)}</b><span style="color:var(--muted);font-size:12px">${esc(c.email)}</span></span>`,
      onclick: () => go('customers', term)
    })));
    const prodRows = products.status === 'fulfilled' ? products.value.rows.filter((p) => p.name.toLowerCase().includes(term.toLowerCase())).slice(0, 4) : [];
    group('Produtos', prodRows.map((p) => h('button', {
      html: `${icon('package')}<span><b style="display:block;font-size:13px">${esc(p.name)}</b><span style="color:var(--muted);font-size:12px">${fmt.money(p.price)} · ${p.sales} vendas</span></span>`,
      onclick: () => { location.hash = '#/products'; }
    })));
    if (!total) menu.appendChild(h('div', { class: 'lbl', text: 'Nenhum resultado' }));
    refreshIcons();
  });

  const close = () => menu.remove();
  setTimeout(() => document.addEventListener('click', close, { once: true }), 0);
}

/** Navega para uma rota, opcionalmente injetando um termo de busca. */
export function go(route, searchTerm) {
  if (searchTerm) sessionStorage.setItem('pc_search', searchTerm);
  if (location.hash === `#/${route}`) render(); else location.hash = `#/${route}`;
}

/* --------------------------- Router --------------------------- */
async function render() {
  const id = (location.hash.replace(/^#\/?/, '') || 'overview').split('?')[0];
  const route = ROUTES[id] ? id : 'overview';
  if (!ROUTES[id] && id !== 'overview') location.replace('#/overview');
  currentRoute = route;
  renderSidebar();
  setCrumbs(ROUTES[route].title);
  document.title = `${ROUTES[route].title} · Nex Pay`;
  app.classList.remove('nav-open');

  const token = ++renderToken;
  content.innerHTML = '';
  const host = h('div', {});
  content.appendChild(host);
  try {
    const view = await ROUTES[route].load();
    if (token !== renderToken) return;
    await view(host);
    if (token !== renderToken) return;
    refreshIcons();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (error) {
    if (token !== renderToken) return;
    content.innerHTML = '';
    content.appendChild(h('div', { class: 'card card-pad' }, h('h3', { text: 'Não foi possível carregar esta página' }), h('p', { class: 'muted', text: error.message })));
  }
}

/* --------------------------- Boot --------------------------- */
async function boot() {
  let session;
  try { session = await API.get('/api/auth/session'); }
  catch { window.location.href = '/login'; return; }
  if (!session.user) { window.location.href = '/login'; return; }

  state.user = session.user;
  document.getElementById('sbName').textContent = session.user.name;
  document.getElementById('sbEmail').textContent = session.user.email || '—';
  const avatar = document.getElementById('sbAvatar');
  if (session.user.avatar) avatar.innerHTML = `<img src="${esc(session.user.avatar)}" alt="">`;
  else avatar.textContent = fmt.initials(session.user.name);

  if (session.user.provider === 'discord' && !session.isAdmin) {
    bootCustomerDashboard(session.user);
    return;
  }

  try {
    const data = await API.get('/api/settings');
    state.settings = data.settings;
    state.account = data.account;
    document.getElementById('sbPlan').textContent = data.account.plan;
    if (data.settings.appearance?.sidebarCollapsed) app.classList.add('collapsed');
    const plan = data.account.plan;
    if (plan) document.getElementById('sbPlan').textContent = plan;
  } catch { /* segue com defaults */ }

  document.getElementById('sbUser').addEventListener('click', (e) => openMenu(e.currentTarget, [
    { label: state.user.name },
    { text: 'Configurações', icon: 'settings', onClick: () => { location.hash = '#/settings'; } },
    { text: 'Ver site', icon: 'external-link', onClick: () => window.open('/', '_blank') },
    { sep: true },
    {
      text: 'Sair da conta', icon: 'log-out', danger: true, onClick: async () => {
        if (!(await confirmDialog({ title: 'Sair da conta', message: 'Encerrar a sessão neste navegador?', confirmText: 'Sair', danger: true }))) return;
        try { await API.post('/api/auth/logout'); } catch { /* ignora */ }
        window.location.href = '/login';
      }
    }
  ]));

  const collapse = () => {
    const collapsed = app.classList.toggle('collapsed');
    try { API.put('/api/settings/appearance', { sidebarCollapsed: collapsed }); } catch { /* ignora */ }
    refreshIcons();
  };
  document.getElementById('sbCollapse').addEventListener('click', collapse);
  document.getElementById('navToggle').addEventListener('click', () => app.classList.toggle('nav-open'));
  document.getElementById('btnNotifications').addEventListener('click', (e) => openNotifications(e.currentTarget));
  document.getElementById('btnHelp').addEventListener('click', (e) => openMenu(e.currentTarget, [
    { label: 'Atalhos' },
    { html: '', text: 'Ctrl + K — buscar', icon: 'command' },
    { text: 'Esc — fechar diálogos', icon: 'corner-down-left' },
    { sep: true },
    { text: 'Documentação da API', icon: 'book-open', onClick: () => { location.hash = '#/integrations'; } },
    { text: 'Falar no Discord', icon: 'message-circle', onClick: () => window.open('https://discord.com', '_blank') }
  ]));

  const search = document.getElementById('globalSearch');
  let searchTimer;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const value = search.value;
    searchTimer = setTimeout(() => { document.querySelectorAll('.menu').forEach((m) => m.remove()); openGlobalSearch(value); }, 280);
  });
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') search.blur(); });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); search.focus(); search.select(); }
  });

  const mq = window.matchMedia('(max-width: 900px)');
  const applyMq = () => { document.getElementById('navToggle').style.display = mq.matches ? '' : 'none'; };
  mq.addEventListener('change', applyMq); applyMq();
  app.addEventListener('click', (e) => { if (mq.matches && app.classList.contains('nav-open') && e.target === app) app.classList.remove('nav-open'); });

  loadConnection();
  mountSupport();
  loadBadge();
  setInterval(loadBadge, 60000);

  window.addEventListener('hashchange', render);
  render();
}

function bootCustomerDashboard(user) {
  app.classList.add('customer-mode');
  window.currentUserName = user.name || '';
  document.querySelector('.sb-brand b').textContent = 'Nex Pay';
  document.getElementById('sbEnv').textContent = 'Área do cliente';
  document.getElementById('sbPlan').textContent = 'Conta Discord';
  document.querySelector('.sb-collapse').hidden = true;
  document.querySelector('.topbar-search').hidden = true;
  document.querySelector('.topbar-actions').hidden = true;
  nav.innerHTML = '';
  const group = h('div', { class: 'sb-group' },
    h('div', { class: 'sb-title', text: 'Sua conta' }),
    h('a', { class: 'sb-item active', href: '/dashboard.html', html: `${icon('layout-dashboard')}<span>Dashboard</span>` }),
    h('a', { class: 'sb-item customer-my-bots', href: '/meusbots', html: `${icon('bot')}<span>Meus Bots</span>` }),
    h('a', { class: 'sb-item', href: '#customer-withdrawals', html: `${icon('banknote')}<span>Saques</span>` })
  );
  nav.appendChild(group);
  setCrumbs('Dashboard');

  document.getElementById('sbUser').addEventListener('click', (e) => openMenu(e.currentTarget, [
    { label: user.name || 'Conta Discord' },
    { text: 'Meus Bots', icon: 'bot', onClick: () => { window.location.href = '/meusbots'; } },
    { text: 'Ver loja', icon: 'external-link', onClick: () => { window.location.href = '/#planos'; } },
    { sep: true },
    { text: 'Sair da conta', icon: 'log-out', danger: true, onClick: async () => {
      try { await API.post('/api/auth/logout'); } catch { /* ignora */ }
      window.location.href = '/login';
    } }
  ]));

  const navToggle = document.getElementById('navToggle');
  const mq = window.matchMedia('(max-width: 900px)');
  const applyMq = () => { navToggle.style.display = mq.matches ? '' : 'none'; };
  mq.addEventListener('change', applyMq);
  applyMq();
  navToggle.addEventListener('click', () => app.classList.toggle('nav-open'));
  app.addEventListener('click', (e) => { if (mq.matches && app.classList.contains('nav-open') && e.target === app) app.classList.remove('nav-open'); });

  import('./views/my-dashboard.js').then((view) => view.renderMyDashboard(content)).catch((error) => {
    content.textContent = error.message || 'Não foi possível abrir seu dashboard.';
  });
  refreshIcons();
}

boot();
