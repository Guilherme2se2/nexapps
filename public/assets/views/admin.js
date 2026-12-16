/* Nex Pay — Painel admin: monitoramento do sistema, integrações e store */
import { API, fmt, h, icon, toast } from '../core.js';
import { pageHead, btn, card, dlRow, timeline, emptyState } from '../ui.js';

function uptimeLabel(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const d = Math.floor(s / 86400);
  const hh = Math.floor((s % 86400) / 3600);
  const mm = Math.floor((s % 3600) / 60);
  if (d) return `${d}d ${hh}h`;
  if (hh) return `${hh}h ${mm}min`;
  return `${mm}min`;
}

function bytesLabel(n) {
  const v = Math.max(0, Number(n) || 0);
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

function tile({ label, value, sub, icon: ic }) {
  return h('article', { class: 'kpi' },
    h('div', { class: 'kpi-top' },
      h('span', { class: 'lbl', text: label }),
      h('span', { class: 'kpi-ic', html: icon(ic) })),
    h('div', { class: 'kpi-val', text: value }),
    sub ? h('div', { class: 'kpi-foot' }, h('div', { class: 'kpi-sub', text: sub })) : null
  );
}

const COLLECTION_LABELS = {
  customers: 'Clientes', products: 'Produtos', orders: 'Vendas', transactions: 'Transações',
  subscriptions: 'Assinaturas', refunds: 'Reembolsos', chargebacks: 'Chargebacks',
  withdrawals: 'Saques', coupons: 'Cupons', paymentLinks: 'Links de pagamento', webhooks: 'Webhooks'
};

export async function admin(el) {
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  async function sync() {
    try {
      const r = await API.post('/api/storm/sync', {});
      toast('success', 'Sincronização concluída', `${r.created} nova(s) · ${r.updated} atualizada(s)`);
      load();
    } catch (error) {
      toast('error', 'Falha ao sincronizar', error.message);
    }
  }

  async function load() {
    view.innerHTML = '';
    let data;
    try {
      data = await API.get('/api/admin/status');
    } catch (error) {
      view.appendChild(h('div', { class: 'card card-pad' },
        h('h3', { text: 'Não foi possível carregar o painel admin' }),
        h('p', { class: 'muted', text: error.message })));
      return;
    }

    view.appendChild(pageHead({
      title: 'Painel admin',
      subtitle: 'Monitoramento do sistema, integrações e dados do store em tempo real.',
      actions: [
        btn({ text: 'Sincronizar StorM Wallet', icon: 'refresh-cw', variant: 'primary', onClick: sync }),
        btn({ text: 'Ver site', icon: 'external-link', onClick: () => window.open('/', '_blank') })
      ]
    }));

    const totalRecords = Object.values(data.counts).reduce((a, b) => a + b, 0);
    view.appendChild(h('div', { class: 'kpis' },
      tile({ label: 'Uptime do servidor', value: uptimeLabel(data.uptime), sub: `Desde ${fmt.dt(data.startedAt)}`, icon: 'activity' }),
      tile({ label: 'Sessões ativas', value: fmt.num(data.sessions), sub: `${fmt.num(data.team)} usuário(s) na equipe`, icon: 'users' }),
      tile({ label: 'Memória (RSS)', value: bytesLabel(data.memory), sub: `Node ${data.node} · PID ${data.pid}`, icon: 'cpu' }),
      tile({ label: 'Registros no store', value: fmt.num(totalRecords), sub: `Arquivo ${bytesLabel(data.store.size)}`, icon: 'database' })
    ));

    const grid = h('div', { class: 'admin-grid' });

    grid.appendChild(card({
      title: 'Sistema',
      subtitle: 'Ambiente de execução',
      body: h('div', {},
        dlRow('Plataforma', data.platform),
        dlRow('Ambiente', data.environment === 'production' ? 'Produção' : data.environment),
        dlRow('Node.js', data.node),
        dlRow('Sistema operacional', data.os),
        dlRow('Processo', `PID ${data.pid}`),
        dlRow('Uptime', uptimeLabel(data.uptime)),
        dlRow('Store atualizado', data.store.updatedAt ? fmt.dt(data.store.updatedAt) : '—')
      )
    }));

    grid.appendChild(card({
      title: 'Conta',
      subtitle: 'Titular do painel',
      body: h('div', {},
        dlRow('Nome', data.account.name),
        dlRow('E-mail', data.account.email),
        dlRow('Plano', data.account.plan),
        dlRow('Equipe', `${fmt.num(data.team)} usuário(s)`)
      )
    }));

    grid.appendChild(card({
      title: 'Integrações',
      subtitle: 'Serviços conectados via .env',
      body: h('div', { class: 'integ-list' },
        data.integrations.map((it) => h('div', { class: 'integ-row' },
          h('span', { class: 'integ-ic', html: icon(it.configured ? 'check-circle' : 'circle-dashed') }),
          h('div', { class: 'integ-meta' }, h('b', { text: it.name }), h('span', { text: it.category })),
          h('span', { class: `badge ${it.configured ? 'ok' : 'neutral'}`, html: `${it.configured ? icon('check') : icon('minus')}${it.configured ? 'Conectado' : 'Desconectado'}` })
        ))
      )
    }));

    grid.appendChild(card({
      title: 'Dados do store',
      subtitle: 'Registros por coleção',
      body: h('div', {},
        Object.entries(data.counts).map(([key, value]) => dlRow(COLLECTION_LABELS[key] || key, fmt.num(value)))
      )
    }));

    grid.appendChild(card({
      title: 'Atividade recente',
      subtitle: 'Últimos eventos registrados',
      body: data.activity.length
        ? timeline(data.activity.map((a) => ({ label: a.action, at: a.at, detail: a.detail })))
        : emptyState({ icon: 'history', title: 'Sem atividade', text: 'Nenhum evento registrado ainda.' })
    }));

    view.appendChild(grid);
  }

  await load();
}
