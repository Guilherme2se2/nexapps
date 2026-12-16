/* Nex Pay — Financeiro e Relatórios */
import { API, fmt, h, icon, esc, toast, renderChart, openDrawer, openModal, refreshIcons } from '../core.js';
import { pageHead, btn, card, table, badge, emptyState, seg, select, field, dlRow, note } from '../ui.js';

const PERIODS = [
  { value: 'today', label: 'Hoje' },
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
  { value: '90d', label: '90 dias' },
  { value: '12m', label: '12 meses' },
  { value: 'all', label: 'Tudo' }
];
const TX_TYPES = [
  { value: 'all', label: 'Todos os lançamentos' },
  { value: 'in', label: 'Entradas' },
  { value: 'fee', label: 'Taxas' },
  { value: 'refund', label: 'Reembolsos' },
  { value: 'withdrawal', label: 'Saques' }
];
const KIND_ICON = { in: 'arrow-down-left', fee: 'percent', refund: 'undo-2', withdrawal: 'banknote' };

/* =============================== FINANCEIRO =============================== */
export async function finance(el) {
  let period = '30d'; let type = 'all';
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  function money3(label, value, sub, cls = '') {
    return h('article', { class: 'kpi' },
      h('div', { class: 'kpi-top' }, h('span', { class: 'lbl', text: label }), h('span', { class: 'kpi-ic', html: icon('wallet') })),
      h('div', { class: `kpi-val ${cls}`, text: fmt.money(value) }),
      h('div', { class: 'kpi-foot' }, h('div', { class: 'kpi-sub', text: sub }))
    );
  }

  async function withdraw(balance, feePercent, destination) {
    const amount = h('input', { class: 'input', type: 'number', step: '0.01', min: '0', placeholder: '0,00', value: balance.available.toFixed(2) });
    const dest = h('input', { class: 'input', value: destination });
    const feeLine = h('div', { class: 'muted tiny', style: 'margin-top:8px' });
    const update = () => {
      const value = Number(amount.value) || 0;
      const fee = value * (feePercent / 100);
      feeLine.innerHTML = `Valor solicitado: <b>${fmt.money(value)}</b> · Taxa (${fmt.pct(feePercent)}): <b>${fmt.money(fee)}</b> · Você recebe: <b class="pos">${fmt.money(value - fee)}</b>`;
    };
    amount.addEventListener('input', update); update();
    const errBox = h('div', {});
    const m = h('div', {},
      field({ label: 'Valor do saque (R$)', input: amount, hint: `Disponível para saque: ${fmt.money(balance.available)}` }),
      field({ label: 'Conta de destino', input: dest }),
      feeLine,
      h('div', { style: 'margin-top:14px' }, note('O pedido é registrado e enviado ao canal de saques no Discord.', {})),
      errBox
    );
    let modal;
    modal = openModal({
      title: 'Solicitar saque',
      body: m,
      footer: [
        btn({ text: 'Cancelar', onClick: () => modal.close() }),
        btn({
          text: 'Solicitar saque', variant: 'primary', icon: 'banknote', onClick: async () => {
            errBox.innerHTML = '';
            try {
              const res = await API.post('/api/withdrawals', { amount: Number(amount.value), destination: dest.value });
              toast('success', 'Saque solicitado', `R$ ${res.withdrawal.amount.toFixed(2)}`);
              if (!res.notified) toast('info', 'Aviso', 'Notificação no Discord não confirmada.');
              modal.close(); load();
            } catch (e) { errBox.appendChild(note(e.message, { warn: true })); }
          }
        })
      ]
    });
    refreshIcons();
  }

  function withdrawalDetails(w) {
    openDrawer({
      title: 'Detalhes do saque',
      body: h('div', {},
        h('div', { class: 'flex between', style: 'margin-bottom:18px' },
          h('div', {}, h('div', { style: 'font-size:22px;font-weight:700', text: fmt.money(w.amount) }), h('span', { class: 'mono muted tiny', text: w.id })),
          badge(w.status)
        ),
        h('div', { class: 'card card-pad' }, h('dl', { class: 'dl' },
          dlRow('Taxa', fmt.money(w.fee)),
          dlRow('Valor líquido', `<b class="pos">${fmt.money(w.amount - w.fee)}</b>`),
          dlRow('Destino', esc(w.destination)),
          dlRow('Solicitado em', fmt.dt(w.createdAt)),
          dlRow('Processado em', w.processedAt ? fmt.dt(w.processedAt) : '—')
        ))
      )
    });
  }

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Financeiro', subtitle: 'Saldo, saques e extrato de movimentações', actions: [btn({ text: 'Atualizar', icon: 'refresh-cw', variant: 'primary', onClick: () => load() })] }));

    let balanceData; let statement;
    try {
      [balanceData, statement] = await Promise.all([
        API.get('/api/withdrawals'),
        API.get(`/api/finance/statement?period=${period}&type=${type}`)
      ]);
    } catch (error) {
      view.appendChild(note(error.message, { warn: true })); return;
    }
    const b = balanceData.balance;

    view.appendChild(h('div', { class: 'kpis' },
      money3('Saldo disponível', b.available, 'Pronto para saque'),
      money3('Saldo pendente', b.pending, 'Aguardando compensação'),
      money3('Bloqueado em disputas', b.blocked, 'Chargebacks em aberto', 'neg')
    ));

    const actions = card({
      title: 'Solicitar saque', subtitle: `Conta de destino: ${balanceData.destination}`,
      body: h('div', {},
        h('div', { class: 'cols-3' },
          statBlock('Total recebido', b.totalReceived),
          statBlock('Total sacado', b.totalWithdrawn),
          statBlock('Taxas acumuladas', b.totalFees)
        ),
        h('div', { class: 'flex between wrap', style: 'margin-top:18px;padding-top:16px;border-top:1px solid var(--border-soft)' },
          h('div', { class: 'muted tiny', html: `Taxa de saque: <b>${fmt.pct(balanceData.feePercent)}</b> · Pendente de saque: <b>${fmt.money(b.pendingWithdrawals)}</b>` }),
          btn({ text: 'Solicitar saque', icon: 'banknote', variant: 'primary', disabled: b.available <= 0, onClick: () => withdraw(b, balanceData.feePercent, balanceData.destination) })
        ),
        balanceData.webhookConfigured ? null : h('div', { style: 'margin-top:14px' }, note('Webhook de saques no Discord não configurado — o aviso automático não será enviado.', { warn: true }))
      )
    });
    view.appendChild(h('div', { class: 'mt' }, actions));

    /* Extrato */
    const statementHost = h('div', {});
    const totals = statement.totals;
    statementHost.append(
      h('div', { style: 'padding:16px 20px 0' }, h('div', { class: 'cols-3' },
        statBlock('Entradas', totals.in, 'pos'),
        statBlock('Saídas', totals.out, 'neg'),
        statBlock('Taxas e estornos', totals.fees + totals.refunds, 'neg')
      )),
      h('div', { style: 'padding:16px 20px 0' }, h('div', { class: 'filters', style: 'margin:0' },
        seg({ options: PERIODS, value: period, onChange: (v) => { period = v; load(); } }),
        select({ options: TX_TYPES, value: type, onChange: (v) => { type = v; load(); } })
      )),
      table({
        columns: [
          { key: 'label', label: 'Lançamento', render: (r) => `<div class="cell-who"><span class="avatar" style="border-radius:9px">${icon(KIND_ICON[r.kind] || 'circle')}</span><div class="who-meta"><b>${esc(r.label)}</b><span>${esc(r.customer || '—')}</span></div></div>` },
          { key: 'at', label: 'Data', render: (r) => `<span class="muted tiny">${fmt.dt(r.at)}</span>` },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b class="${r.amount >= 0 ? 'pos' : 'neg'}">${fmt.money(r.amount)}</b>` }
        ],
        rows: statement.rows,
        empty: emptyState({ icon: 'receipt', title: 'Sem lançamentos', text: 'Nenhuma movimentação encontrada neste filtro.' })
      })
    );
    view.appendChild(h('div', { class: 'mt' }, card({ title: 'Extrato de movimentações', subtitle: 'Entradas, taxas, estornos e saques', padded: false, body: statementHost })));

    /* Histórico de saques */
    view.appendChild(h('div', { class: 'mt' }, card({
      title: 'Histórico de saques', subtitle: 'Últimas solicitações', padded: false,
      body: table({
        columns: [
          { key: 'id', label: 'Saque', render: (r) => `<span class="mono">${r.id.slice(0, 12)}</span>` },
          { key: 'destination', label: 'Destino', render: (r) => esc(r.destination) },
          { key: 'amount', label: 'Valor', align: 'right', render: (r) => `<b>${fmt.money(r.amount)}</b>` },
          { key: 'fee', label: 'Taxa', align: 'right', render: (r) => fmt.money(r.fee) },
          { key: 'createdAt', label: 'Solicitado', render: (r) => `<span class="muted tiny">${fmt.dt(r.createdAt)}</span>` },
          { key: 'status', label: 'Status', render: (r) => badge(r.status) }
        ],
        rows: balanceData.rows,
        onRowClick: (r) => withdrawalDetails(r),
        empty: emptyState({ icon: 'banknote', title: 'Nenhum saque', text: 'Suas solicitações de saque aparecerão aqui.' })
      })
    })));

    refreshIcons();
  }

  function statBlock(label, value, cls = '') {
    return h('div', {},
      h('div', { class: 'muted tiny', text: label }),
      h('div', { class: cls, style: 'font-size:19px;font-weight:700;letter-spacing:-.03em;margin-top:3px;font-variant-numeric:tabular-nums', text: fmt.money(value) })
    );
  }

  await load();
}

/* =============================== RELATÓRIOS =============================== */
export async function reports(el) {
  let range = '30d';
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  async function load() {
    view.innerHTML = '';
    view.appendChild(pageHead({
      title: 'Relatórios', subtitle: 'Análise de desempenho e resultados',
      actions: [
        seg({ options: PERIODS, value: range, onChange: (v) => { range = v; load(); } }),
        btn({ text: 'Exportar CSV', icon: 'download', onClick: () => API.download(`/api/sales/export?period=${range}`) }),
        btn({ text: 'Atualizar', icon: 'refresh-cw', variant: 'primary', onClick: () => load() })
      ]
    }));

    let data;
    try { data = await API.get(`/api/reports?range=${range}`); }
    catch (error) { view.appendChild(note(error.message, { warn: true })); return; }

    const body = h('div', { class: 'stagger' });
    view.appendChild(body);

    body.appendChild(h('div', { class: 'kpis' },
      reportKpi('Receita bruta', fmt.money(data.revenue), 'trending-up'),
      reportKpi('Receita líquida', fmt.money(data.net), 'wallet'),
      reportKpi('Taxas', fmt.money(data.fees), 'percent'),
      reportKpi('Vendas', fmt.num(data.sales), 'shopping-cart'),
      reportKpi('Conversão', fmt.pct(data.conversion), 'target'),
      reportKpi('Reembolsos + chargebacks', fmt.money(data.refunds + data.chargebacks), 'undo-2')
    ));

    const chartCard = card({
      title: 'Receita por dia', subtitle: `Período: ${data.range}`,
      body: h('div', {},
        h('div', { class: 'chart-wrap', id: 'reportChart' }),
        h('div', { class: 'chart-x' }, h('span', { text: data.timeline[0] ? fmt.date(data.timeline[0].date) : '' }), h('span', { text: data.timeline.length ? fmt.date(data.timeline[data.timeline.length - 1].date) : '' }))
      )
    });

    const methodBars = h('div', {});
    const maxMethod = Math.max(...data.byMethod.map((m) => m.revenue), 1);
    if (!data.byMethod.length) methodBars.appendChild(emptyState({ icon: 'credit-card', title: 'Sem dados', text: 'Nenhuma venda no período.' }));
    data.byMethod.forEach((m) => methodBars.appendChild(h('div', { class: 'mbar' },
      h('div', { class: 'mbar-head' }, h('span', { class: 'm', html: `${icon('credit-card')}<span>${esc(m.label)}</span>` }), h('span', { class: 'v', text: `${fmt.money(m.revenue)} · ${m.sales} vendas` })),
      h('div', { class: 'track' }, h('div', { class: 'fill', dataset: { fill: m.revenue } }))
    )));
    setTimeout(() => methodBars.querySelectorAll('.fill').forEach((f) => { f.style.width = `${Math.max(4, (Number(f.dataset.fill) / maxMethod) * 100)}%`; }), 60);

    body.appendChild(h('div', { class: 'cols-main mt' },
      chartCard,
      card({ title: 'Receita por método', subtitle: 'Distribuição no período', body: methodBars })
    ));

    body.appendChild(h('div', { class: 'mt' }, card({
      title: 'Produtos por receita', subtitle: 'Ranking do período', padded: false,
      body: table({
        columns: [
          { key: 'name', label: 'Produto' },
          { key: 'sales', label: 'Vendas', align: 'right', render: (r) => fmt.num(r.sales) },
          { key: 'revenue', label: 'Receita', align: 'right', render: (r) => `<b>${fmt.money(r.revenue)}</b>` },
          { key: 'ticket', label: 'Ticket médio', align: 'right', render: (r) => fmt.money(r.sales ? r.revenue / r.sales : 0) },
          { key: 'share', label: 'Participação', align: 'right', render: (r) => `<span class="muted">${fmt.pct(data.revenue ? (r.revenue / data.revenue) * 100 : 0)}</span>` }
        ],
        rows: data.byProduct,
        empty: emptyState({ icon: 'package', title: 'Sem produtos vendidos', text: 'Nenhuma venda registrada no período.' })
      })
    })));

    const host = document.getElementById('reportChart');
    if (host) {
      const labels = data.timeline.map((t) => fmt.date(t.date));
      const current = data.timeline.map((t) => t.revenue);
      renderChart(host, { labels, current, previous: [], formatter: (v) => fmt.money(v) });
    }
    refreshIcons();
  }

  function reportKpi(label, value, ic) {
    return h('article', { class: 'kpi' },
      h('div', { class: 'kpi-top' }, h('span', { class: 'lbl', text: label }), h('span', { class: 'kpi-ic', html: icon(ic) })),
      h('div', { class: 'kpi-val', text: value })
    );
  }

  await load();
}
