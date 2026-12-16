import { API, h, fmt, openModal, refreshIcons } from '../core.js';
import { pageHead, card, emptyState, btn, select } from '../ui.js';

function metric(label, value, iconName, detail) {
  return h('article', { class: 'kpi' },
    h('div', { class: 'kpi-top' },
      h('span', { class: 'lbl', text: label }),
      h('span', { class: 'kpi-ic', html: `<i data-lucide="${iconName}"></i>` })
    ),
    h('div', { class: 'kpi-val', text: value }),
    h('div', { class: 'kpi-foot' }, h('span', { class: 'kpi-sub', text: detail }))
  );
}

function actionLink(label, href, primary = false) {
  return h('a', {
    class: `btn btn-${primary ? 'primary' : 'ghost'}`,
    href,
    html: `${primary ? '<i data-lucide="plus"></i>' : ''}<span>${label}</span>`
  });
}

function configurePix(refresh) {
  const pixType = select({ options: [
    { value: 'cpf', label: 'CPF' }, { value: 'cnpj', label: 'CNPJ' }, { value: 'email', label: 'E-mail' },
    { value: 'phone', label: 'Telefone' }, { value: 'random', label: 'Chave aleatória' }
  ], value: 'cpf' });
  const pixKey = h('input', { class: 'input', maxlength: 200, autocomplete: 'off', placeholder: 'Sua chave Pix' });
  const error = h('div', { class: 'withdrawal-error', role: 'alert' });
  let modal;
  modal = openModal({
    title: 'Cadastrar chave Pix',
    body: h('div', { class: 'withdrawal-form' },
      h('p', { class: 'muted tiny', text: 'Confira os dados antes de salvar. Depois do cadastro, a chave fica permanente e não poderá ser alterada.' }),
      h('label', { class: 'field' }, h('span', { text: 'Tipo de chave Pix' }), pixType),
      h('label', { class: 'field' }, h('span', { text: 'Chave Pix' }), pixKey), error
    ),
    footer: [
      btn({ text: 'Cancelar', onClick: () => modal.close() }),
      btn({ text: 'Salvar chave Pix', icon: 'lock-keyhole', variant: 'primary', onClick: async (event) => {
        error.textContent = '';
        const saveButton = event.currentTarget;
        const key = pixKey.value.trim();
        if (key.length < 5) {
          error.textContent = 'Informe uma chave Pix válida.';
          pixKey.focus();
          return;
        }
        saveButton.disabled = true;
        try {
          await API.post('/api/my-pix', { pixKeyType: pixType.value, pixKey: key });
          modal.close();
          refresh();
        } catch (failure) {
          error.textContent = failure.message || 'Não foi possível cadastrar a chave Pix.';
          saveButton.disabled = false;
        }
      } })
    ]
  });
}

function requestWithdrawal(balance, fee, refresh) {
  const amount = h('input', { class: 'input', type: 'number', step: '0.01', min: (fee + 0.01).toFixed(2), max: balance.available.toFixed(2), value: balance.available > fee ? balance.available.toFixed(2) : '' });
  const summary = h('p', { class: 'muted tiny' });
  const error = h('div', { class: 'withdrawal-error', role: 'alert' });
  function updateSummary() {
    const requested = Number(amount.value) || 0;
    summary.textContent = `Taxa fixa: ${fmt.money(fee)} · Você receberá: ${fmt.money(Math.max(0, requested - fee))}`;
  }
  amount.addEventListener('input', updateSummary);
  updateSummary();
  let modal;
  modal = openModal({
    title: 'Solicitar saque',
    body: h('div', { class: 'withdrawal-form' },
      h('label', { class: 'field' }, h('span', { text: 'Valor do saque' }), amount),
      summary,
      h('p', { class: 'muted tiny', text: 'O valor será enviado para a chave Pix cadastrada na sua conta.' }),
      h('p', { class: 'muted tiny', text: 'A solicitação ficará pendente até ser processada.' }),
      error
    ),
    footer: [
      btn({ text: 'Cancelar', onClick: () => modal.close() }),
      btn({ text: 'Solicitar saque', icon: 'banknote', variant: 'primary', onClick: async () => {
        error.textContent = '';
        try {
          await API.post('/api/my-withdrawals', { amount: Number(amount.value) });
          modal.close();
          refresh();
        } catch (failure) { error.textContent = failure.message || 'Não foi possível solicitar o saque.'; }
      } })
    ]
  });
}

export async function renderMyDashboard(el) {
  el.innerHTML = '';
  const shell = h('div', { class: 'page-enter' });
  el.appendChild(shell);
  shell.appendChild(pageHead({
    title: `Olá, ${(window.currentUserName || 'cliente').split(' ')[0]}`,
    subtitle: 'Resumo dos seus bots, vendas e assinaturas.',
    actions: [actionLink('Meus Bots', '/meusbots'), actionLink('Adquirir bot', '/#planos', true)]
  }));
  const loading = h('div', { class: 'card card-pad', text: 'Carregando seus dados…' });
  shell.appendChild(loading);

  try {
    const [data, withdrawalData] = await Promise.all([
      API.get('/api/my-dashboard'),
      API.get('/api/my-withdrawals').catch((error) => ({ error: error.message, balance: { available: 0 }, fee: 3, rows: [] }))
    ]);
    const rows = data.rows || [];
    const metrics = data.metrics || {};
    const summary = h('div', { class: 'kpis customer-kpis' },
      metric('Faturamento', fmt.money(metrics.revenue), 'wallet', 'Vendas aprovadas dos seus bots'),
      metric('Vendas aprovadas', fmt.num(metrics.approvedSales), 'circle-check', 'Pagamentos confirmados'),
      metric('Bots adquiridos', fmt.num(metrics.botCount), 'bot', 'Instâncias da sua conta'),
      metric('Bots online', fmt.num(metrics.onlineCount), 'radio', 'Com assinatura ativa'),
      metric('Assinaturas ativas', fmt.num(metrics.activeSubscriptions), 'calendar-check', 'Planos vigentes')
    );

    const botBody = h('div', { class: 'customer-bot-list' });
    if (!rows.length) {
      botBody.appendChild(emptyState({
        icon: 'bot',
        title: 'Seu próximo bot começa aqui',
        text: 'Adquira um plano para criar sua primeira instância e gerenciá-la nesta conta.',
        action: actionLink('Explorar planos', '/#planos', true)
      }));
    } else {
      rows.slice(0, 5).forEach((bot) => {
        const botName = bot.settings?.displayName || bot.planName || 'Nex Pay Bot';
        const status = bot.status === 'online' && bot.subscriptionStatus === 'active';
        botBody.appendChild(h('article', { class: 'customer-bot' },
          h('span', { class: 'customer-bot-avatar', text: 'N' }),
          h('div', { class: 'customer-bot-info' },
            h('b', { text: botName }),
            h('span', { text: `${bot.planName} · ${fmt.num(bot.productCount || 0)} produtos · vence ${fmt.date(bot.expiresAt)}` })
          ),
          h('span', { class: `badge ${status ? 'ok' : 'neutral'}`, html: `<i></i>${status ? 'Online' : 'Offline'}` }),
          h('a', { class: 'btn btn-ghost', href: `/bot-dashboard?id=${encodeURIComponent(bot.id)}`, text: 'Dashboard' }),
          h('a', { class: 'btn btn-ghost', href: `/configurar-bot?id=${encodeURIComponent(bot.id)}`, text: 'Configurar' })
        ));
      });
    }

    const botCard = card({
      title: 'Meus Bots',
      subtitle: `${fmt.num(rows.length)} instância${rows.length === 1 ? '' : 's'} na sua conta`,
      actions: [actionLink('Ver todos', '/meusbots')],
      body: botBody
    });

    const orderBody = h('div', { class: 'customer-sales-list' });
    const orders = data.recentOrders || [];
    if (!orders.length) {
      orderBody.appendChild(h('p', { class: 'muted', text: 'Nenhuma venda registrada nos seus bots.' }));
    } else {
      orders.forEach((order) => {
        const row = h('div', { class: 'customer-sale' },
          h('div', {},
            h('b', { text: order.customerName || 'Cliente' }),
            h('span', { text: `${fmt.dt(order.createdAt)} · ${order.status === 'approved' ? 'Aprovada' : order.status === 'pending' ? 'Pendente' : order.status}` })
          ),
          h('strong', { text: fmt.money(order.amount) })
        );
        orderBody.appendChild(row);
      });
    }
    const salesCard = card({ title: 'Vendas recentes', subtitle: 'Transações dos bots vinculados à sua conta', body: orderBody });
    const withdrawalRows = withdrawalData.rows || [];
    const withdrawalBody = h('div', { class: 'customer-withdrawal-body' },
      h('div', { class: 'customer-withdrawal-balance' },
        h('span', { text: 'Saldo disponível' }),
        h('strong', { text: fmt.money(withdrawalData.balance?.available || 0) }),
        h('small', { text: `Taxa fixa por saque: ${fmt.money(withdrawalData.fee ?? 3)}` })
      ),
      h('div', { class: `customer-pix-status ${withdrawalData.pix?.configured ? 'is-configured' : 'is-missing'}` },
        h('span', { class: 'customer-pix-indicator' }),
        h('div', {},
          h('b', { text: withdrawalData.pix?.configured ? 'Chave Pix cadastrada' : 'Cadastre sua chave Pix' }),
          h('small', { text: withdrawalData.pix?.configured ? `${withdrawalData.pix.masked} · cadastro permanente, sem opção de alteração` : 'O saque será liberado depois do cadastro. Essa escolha não poderá ser alterada.' })
        )
      ),
      withdrawalData.error ? h('p', { class: 'muted', text: withdrawalData.error }) : null,
      withdrawalRows.length ? h('div', { class: 'customer-withdrawal-list' }, withdrawalRows.slice(0, 5).map((withdrawal) =>
        h('div', { class: 'customer-withdrawal-row' },
          h('span', {}, h('b', { text: fmt.money(withdrawal.amount) }), h('small', { text: `${withdrawal.status === 'paid' ? 'Pago' : withdrawal.status === 'denied' ? 'Recusado' : 'Pendente'} · ${fmt.dt(withdrawal.createdAt)}` })),
          h('span', { class: 'customer-withdrawal-net', text: `Líquido ${fmt.money(withdrawal.netAmount ?? (withdrawal.amount - withdrawal.fee))}` })
        )
      )) : h('p', { class: 'muted', text: 'Nenhum saque solicitado.' })
    );
    const withdrawalCard = card({
      title: 'Saques', subtitle: 'Saldo das vendas dos seus bots',
      actions: [withdrawalData.pix?.configured
        ? btn({ text: 'Solicitar saque', icon: 'banknote', variant: 'primary', disabled: (withdrawalData.balance?.available || 0) <= (withdrawalData.fee ?? 3), onClick: () => requestWithdrawal(withdrawalData.balance || { available: 0 }, withdrawalData.fee ?? 3, () => renderMyDashboard(el)) })
        : btn({ text: 'Cadastrar Pix', icon: 'key-round', variant: 'primary', onClick: () => configurePix(() => renderMyDashboard(el)) })],
      body: withdrawalBody
    });
    withdrawalCard.classList.add('customer-withdrawal-card');
    withdrawalCard.id = 'customer-withdrawals';
    const content = h('div', { class: 'customer-dashboard-grid' }, botCard, salesCard, withdrawalCard);
    loading.replaceWith(summary, content);
    refreshIcons();
  } catch (error) {
    loading.className = 'card card-pad error';
    loading.textContent = error.message || 'Não foi possível carregar seu dashboard.';
  }
}
