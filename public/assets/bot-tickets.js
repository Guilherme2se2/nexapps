(() => {
  'use strict';
  const params = new URLSearchParams(location.search);
  const botId = params.get('id');
  const nav = document.querySelector('.navScroll');
  const content = document.querySelector('#content');
  const api = `/api/my-bots/${encodeURIComponent(botId || '')}/tickets`;
  if (!botId || !nav || !content) return;

  const group = document.createElement('div');
  group.className = 'navGroup';
  group.innerHTML = '<div class="groupLabel">Atendimento</div><a class="navLink" href="#tickets" data-page="tickets"><i class="navIcon" data-lucide="life-buoy"></i><span class="navText">🎫 Tickets</span></a>';
  nav.append(group);

  const page = document.createElement('section');
  page.className = 'page';
  page.dataset.view = 'tickets';
  page.hidden = true;
  page.innerHTML = '<div class="pageHeader"><div><h1>🎫 Tickets</h1><p>Atendimentos privados abertos pelo bot no Discord.</p></div><div class="headerActions"><button class="button" id="refreshTickets">🔄 Atualizar</button></div></div><div id="ticketRows" class="surface cardPad"></div>';
  content.append(page);

  const date = (value) => value ? new Date(value).toLocaleString('pt-BR') : '—';
  async function load() {
    const host = page.querySelector('#ticketRows');
    host.textContent = '⏳ Carregando atendimentos…';
    try {
      const response = await fetch(api, { credentials: 'same-origin' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível carregar os tickets.');
      host.replaceChildren();
      const tickets = data.rows || [];
      if (!tickets.length) {
        const empty = document.createElement('div');
        empty.className = 'emptyState';
        empty.innerHTML = '<h2>🎫 Nenhum ticket ainda</h2><p>Os atendimentos abertos pelo comando /ticket aparecerão aqui.</p>';
        host.append(empty);
        return;
      }
      for (const ticket of tickets) {
        const entry = document.createElement('div');
        entry.className = 'listRow';
        const detail = document.createElement('div');
        const heading = document.createElement('b');
        heading.textContent = `${ticket.status === 'open' ? '🟢 Aberto' : '🔒 Encerrado'} · ${ticket.username || 'Cliente'}`;
        const metadata = document.createElement('small');
        const priority = ({ low: 'Baixa', normal: 'Normal', high: 'Alta', urgent: 'Urgente' })[ticket.priority || 'normal'];
        metadata.textContent = `🧾 ${ticket.id} · 📂 ${ticket.category || 'Geral'} · ⚡ ${priority}${ticket.assignedUserId ? ` · 👤 ${ticket.assignedUserId}` : ''} · ${date(ticket.createdAt)}${ticket.closedAt ? ` · encerrado ${date(ticket.closedAt)}` : ''}${ticket.rating ? ` · ⭐ ${ticket.rating}/5` : ''}`;
        detail.append(heading, metadata);
        const actions = document.createElement('div');
        actions.className = 'headerActions';
        const link = document.createElement('a');
        link.className = 'button';
        link.href = `https://discord.com/channels/${encodeURIComponent(ticket.guildId)}/${encodeURIComponent(ticket.channelId)}`;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = '↗️ Abrir canal';
        actions.append(link);
        if (ticket.transcriptSha256) {
          const transcript = document.createElement('a');
          transcript.className = 'button';
          transcript.href = `/api/my-bots/${encodeURIComponent(botId)}/tickets/${encodeURIComponent(ticket.id)}/transcript`;
          transcript.textContent = '🧾 Transcript';
          actions.append(transcript);
        }
        entry.append(detail, actions);
        host.append(entry);
      }
    } catch (error) {
      host.textContent = `❌ ${error.message}`;
    }
  }

  page.querySelector('#refreshTickets').addEventListener('click', load);
  nav.addEventListener('click', (event) => {
    const link = event.target.closest('[data-page="tickets"]');
    if (!link) return;
    event.preventDefault();
    document.querySelectorAll('[data-view]').forEach((item) => { item.hidden = item !== page; });
    document.querySelectorAll('[data-page]').forEach((item) => item.classList.toggle('active', item === link));
    document.querySelector('#crumbTitle').textContent = 'Tickets';
    document.title = 'Tickets · Nex Pay';
    history.replaceState(null, '', '#tickets');
    if (matchMedia('(max-width:760px)').matches) document.querySelector('#app').classList.remove('mobileOpen');
    if (window.lucide) window.lucide.createIcons();
    load();
  });
  if (location.hash === '#tickets') nav.querySelector('[data-page="tickets"]').click();
})();
