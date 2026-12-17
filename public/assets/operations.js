(() => {
  const id = new URLSearchParams(location.search).get('id');
  if (!id) return;
  const base = '/api/my-bots/' + encodeURIComponent(id);
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  async function api(path, method = 'GET', body) {
    const response = await fetch(base + path, { method, credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Falha na solicitação.');
    return data;
  }
  function section(view, title) {
    const parent = document.querySelector('[data-view="' + view + '"]');
    if (!parent) return null;
    const box = el('section', null, 'surface cardPad');
    box.style.marginTop = '16px';
    box.append(el('h2', title, 'sectionTitle')); parent.append(box);
    return box;
  }
  const healthBox = section('settings', 'Diagnóstico e alertas');
  const reportBox = section('reports', 'Atendimento e carrinhos');
  const auditBox = section('activity', 'Alterações na conta');
  const accessBox = section('settings', 'Equipe e distribuição de tickets');
  const refundBox = section('orders', 'Solicitações de reembolso');
  const deliveryBox = section('orders', 'Recuperação de entregas');
  function minutes(ms) { return ms == null ? 'Sem dados' : Math.round(ms / 60000) + ' min'; }
  function line(box, text) { box.append(el('p', text, 'statusText')); }
  async function refresh() {
    try {
      const data = await api('/health');
      if (healthBox) {
        healthBox.replaceChildren(el('h2', 'Diagnóstico e alertas', 'sectionTitle'));
        line(healthBox, 'Estado: ' + (data.status || 'indisponível') + ' · Latência: ' + (data.runtime.latencyMs == null ? '—' : data.runtime.latencyMs + ' ms'));
        if (data.runtime.startedAt) line(healthBox, 'Conectado desde ' + new Date(data.runtime.startedAt).toLocaleString('pt-BR'));
        if (!data.alerts.length) line(healthBox, 'Nenhum alerta ativo.');
        data.alerts.forEach(a => line(healthBox, 'Atenção · ' + a.message));
      }
      if (reportBox) {
        reportBox.replaceChildren(el('h2', 'Atendimento e carrinhos', 'sectionTitle'));
        line(reportBox, 'Tickets abertos: ' + data.tickets.open + ' · Encerrados: ' + data.tickets.closed);
        line(reportBox, 'Tempo médio: ' + minutes(data.tickets.averageMs) + ' · Avaliação: ' + (data.tickets.averageRating?.toFixed(1) || '—'));
        line(reportBox, 'Carrinhos abertos: ' + data.carts.open + ' · Abandonados: ' + data.carts.abandoned);
        data.tickets.staff.forEach(s => line(reportBox, 'Atendente ' + s.userId + ' · ' + s.closed + ' encerrados · ' + minutes(s.averageMs) + ' · Nota ' + (s.averageRating?.toFixed(1) || '—')));
      }
      if (auditBox) {
        auditBox.replaceChildren(el('h2', 'Alterações na conta', 'sectionTitle'));
        if (!data.audit.length) line(auditBox, 'Nenhuma alteração registrada.');
        data.audit.forEach(a => line(auditBox, new Date(a.at).toLocaleString('pt-BR') + ' · ' + a.actorId + ' · ' + a.action));
      }
    } catch (error) { if (healthBox) line(healthBox, error.message); }
  }
  async function setupAccess() {
    if (!accessBox) return;
    try {
      const data = await api('/workspace');
      const form = el('form', null, 'panelFieldGrid');
      const inputs = {};
      const areas = { products: 'Produtos', panels: 'Painéis', tickets: 'Tickets', sales: 'Vendas e cupons', logs: 'Logs' };
      for (const [key, label] of Object.entries(areas)) {
        const wrap = el('label', label + ' · IDs dos cargos', 'field');
        const input = el('input', null, 'control'); input.value = (data.settings.managementRoles?.[key] || []).join(', ');
        wrap.append(input); form.append(wrap); inputs[key] = input;
      }
      const wrap = el('label', 'Atendentes para distribuição · IDs dos membros', 'field');
      const assignees = el('input', null, 'control'); assignees.value = (data.settings.ticketAssigneeIds || []).join(', ');
      wrap.append(assignees); form.append(wrap);
      const save = el('button', 'Salvar equipe', 'button primary'); save.type = 'submit';
      const status = el('p', '', 'statusText'); status.setAttribute('aria-live', 'polite');
      form.append(save, status);
      accessBox.append(el('p', 'Separe os IDs por vírgula. Atendentes precisam do cargo de suporte configurado.', 'statusText'), form);
      const split = value => value.split(/[\s,]+/).filter(Boolean);
      form.addEventListener('submit', async event => {
        event.preventDefault(); save.disabled = true;
        try {
          await api('/workspace/settings', 'PUT', { managementRoles: Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, split(input.value)])), ticketAssigneeIds: split(assignees.value) });
          status.textContent = 'Equipe salva.'; await refresh();
        } catch (error) { status.textContent = error.message; } finally { save.disabled = false; }
      });
    } catch (error) { line(accessBox, error.message); }
  }
  async function setupRefunds() {
    if (!refundBox) return;
    try {
      const [orders, requests] = await Promise.all([api('/orders'), api('/refund-requests')]);
      if (deliveryBox) {
        const failed = (orders.rows || []).filter(o => o.status === 'approved' && ['failed', 'manual'].includes(o.deliveryStatus));
        if (!failed.length) line(deliveryBox, 'Nenhuma entrega pendente.');
        failed.forEach(order => {
          const retry = el('button', 'Tentar entrega · ' + order.id, 'button');
          retry.type = 'button';
          retry.addEventListener('click', async () => {
            retry.disabled = true;
            try {
              const result = await api('/orders/' + encodeURIComponent(order.id) + '/retry-delivery', 'POST', {});
              line(deliveryBox, result.error || 'Estado da entrega: ' + result.status);
            } catch (error) { line(deliveryBox, error.message); } finally { retry.disabled = false; }
          });
          deliveryBox.append(retry);
        });
      }
      const form = el('form', null, 'panelFieldGrid');
      const select = el('select', null, 'control'); select.required = true;
      select.append(new Option('Selecione um pedido aprovado', ''));
      (orders.rows || []).filter(o => o.status === 'approved').forEach(o => select.append(new Option(o.id + ' · ' + o.productName, o.id)));
      const amount = el('input', null, 'control'); amount.type = 'number'; amount.min = '0.01'; amount.step = '0.01'; amount.placeholder = 'Valor em R$'; amount.required = true;
      const reason = el('input', null, 'control'); reason.placeholder = 'Motivo'; reason.required = true; reason.maxLength = 300;
      const save = el('button', 'Registrar solicitação', 'button primary'); save.type = 'submit';
      const status = el('p', '', 'statusText');
      const list = el('div');
      const show = rows => { list.replaceChildren(); rows.forEach(r => line(list, r.orderId + ' · R$ ' + Number(r.amount).toFixed(2) + ' · Solicitação pendente no provedor')); };
      show(requests.rows || []);
      form.append(select, amount, reason, save, status);
      refundBox.append(el('p', 'Registre a solicitação para acompanhamento. A devolução deve ser executada no provedor de pagamento.', 'statusText'), form, list);
      form.addEventListener('submit', async event => {
        event.preventDefault(); save.disabled = true;
        try {
          await api('/refund-requests', 'POST', { orderId: select.value, amount: amount.value, reason: reason.value });
          status.textContent = 'Solicitação registrada.'; form.reset();
          show((await api('/refund-requests')).rows || []);
        } catch (error) { status.textContent = error.message; } finally { save.disabled = false; }
      });
    } catch (error) { line(refundBox, error.message); }
  }
  void refresh(); void setupAccess(); void setupRefunds();
  setInterval(() => { if (!document.hidden) void refresh(); }, 60000);
})();
