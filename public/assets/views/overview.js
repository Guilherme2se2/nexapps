/* Nex Pay — Visão geral */
import { API, fmt, h, icon, state, sparkline, renderChart, refreshIcons, toast, skeletonKpis } from '../core.js';
import { pageHead, btn, card, seg, table, who, badge, emptyState, note, afterRender } from '../ui.js';

const RANGES = [
  { value: 'today', label: 'Hoje' },
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
  { value: '90d', label: '90 dias' },
  { value: '12m', label: '12 meses' },
  { value: 'all', label: 'Tudo' }
];

const KPI_DEFS = [
  { key: 'revenue', label: 'Faturamento total', icon: 'trending-up', kind: 'money', tip: 'Soma de todas as vendas aprovadas no período selecionado.' },
  { key: 'approved', label: 'Vendas aprovadas', icon: 'check-circle', kind: 'num', tip: 'Quantidade de vendas com pagamento confirmado.' },
  { key: 'refused', label: 'Vendas recusadas', icon: 'x-circle', kind: 'num', invert: true, tip: 'Tentativas de pagamento recusadas pela adquirente.' },
  { key: 'conversion', label: 'Taxa de conversão', icon: 'percent', kind: 'pct', tip: 'Vendas aprovadas divididas pelo total de tentativas.' },
  { key: 'ticket', label: 'Ticket médio', icon: 'receipt', kind: 'money', tip: 'Valor médio por venda aprovada.' },
  { key: 'balance', label: 'Saldo disponível', icon: 'wallet', kind: 'money', tip: 'Valor líquido disponível para saque agora.' }
];

function greeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Bom dia';
  if (hr < 18) return 'Boa tarde';
  return 'Boa noite';
}

function kpiCard(def, data) {
  const value = def.kind === 'money' ? fmt.money(data.value) : def.kind === 'pct' ? fmt.pct(data.value) : fmt.num(data.value);
  const change = Number(data.change) || 0;
  const good = def.invert ? change < 0 : change > 0;
  const dir = change === 0 ? 'flat' : good ? 'up' : 'down';
  const arrow = change === 0 ? 'minus' : change > 0 ? 'arrow-up-right' : 'arrow-down-right';
  const prevLabel = def.kind === 'money' ? fmt.money(data.prev) : def.kind === 'pct' ? fmt.pct(data.prev) : fmt.num(data.prev);
  return h('article', { class: 'kpi' },
    h('div', { class: 'kpi-top' },
      h('span', { class: 'lbl' }, def.label,
        h('span', { class: 'tip' }, icon('help-circle'), h('span', { class: 'tip-body', text: def.tip }))),
      h('span', { class: 'kpi-ic', html: icon(def.icon) })
    ),
    h('div', { class: 'kpi-val', text: value }),
    h('div', { class: 'kpi-foot' },
      h('div', {},
        h('span', { class: `delta ${dir}`, html: `${icon(arrow)}${change > 0 ? '+' : ''}${fmt.pct(change)}` }),
        h('div', { class: 'kpi-sub', text: `vs. ${prevLabel}` })
      ),
      h('div', { html: sparkline(data.spark, { w: 84, h: 30 }) })
    )
  );
}

export async function render(el) {
  let range = localStorage.getItem('pc_overview_range') || '30d';

  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({
      title: `${greeting()}, ${String((state.user?.name || 'administrador').split(' ')[0])}`,
      subtitle: new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }),
      actions: [
        seg({ options: RANGES, value: range, onChange: (v) => { range = v; localStorage.setItem('pc_overview_range', v); load(); } }),
        btn({ text: 'Exportar', icon: 'download', onClick: () => API.download(`/api/sales/export?period=${range}`) }),
        btn({ text: 'Atualizar', icon: 'refresh-cw', variant: 'primary', onClick: () => load() })
      ]
    }));
    const body = h('div', { class: 'stagger' });
    view.appendChild(body);
    body.appendChild(skeletonKpis(6));

    let data;
    try { data = await API.get(`/api/overview?range=${range}`); }
    catch (error) { toast('error', 'Falha ao carregar', error.message); body.innerHTML = ''; body.appendChild(note(error.message, { warn: true })); return; }

    body.innerHTML = '';

    /* KPIs */
    const kpis = h('div', { class: 'kpis' });
    KPI_DEFS.forEach((def) => kpis.appendChild(kpiCard(def, data.kpis[def.key])));
    body.appendChild(kpis);

    /* Gráfico + métodos */
    const chartBody = h('div', {});
    chartBody.append(
      h('div', { class: 'flex between wrap', style: 'margin-bottom:14px' },
        h('div', {},
          h('div', { class: 'muted tiny', text: data.range.label }),
          h('div', { id: 'revTotal', style: 'font-size:26px;font-weight:700;letter-spacing:-.035em;font-variant-numeric:tabular-nums' })
        ),
        h('div', { class: 'chart-legend' },
          h('span', { html: '<i class="solid"></i>Período atual' }),
          h('span', { html: '<i class="dash"></i>Período anterior' })
        )
      ),
      h('div', { class: 'chart-wrap', id: 'chartHost' })
    );
    const cols = h('div', { class: 'cols-main mt' },
      card({ title: 'Faturamento', subtitle: 'Evolução das vendas aprovadas', body: chartBody, padded: true, actions: [btn({ text: 'Atualizar', icon: 'refresh-cw', size: 'sm', onClick: () => load() })] }),
      (() => {
        const max = Math.max(...data.paymentMethods.map((m) => m.amount), 1);
        const bars = h('div', {});
        if (!data.paymentMethods.length) bars.appendChild(emptyState({ icon: 'credit-card', title: 'Sem pagamentos', text: 'Nenhuma transação no período.' }));
        data.paymentMethods.forEach((m) => {
          bars.appendChild(h('div', { class: 'mbar' },
            h('div', { class: 'mbar-head' },
              h('span', { class: 'm', html: `${icon('credit-card')}<span>${m.label}</span>` }),
              h('span', { class: 'v', text: `${fmt.money(m.amount)} · ${m.count}` })
            ),
            h('div', { class: 'track' }, h('div', { class: 'fill', dataset: { fill: m.amount } }))
          ));
        });
        setTimeout(() => { bars.querySelectorAll('.fill').forEach((f) => { f.style.width = `${Math.max(4, (Number(f.dataset.fill) / max) * 100)}%`; }); }, 60);
        const approve = data.approvalRate;
        return card({
          title: 'Métodos de pagamento', subtitle: 'Distribuição no período',
          body: h('div', {},
            bars,
            h('div', { style: 'margin-top:18px;padding-top:16px;border-top:1px solid var(--border-soft)' },
              h('div', { class: 'flex between' }, h('span', { class: 'muted tiny', text: 'Taxa de aprovação' }), h('b', { text: fmt.pct(approve) })),
              h('div', { class: 'track', style: 'margin-top:10px' }, h('div', { class: 'fill', style: `width:${approve}%` }))
            )
          )
        });
      })()
    );
    body.appendChild(cols);

    /* Atividade recente + laterais */
    const activity = card({
      title: 'Atividade recente', subtitle: 'Últimas transações processadas', padded: false,
      body: table({
        columns: [
          { key: 'customerName', label: 'Cliente', render: (r) => who(r, r.customerName, r.methodLabel) },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b>${fmt.money(r.amount)}</b>` },
          { key: 'method', label: 'Método', render: (r) => `<span class="chip">${icon('credit-card')}${r.methodLabel}</span>` },
          { key: 'status', label: 'Status', render: (r) => badge(r.status) },
          { key: 'createdAt', label: 'Horário', align: 'right', render: (r) => `<span class="muted tiny">${fmt.dt(r.createdAt)}</span>` }
        ],
        rows: data.recentTransactions,
        empty: emptyState({ icon: 'activity', title: 'Sem transações', text: 'As transações aparecerão aqui.' })
      })
    });

    const side = h('div', { class: 'grid' });
    side.appendChild(card({
      title: 'Produtos mais vendidos', subtitle: 'Por faturamento', padded: false,
      body: data.topProducts.length ? h('div', { class: 'list' }, data.topProducts.map((p, i) => h('div', { class: 'list-row' },
        h('span', { class: 'li-ic', html: icon(i === 0 ? 'trophy' : 'package') }),
        h('div', { class: 'li-main' }, h('b', { text: p.name }), h('span', { text: `${p.sales} vendas` })),
        h('span', { class: 'li-amt', text: fmt.money(p.revenue) })
      ))) : emptyState({ icon: 'package', title: 'Sem produtos vendidos' })
    }));
    side.appendChild(card({
      title: 'Últimas movimentações', subtitle: 'Entradas e saídas', padded: false,
      body: data.movements.length ? h('div', { class: 'list' }, data.movements.map((mv) => h('div', { class: 'list-row' },
        h('span', { class: 'li-ic', html: icon(mv.type === 'in' ? 'arrow-down-left' : 'arrow-up-right') }),
        h('div', { class: 'li-main' }, h('b', { text: mv.label }), h('span', { text: fmt.rel(mv.at) })),
        h('span', { class: `li-amt ${mv.amount >= 0 ? 'pos' : 'neg'}`, text: fmt.money(mv.amount) })
      ))) : emptyState({ icon: 'list', title: 'Sem movimentações' })
    }));
    body.appendChild(h('div', { class: 'cols-main mt' }, activity, side));

    /* Saldo resumo */
    const b = data.balance;
    body.appendChild(h('div', { class: 'cols-3 mt' },
      card({ title: 'Saldo disponível', body: h('div', { class: 'kpi-val', text: fmt.money(b.available) }) }),
      card({ title: 'Saldo pendente', body: h('div', { class: 'kpi-val', text: fmt.money(b.pending) }) }),
      card({ title: 'Taxas do período', body: h('div', { class: 'kpi-val', text: fmt.money(data.fees) }) })
    ));

    document.getElementById('revTotal').textContent = fmt.money(data.chart.current.reduce((a, v) => a + v, 0));
    const host = document.getElementById('chartHost');
    if (host) renderChart(host, { labels: data.chart.labels, current: data.chart.current, previous: data.chart.previous, formatter: (v) => fmt.money(v) });
    afterRender();
  }

  await load();
}
