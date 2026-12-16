/* Nex Pay — Configurações */
import { API, fmt, h, esc, toast, confirmDialog, openModal, refreshIcons } from '../core.js';
import { pageHead, btn, card, table, tabs, field, note, switchControl, emptyState } from '../ui.js';

const SECTIONS = [
  { value: 'profile', label: 'Perfil', icon: 'user' },
  { value: 'business', label: 'Empresa', icon: 'building-2' },
  { value: 'receiving', label: 'Recebimento', icon: 'landmark' },
  { value: 'security', label: 'Segurança', icon: 'shield' },
  { value: 'notifications', label: 'Notificações', icon: 'bell' },
  { value: 'appearance', label: 'Aparência', icon: 'palette' },
  { value: 'team', label: 'Equipe', icon: 'users' },
  { value: 'sessions', label: 'Sessões', icon: 'monitor-smartphone' }
];

const ROLE_OPTS = ['Administrador', 'Financeiro', 'Suporte', 'Desenvolvedor'];

export async function settings(el) {
  let section = 'profile';
  let data = null;
  const view = h('div', { class: 'page-enter' });
  el.appendChild(view);

  function saveButton(sectionName, collect) {
    const btnEl = btn({ text: 'Salvar alterações', variant: 'primary', icon: 'check', onClick: async () => {
      btnEl.classList.add('loading');
      try { await API.put(`/api/settings/${sectionName}`, collect()); toast('success', 'Configurações salvas'); await reload(false); }
      catch (e) { toast('error', 'Erro', e.message); }
      finally { btnEl.classList.remove('loading'); }
    } });
    return btnEl;
  }

  function sectionProfile() {
    const s = data.settings.profile;
    const name = h('input', { class: 'input', value: s.name });
    const email = h('input', { class: 'input', type: 'email', value: s.email });
    const phone = h('input', { class: 'input', value: s.phone });
    return card({
      title: 'Perfil do administrador', subtitle: 'Dados exibidos no painel',
      body: h('div', {},
        h('div', { class: 'row row-2' }, field({ label: 'Nome', input: name }), field({ label: 'E-mail', input: email })),
        field({ label: 'Telefone', input: phone }),
        h('div', { class: 'flex right' }, saveButton('profile', () => ({ name: name.value, email: email.value, phone: phone.value })))
      )
    });
  }

  function sectionBusiness() {
    const s = data.settings.business;
    const company = h('input', { class: 'input', value: s.company });
    const doc = h('input', { class: 'input', value: s.document });
    const address = h('input', { class: 'input', value: s.address });
    return card({
      title: 'Dados da empresa', subtitle: 'Informações fiscais e comerciais',
      body: h('div', {},
        h('div', { class: 'row row-2' }, field({ label: 'Razão social', input: company }), field({ label: 'CNPJ', input: doc })),
        field({ label: 'Endereço', input: address }),
        h('div', { class: 'flex right' }, saveButton('business', () => ({ company: company.value, document: doc.value, address: address.value })))
      )
    });
  }

  function sectionReceiving() {
    const s = data.settings.receiving;
    const bank = h('input', { class: 'input', value: s.bank });
    const agency = h('input', { class: 'input', value: s.agency });
    const account = h('input', { class: 'input', value: s.account });
    const pixKey = h('input', { class: 'input', value: s.pixKey });
    return card({
      title: 'Conta de recebimento', subtitle: 'Destino dos saques',
      body: h('div', {},
        note(`Taxa de saque atual: <b>${fmt.pct(data.fees.withdrawal)}</b>. Altere as taxas via variáveis de ambiente no servidor.`, {}),
        h('div', { style: 'margin-top:14px' }, h('div', { class: 'row row-3' }, field({ label: 'Banco', input: bank }), field({ label: 'Agência', input: agency }), field({ label: 'Conta', input: account }))),
        field({ label: 'Chave Pix', input: pixKey }),
        h('div', { class: 'flex right' }, saveButton('receiving', () => ({ bank: bank.value, agency: agency.value, account: account.value, pixKey: pixKey.value })))
      )
    });
  }

  function sectionSecurity() {
    const s = data.settings.security;

    const current = h('input', { class: 'input', type: 'password', placeholder: 'Senha atual' });
    const next = h('input', { class: 'input', type: 'password', placeholder: 'Nova senha (mín. 8 caracteres)' });
    const pwdCard = card({
      title: 'Senha de acesso', subtitle: 'Definida por ADMIN_PASSWORD no servidor',
      body: h('div', {},
        h('div', { class: 'row row-2' }, field({ label: 'Senha atual', input: current }), field({ label: 'Nova senha', input: next })),
        h('div', { class: 'flex right' }, btn({ text: 'Alterar senha', icon: 'key-round', onClick: async () => {
          try { await API.post('/api/settings/password', { current: current.value, next: next.value }); toast('success', 'Senha atualizada'); }
          catch (e) { toast('error', 'Não foi possível', e.message); }
        } }))
      )
    });

    return h('div', {},
      card({
        title: 'Segurança da conta', subtitle: 'Proteção de acesso',
        body: h('div', {},
          h('div', { class: 'flex between', style: 'padding:10px 0;border-bottom:1px solid var(--border-soft)' },
            h('div', {}, h('b', { style: 'font-size:13.5px', text: 'Autenticação em dois fatores (2FA)' }), h('div', { class: 'muted tiny', text: '2FA local indisponível' }))),
          h('div', { class: 'flex between', style: 'padding:10px 0' },
            h('div', {}, h('b', { style: 'font-size:13.5px', text: 'Alertas de login' }), h('div', { class: 'muted tiny', text: 'Notificações de novos acessos indisponíveis' })))
        )
      }),
      h('div', { class: 'mt' }, pwdCard)
    );
  }

  function sectionNotifications() {
    const s = data.settings.notifications;
    const rows = [
      ['emailSales', 'E-mail: novas vendas'],
      ['emailWithdrawals', 'E-mail: saques processados'],
      ['discordSales', 'Discord: notificar vendas'],
      ['discordWithdrawals', 'Discord: notificar saques'],
      ['weeklyReport', 'Relatório semanal por e-mail']
    ];
    const state2 = { ...s };
    const body = h('div', {});
    rows.forEach(([key, label]) => {
      body.appendChild(h('div', { class: 'flex between', style: 'padding:10px 0;border-bottom:1px solid var(--border-soft)' },
        h('span', { style: 'font-size:13.5px', text: label }),
        switchControl({ checked: s[key], onChange: (v) => { state2[key] = v; } })
      ));
    });
    body.appendChild(h('div', { class: 'flex right', style: 'margin-top:14px' }, saveButton('notifications', () => state2)));
    return card({ title: 'Notificações', subtitle: 'Escolha como ser avisado', body });
  }

  function sectionAppearance() {
    const s = data.settings.appearance;
    const theme = h('select', { class: 'input' }, h('option', { value: 'dark', text: 'Escuro (padrão)' }), h('option', { value: 'midnight', text: 'Meia-noite' }));
    theme.value = s.theme === 'midnight' ? 'midnight' : 'dark';
    const accent = h('input', { class: 'input', type: 'color', value: s.accent || '#00E58A', style: 'height:42px;padding:4px' });
    accent.addEventListener('input', () => applyAccent(accent.value));
    const density = h('select', { class: 'input' }, h('option', { value: 'comfortable', text: 'Confortável' }), h('option', { value: 'compact', text: 'Compacta' }));
    density.value = s.density || 'comfortable';
    const collapsedState = { v: !!s.sidebarCollapsed };
    return card({
      title: 'Aparência', subtitle: 'Personalize a interface',
      body: h('div', {},
        h('div', { class: 'row row-2' },
          field({ label: 'Tema', input: theme }),
          field({ label: 'Densidade', input: density })),
        field({ label: 'Cor de destaque', input: accent, hint: 'Aplicada em botões, gráficos e realces' }),
        h('div', { class: 'flex between', style: 'padding:6px 0 12px' },
          h('span', { style: 'font-size:13.5px', text: 'Menu lateral recolhido' }),
          switchControl({ checked: collapsedState.v, onChange: (v) => { collapsedState.v = v; } })),
        h('div', { class: 'flex right' }, saveButton('appearance', () => ({ theme: theme.value, accent: accent.value, density: density.value, sidebarCollapsed: collapsedState.v })))
      )
    });
  }

  function applyAccent(color) {
    if (!/^#([0-9a-f]{6})$/i.test(color)) return;
    document.documentElement.style.setProperty('--green', color);
  }

  function sectionTeam() {
    const rows = data.settings.team;
    const host = h('div', { class: 'card' });
    host.appendChild(h('div', { class: 'card-head' },
      h('div', {}, h('h3', { text: 'Equipe' }), h('p', { text: 'Pessoas com acesso ao painel' })),
      btn({ text: 'Adicionar membro', icon: 'user-plus', size: 'sm', variant: 'primary', onClick: addMember })
    ));
    host.appendChild(table({
      columns: [
        { key: 'name', label: 'Membro', render: (r) => `<div class="cell-who"><span class="avatar">${esc(fmt.initials(r.name))}</span><div class="who-meta"><b>${esc(r.name)}</b><span>${esc(r.email)}</span></div></div>` },
        { key: 'role', label: 'Função', render: (r) => `<span class="chip">${esc(r.role)}</span>` },
        { key: 'status', label: 'Status', render: (r) => r.status === 'active' ? '<span class="badge ok"><i></i>Ativo</span>' : '<span class="badge warn"><i></i>Pendente</span>' },
        { key: 'actions', label: '', align: 'right', render: (r) => r.role === 'Proprietário' ? '<span class="muted tiny">—</span>' : btn({ text: 'Remover', size: 'sm', variant: 'danger', onClick: async () => {
          if (!(await confirmDialog({ title: 'Remover membro', message: `Remover ${r.name} da equipe?`, confirmText: 'Remover', danger: true }))) return;
          try { await API.del(`/api/settings/team/${r.id}`); toast('success', 'Membro removido'); reload(false); } catch (e) { toast('error', 'Erro', e.message); }
        } }) }
      ],
      rows
    }));
    return host;
  }

  function addMember() {
    const name = h('input', { class: 'input', placeholder: 'Nome' });
    const email = h('input', { class: 'input', type: 'email', placeholder: 'email@empresa.com' });
    const role = h('select', { class: 'input' }, ROLE_OPTS.map((r) => h('option', { value: r, text: r })));
    const errBox = h('div', {});
    let modal;
    modal = openModal({
      title: 'Adicionar membro',
      body: h('div', {}, field({ label: 'Nome', input: name }), field({ label: 'E-mail', input: email }), field({ label: 'Função', input: role }), errBox),
      footer: [
        btn({ text: 'Cancelar', onClick: () => modal.close() }),
        btn({ text: 'Adicionar', variant: 'primary', onClick: async () => {
          errBox.innerHTML = '';
          try { await API.post('/api/settings/team', { name: name.value, email: email.value, role: role.value }); toast('success', 'Membro adicionado'); modal.close(); reload(false); }
          catch (e) { errBox.appendChild(note(e.message, { warn: true })); }
        } })
      ]
    });
    refreshIcons();
  }

  function sectionSessions() {
    return card({
      title: 'Sessões ativas', subtitle: 'Dispositivos com acesso à conta',
      body: table({
        columns: [
          { key: 'device', label: 'Dispositivo' },
          { key: 'location', label: 'Local', render: (r) => esc(r.location || '—') },
          { key: 'ip', label: 'IP', render: (r) => `<span class="mono">${esc(r.ip || '—')}</span>` },
          { key: 'lastSeenAt', label: 'Último acesso', render: (r) => `<span class="muted tiny">${fmt.dt(r.lastSeenAt)}</span>` },
          { key: 'current', label: '', render: (r) => r.current ? '<span class="badge ok"><i></i>Atual</span>' : '' },
          { key: 'actions', label: '', align: 'right', render: (r) => r.current ? '<span class="muted tiny">—</span>' : btn({ text: 'Encerrar', size: 'sm', variant: 'danger', onClick: async () => { try { await API.post(`/api/settings/sessions/${r.id}/revoke`); toast('success', 'Sessão encerrada'); reload(false); } catch (e) { toast('error', 'Erro', e.message); } } }) }
        ],
        rows: data.settings.sessions,
        empty: emptyState({ icon: 'monitor', title: 'Nenhuma sessão', text: 'Não há dispositivos conectados.' })
      })
    });
  }

  const RENDER = {
    profile: sectionProfile, business: sectionBusiness, receiving: sectionReceiving,
    security: sectionSecurity, notifications: sectionNotifications, appearance: sectionAppearance,
    team: sectionTeam, sessions: sectionSessions
  };

  async function reload() {
    try { data = await API.get('/api/settings'); } catch (e) { toast('error', 'Erro', e.message); return; }
    reloadUi();
    if (data.settings.appearance?.accent) applyAccent(data.settings.appearance.accent);
    refreshIcons();
  }

  function reloadUi() {
    view.innerHTML = '';
    view.appendChild(pageHead({ title: 'Configurações', subtitle: 'Conta, empresa, segurança e preferências' }));
    const shell = h('div', { class: 'card' });
    view.appendChild(shell);
    shell.appendChild(tabs({ value: section, items: SECTIONS.map((s) => ({ value: s.value, label: s.label })), onChange: (v) => { section = v; reloadUi(); refreshIcons(); } }));
    const body = h('div', { style: 'padding:20px' });
    shell.appendChild(body);
    if (!data) { body.appendChild(h('div', { class: 'skel skel-card' })); return; }
    body.appendChild(RENDER[section]());
  }

  await reload();
}
